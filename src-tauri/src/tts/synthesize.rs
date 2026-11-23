//! Edge speech synthesis over OpenSSL. Playback stays in the page player.

use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::Engine;
use futures_util::{SinkExt, StreamExt};
use serde::Serialize;
use serde_json::Value;
use tokio::net::TcpStream;
use tokio::sync::Mutex;
use tokio::time::timeout;
use tokio_tungstenite::{
    connect_async,
    tungstenite::{client::IntoClientRequest, http::header::USER_AGENT, Message},
    MaybeTlsStream, WebSocketStream,
};

use super::sec_ms_gec;

const CHROMIUM_FULL_VERSION: &str = "155.0.4283.45";
const TRUSTED_CLIENT_TOKEN: &str = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const USER_AGENT_VALUE: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36 Edg/155.0.0.0";
const OUTPUT_FORMAT: &str = "webm-24khz-16bit-mono-opus";
const MIME_TYPE: &str = "audio/webm; codecs=\"opus\"";
const EDGE_ORIGIN: &str = "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold";
const DEFAULT_VOICE: &str = "en-US-AvaMultilingualNeural";
const DEFAULT_LANG: &str = "en-US";
const VOICES_URL: &str = "https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/voices/list?trustedclienttoken=6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const CONNECT_TIMEOUT: Duration = Duration::from_secs(90);
const AUDIO_TIMEOUT: Duration = Duration::from_secs(60);

struct Endpoint {
    url: &'static str,
    subscription_key: bool,
}

const ENDPOINTS: [Endpoint; 2] = [
    Endpoint {
        url: "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1",
        subscription_key: false,
    },
    Endpoint {
        url: "wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1",
        subscription_key: true,
    },
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceDto {
    pub name: String,
    pub lang: String,
    pub display_name: String,
    pub locale_name: Option<String>,
    pub gender: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChunkDto {
    pub r#type: String,
    pub offset: f64,
    pub duration: f64,
    pub text: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDto {
    pub mime_type: String,
    pub audio_base64: String,
    pub chunks: Vec<ChunkDto>,
}

pub async fn list_voices() -> Result<Vec<VoiceDto>, String> {
    let url = format!(
        "{VOICES_URL}&Sec-MS-GEC={}&Sec-MS-GEC-Version=2-{CHROMIUM_FULL_VERSION}",
        sec_ms_gec::generate_now()
    );
    let response = voices_client()
        .get(url)
        .header(reqwest::header::USER_AGENT, USER_AGENT_VALUE)
        .send()
        .await
        .map_err(|error| error.to_string())?;
    if !response.status().is_success() {
        return Err(format!("Voice list failed ({})", response.status()));
    }
    let voices = response
        .json::<Vec<Value>>()
        .await
        .map_err(|error| error.to_string())?;
    Ok(voices.iter().filter_map(voice_from_json).collect())
}

type EdgeStream = WebSocketStream<MaybeTlsStream<TcpStream>>;

struct Session {
    socket: EdgeStream,
}

struct Turn {
    result: Result<AudioDto, String>,
    alive: bool,
}

fn sessions() -> &'static Mutex<Option<Session>> {
    static SESSIONS: OnceLock<Mutex<Option<Session>>> = OnceLock::new();
    SESSIONS.get_or_init(|| Mutex::new(None))
}

pub async fn synthesize(text: &str, voice: &str, lang: &str) -> Result<AudioDto, String> {
    let voice = if voice.is_empty() {
        DEFAULT_VOICE
    } else {
        voice
    };
    let lang = if lang.is_empty() { DEFAULT_LANG } else { lang };
    let sentence_boundary = text.len() > 50;
    let ssml = ssml_template(text, voice, lang);
    let mut session = sessions().lock().await;
    synthesize_with(&mut session, &ssml, sentence_boundary).await
}

async fn synthesize_with(
    session: &mut Option<Session>,
    ssml: &str,
    sentence_boundary: bool,
) -> Result<AudioDto, String> {
    if let Err(error) = ensure_connected(session).await {
        return Err(error);
    }
    let turn = speak_turn(
        session.as_mut().expect("edge tts session"),
        ssml,
        sentence_boundary,
    )
    .await;
    if turn.alive {
        return turn.result;
    }
    let lost = match &turn.result {
        Ok(_) => "closed after audio".to_string(),
        Err(error) => error.clone(),
    };
    eprintln!("edge tts connection lost: {lost}");
    *session = None;
    if turn.result.is_ok() {
        return turn.result;
    }
    if let Err(error) = ensure_connected(session).await {
        return Err(format!("{lost}; {error}"));
    }
    let retry = speak_turn(
        session.as_mut().expect("edge tts session"),
        ssml,
        sentence_boundary,
    )
    .await;
    if !retry.alive {
        *session = None;
    }
    retry.result
}

/// One synthesis, then one more on the same socket when the turn completes with no audio bytes.
/// The page shows an error as soon as this command returns, so the retry stays inside it.
async fn speak_turn(session: &mut Session, ssml: &str, sentence_boundary: bool) -> Turn {
    let turn = speak(session, ssml, sentence_boundary).await;
    if turn.alive && is_empty_audio(&turn.result) {
        return speak(session, ssml, sentence_boundary).await;
    }
    turn
}

fn is_empty_audio(result: &Result<AudioDto, String>) -> bool {
    matches!(result, Err(error) if error.starts_with("No audio data"))
}

async fn ensure_connected(session: &mut Option<Session>) -> Result<(), String> {
    if session.is_some() {
        return Ok(());
    }
    let mut last_error = "Failed to connect to WebSocket".to_string();
    for endpoint in &ENDPOINTS {
        match open_session(endpoint).await {
            Ok(opened) => {
                *session = Some(opened);
                return Ok(());
            }
            Err(error) => {
                eprintln!("edge tts connect failed: {error}");
                last_error = error;
            }
        }
    }
    Err(last_error)
}

async fn open_session(endpoint: &Endpoint) -> Result<Session, String> {
    let connection_id = random_id();
    let url = synth_url(endpoint, &connection_id);
    let mut request = url
        .into_client_request()
        .map_err(|error| error.to_string())?;
    insert_header(request.headers_mut(), USER_AGENT, USER_AGENT_VALUE)?;
    insert_header(request.headers_mut(), "Origin", EDGE_ORIGIN)?;
    insert_header(request.headers_mut(), "Pragma", "no-cache")?;
    insert_header(request.headers_mut(), "Cache-Control", "no-cache")?;
    let connect = timeout(CONNECT_TIMEOUT, connect_async(request))
        .await
        .map_err(|_| "Connection timeout".to_string())?
        .map_err(|error| error.to_string())?;
    let (socket, _response) = connect;
    Ok(Session { socket })
}

async fn speak(session: &mut Session, ssml: &str, sentence_boundary: bool) -> Turn {
    let request_id = random_id();
    if let Err(error) = session
        .socket
        .send(Message::Text(speech_config(sentence_boundary).into()))
        .await
    {
        return Turn {
            result: Err(error.to_string()),
            alive: false,
        };
    }
    if let Err(error) = session
        .socket
        .send(Message::Text(ssml_request(&request_id, ssml).into()))
        .await
    {
        return Turn {
            result: Err(error.to_string()),
            alive: false,
        };
    }
    if let Err(error) = session.socket.flush().await {
        return Turn {
            result: Err(error.to_string()),
            alive: false,
        };
    }

    let mut audio = Vec::new();
    let mut chunks = Vec::new();
    let mut paths = Vec::new();
    let mut response_body = String::new();
    let mut frames = Vec::new();
    let deadline = tokio::time::Instant::now() + AUDIO_TIMEOUT;
    while tokio::time::Instant::now() < deadline {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        let message = match timeout(remaining, session.socket.next()).await {
            Err(_) => {
                let result = if audio.is_empty() {
                    Err(empty_audio_error(&paths, &response_body, &frames))
                } else {
                    Err("Connection timeout".to_string())
                };
                return Turn {
                    result,
                    alive: false,
                };
            }
            Ok(None) => {
                let result = if audio.is_empty() {
                    Err(empty_audio_error(&paths, &response_body, &frames))
                } else {
                    Err("WebSocket connection closed".to_string())
                };
                return Turn {
                    result,
                    alive: false,
                };
            }
            Ok(Some(Err(error))) => {
                return Turn {
                    result: Err(error.to_string()),
                    alive: false,
                };
            }
            Ok(Some(Ok(message))) => message,
        };
        match message {
            Message::Binary(bytes) => {
                let frame = append_audio(&bytes, &mut audio, &request_id);
                frames.push(format!("{}/{}", bytes.len(), frame.payload_len));
                remember_path(
                    &mut paths,
                    &frame.path.unwrap_or_else(|| "binary".to_string()),
                );
            }
            Message::Text(text) => {
                let text = text.as_str();
                let message_request = header_value(text, "X-RequestId");
                if message_request.is_some() && message_request != Some(request_id.as_str()) {
                    continue;
                }
                if let Some(path) = header_value(text, "Path") {
                    remember_path(&mut paths, path);
                    if path == "response" {
                        if let Some(body) = text.split_once("\r\n\r\n").map(|(_, body)| body.trim())
                        {
                            if !body.is_empty() {
                                response_body = body.to_string();
                            }
                        }
                    }
                }
                if text.contains("Path:audio.metadata") {
                    if let Some(chunk) = parse_metadata(text) {
                        chunks.push(chunk);
                    }
                }
                if text.contains("Path:turn.end") {
                    let result = if audio.is_empty() {
                        Err(empty_audio_error(&paths, &response_body, &frames))
                    } else {
                        Ok(AudioDto {
                            mime_type: MIME_TYPE.to_string(),
                            audio_base64: base64::engine::general_purpose::STANDARD.encode(audio),
                            chunks,
                        })
                    };
                    return Turn {
                        result,
                        alive: true,
                    };
                }
            }
            Message::Close(frame) => {
                let result = if audio.is_empty() {
                    Err(close_audio_error(
                        &paths,
                        &response_body,
                        &frames,
                        frame.as_ref(),
                    ))
                } else {
                    Ok(AudioDto {
                        mime_type: MIME_TYPE.to_string(),
                        audio_base64: base64::engine::general_purpose::STANDARD.encode(audio),
                        chunks,
                    })
                };
                return Turn {
                    result,
                    alive: false,
                };
            }
            Message::Ping(payload) => {
                if session.socket.send(Message::Pong(payload)).await.is_err() {
                    return Turn {
                        result: Err("WebSocket connection closed".to_string()),
                        alive: false,
                    };
                }
            }
            Message::Pong(_) | Message::Frame(_) => {}
        }
    }
    Turn {
        result: if audio.is_empty() {
            Err(empty_audio_error(&paths, &response_body, &frames))
        } else {
            Err("Connection timeout".to_string())
        },
        alive: false,
    }
}

fn voices_client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .use_native_tls()
            .build()
            .expect("edge tts http client")
    })
}

fn synth_url(endpoint: &Endpoint, connection_id: &str) -> String {
    let mut url = format!(
        "{}?TrustedClientToken={TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC={}&Sec-MS-GEC-Version=2-{CHROMIUM_FULL_VERSION}&ConnectionId={connection_id}",
        endpoint.url,
        sec_ms_gec::generate_now()
    );
    if endpoint.subscription_key {
        url.push_str("&Ocp-Apim-Subscription-Key=");
        url.push_str(TRUSTED_CLIENT_TOKEN);
    }
    url
}

fn speech_config(sentence_boundary: bool) -> String {
    let sentence_boundary = if sentence_boundary { "true" } else { "false" };
    let body = format!(
        r#"{{"context":{{"synthesis":{{"audio":{{"metadataoptions":{{"sentenceBoundaryEnabled":"{sentence_boundary}","wordBoundaryEnabled":"true"}},"outputFormat":"{OUTPUT_FORMAT}"}}}}}}}}"#
    );
    format!(
        "X-Timestamp:{}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n{body}\r\n",
        browser_date()
    )
}

fn ssml_request(request_id: &str, ssml: &str) -> String {
    format!(
        "X-RequestId:{request_id}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:{}Z\r\nPath:ssml\r\n\r\n{}",
        browser_date(),
        ssml.trim()
    )
}

fn ssml_template(text: &str, voice: &str, lang: &str) -> String {
    let text = escape_xml(text);
    format!(
        "<speak version=\"1.0\" xmlns=\"http://www.w3.org/2001/10/synthesis\" xmlns:mstts=\"https://www.w3.org/2001/mstts\" xml:lang=\"{lang}\">\n    <voice name=\"{voice}\">\n        <prosody pitch=\"+0Hz\" rate=\"1.0\" volume=\"100.0\">\n            {text}\n        </prosody>\n    </voice>\n</speak>"
    )
}

fn random_id() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}

fn insert_header(
    headers: &mut tokio_tungstenite::tungstenite::http::HeaderMap,
    name: impl tokio_tungstenite::tungstenite::http::header::IntoHeaderName,
    value: &str,
) -> Result<(), String> {
    let value = value.parse().map_err(
        |error: tokio_tungstenite::tungstenite::http::header::InvalidHeaderValue| error.to_string(),
    )?;
    headers.insert(name, value);
    Ok(())
}

fn remember_path(paths: &mut Vec<String>, path: &str) {
    if !path.is_empty() {
        paths.push(path.to_string());
    }
}

fn empty_audio_error(paths: &[String], response: &str, frames: &[String]) -> String {
    let mut detail = if paths.is_empty() {
        "No audio data".to_string()
    } else {
        format!("No audio data ({})", paths.join(", "))
    };
    let response = response.split_whitespace().collect::<Vec<_>>().join(" ");
    if !response.is_empty() {
        detail.push_str("; response ");
        detail.push_str(&response);
    }
    if !frames.is_empty() {
        detail.push_str("; frames ");
        detail.push_str(&frames.join(", "));
    }
    detail
}

fn close_audio_error(
    paths: &[String],
    response: &str,
    frames: &[String],
    frame: Option<&tokio_tungstenite::tungstenite::protocol::CloseFrame>,
) -> String {
    let mut detail = empty_audio_error(paths, response, frames);
    let Some(frame) = frame else {
        return detail;
    };
    let code = u16::from(frame.code);
    let reason = frame.reason.trim();
    if reason.is_empty() {
        detail.push_str(&format!("; close {code}"));
    } else {
        detail.push_str(&format!("; close {code} {reason}"));
    }
    detail
}

fn escape_xml(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn header_value<'a>(header: &'a str, name: &str) -> Option<&'a str> {
    for line in header.split("\r\n") {
        let Some((key, value)) = line.split_once(':') else {
            continue;
        };
        if key.eq_ignore_ascii_case(name) {
            let value = value.trim();
            if !value.is_empty() {
                return Some(value);
            }
        }
    }
    None
}

struct AudioSlice {
    path: Option<String>,
    payload_len: usize,
}

fn append_audio(buffer: &[u8], audio: &mut Vec<u8>, request_id: &str) -> AudioSlice {
    if buffer.len() < 2 {
        return AudioSlice {
            path: None,
            payload_len: 0,
        };
    }
    let header_len = u16::from_be_bytes([buffer[0], buffer[1]]) as usize;
    if header_len > buffer.len() - 2 {
        return AudioSlice {
            path: None,
            payload_len: 0,
        };
    }
    let header = String::from_utf8_lossy(&buffer[2..2 + header_len]);
    let payload_len = buffer.len() - header_len - 2;
    if payload_len > 0
        && header.contains("Path:audio")
        && header_value(&header, "X-RequestId") == Some(request_id)
    {
        audio.extend_from_slice(&buffer[2 + header_len..]);
    }
    AudioSlice {
        path: header_value(&header, "Path").map(str::to_string),
        payload_len,
    }
}

fn parse_metadata(message: &str) -> Option<ChunkDto> {
    let json_start = message.find("\r\n\r\n")? + 4;
    let json: Value = serde_json::from_str(message[json_start..].trim()).ok()?;
    let metadata = json.get("Metadata")?.as_array()?;
    for item in metadata {
        let kind = item.get("Type")?.as_str()?;
        if kind != "WordBoundary" && kind != "SentenceBoundary" {
            continue;
        }
        let data = item.get("Data")?;
        let text = data
            .get("text")
            .and_then(|text| text.get("Text"))
            .and_then(Value::as_str)
            .unwrap_or("");
        return Some(ChunkDto {
            r#type: kind.to_string(),
            offset: json_number(data.get("Offset")?),
            duration: json_number(data.get("Duration")?),
            text: unescape_xml(text),
        });
    }
    None
}

fn json_number(value: &Value) -> f64 {
    value.as_f64().unwrap_or(0.0)
}

fn unescape_xml(text: &str) -> String {
    text.replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
}

fn voice_from_json(value: &Value) -> Option<VoiceDto> {
    let short_name = value.get("ShortName")?.as_str()?.to_string();
    let friendly = value
        .get("FriendlyName")
        .and_then(Value::as_str)
        .unwrap_or("");
    let locale_name = if friendly.contains('-') {
        friendly
            .rsplit('-')
            .next()
            .map(str::trim)
            .filter(|name| !name.is_empty())
            .map(str::to_string)
    } else {
        None
    };
    let display_name = short_name
        .rsplit('-')
        .next()
        .unwrap_or(short_name.as_str())
        .trim()
        .replace("Neural", "");
    Some(VoiceDto {
        lang: value.get("Locale")?.as_str()?.to_string(),
        display_name,
        locale_name,
        gender: value
            .get("Gender")
            .and_then(Value::as_str)
            .map(str::to_string),
        name: short_name,
    })
}

fn browser_date() -> String {
    let unix = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0);
    format_browser_date(unix)
}

fn format_browser_date(unix: u64) -> String {
    let days = (unix / 86_400) as i64;
    let seconds = unix % 86_400;
    let hour = seconds / 3600;
    let minute = (seconds % 3600) / 60;
    let second = seconds % 60;
    let (year, month, day) = civil_from_days(days);
    let weekday = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"][(days.rem_euclid(7)) as usize];
    let month_name = [
        "", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ][month as usize];
    format!(
        "{weekday}, {day:02} {month_name} {year:04} {hour:02}:{minute:02}:{second:02} GMT+0000 (Coordinated Universal Time)"
    )
}

fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if month <= 2 { y + 1 } else { y };
    (year, month as u32, day as u32)
}

#[cfg(test)]
mod tests {
    use super::{append_audio, format_browser_date, speech_config, ssml_request};

    #[test]
    fn formats_edge_timestamp() {
        assert_eq!(
            format_browser_date(1_773_576_000),
            "Sun, 15 Mar 2026 12:00:00 GMT+0000 (Coordinated Universal Time)"
        );
    }

    #[test]
    fn speech_config_matches_browser_shape() {
        let message = speech_config(false);
        assert!(message.starts_with("X-Timestamp:"));
        assert!(message.contains("Path:speech.config\r\n\r\n"));
        assert!(message.ends_with("\r\n"));
        let body = message.split("\r\n\r\n").nth(1).unwrap().trim();
        let json: serde_json::Value = serde_json::from_str(body).unwrap();
        let audio = &json["context"]["synthesis"]["audio"];
        assert_eq!(audio["metadataoptions"]["sentenceBoundaryEnabled"], "false");
        assert_eq!(audio["metadataoptions"]["wordBoundaryEnabled"], "true");
        assert_eq!(audio["outputFormat"], "webm-24khz-16bit-mono-opus");
        let long = speech_config(true);
        let long_body = long.split("\r\n\r\n").nth(1).unwrap().trim();
        let long_json: serde_json::Value = serde_json::from_str(long_body).unwrap();
        assert_eq!(
            long_json["context"]["synthesis"]["audio"]["metadataoptions"]
                ["sentenceBoundaryEnabled"],
            "true"
        );
    }

    #[test]
    fn ssml_request_includes_edge_timestamp() {
        let message = ssml_request("abc", "<speak></speak>");
        assert!(message.contains("X-RequestId:abc\r\n"));
        assert!(message.contains("Content-Type:application/ssml+xml\r\n"));
        assert!(message.contains("Z\r\nPath:ssml\r\n\r\n<speak></speak>"));
    }

    #[test]
    fn append_audio_ignores_header_only_frame() {
        let header = b"X-RequestId:abc\r\nPath:audio\r\n";
        let mut frame = Vec::new();
        frame.extend_from_slice(&(header.len() as u16).to_be_bytes());
        frame.extend_from_slice(header);
        let mut audio = Vec::new();
        let slice = append_audio(&frame, &mut audio, "abc");
        assert_eq!(slice.payload_len, 0);
        assert!(audio.is_empty());
        assert_eq!(slice.path.as_deref(), Some("audio"));
    }

    #[test]
    fn append_audio_keeps_payload() {
        let header = b"X-RequestId:abc\r\nPath:audio\r\n";
        let payload = b"opus-bytes";
        let mut frame = Vec::new();
        frame.extend_from_slice(&(header.len() as u16).to_be_bytes());
        frame.extend_from_slice(header);
        frame.extend_from_slice(payload);
        let mut audio = Vec::new();
        let slice = append_audio(&frame, &mut audio, "abc");
        assert_eq!(slice.payload_len, payload.len());
        assert_eq!(audio, payload);
    }
}
