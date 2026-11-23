use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::ipc::Response;
use tauri::{AppHandle, Emitter};

const BAIDU_HOSTS: &[&str] = &["pan.baidu.com", "pcs.baidu.com", "d.pcs.baidu.com"];
const REDIRECT_STATUSES: [u16; 5] = [301, 302, 303, 307, 308];
const MAX_REDIRECTS: usize = 5;

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HttpOptions {
    headers: Option<HashMap<String, String>>,
    response_type: Option<String>,
    request_body_type: Option<String>,
    content_length: Option<f64>,
    report_progress: Option<bool>,
    timeout: Option<u64>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RangeMeta {
    status: u16,
    partial: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    total_size: Option<u64>,
}

fn inflight() -> &'static Mutex<HashMap<String, tokio::sync::oneshot::Sender<()>>> {
    static INFLIGHT: std::sync::OnceLock<Mutex<HashMap<String, tokio::sync::oneshot::Sender<()>>>> =
        std::sync::OnceLock::new();
    INFLIGHT.get_or_init(|| Mutex::new(HashMap::new()))
}

fn range_meta() -> &'static Mutex<HashMap<String, RangeMeta>> {
    static META: std::sync::OnceLock<Mutex<HashMap<String, RangeMeta>>> =
        std::sync::OnceLock::new();
    META.get_or_init(|| Mutex::new(HashMap::new()))
}

fn shared_client() -> &'static reqwest::Client {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .tls_backend_rustls()
            .build()
            .expect("http client")
    })
}

fn range_client() -> &'static reqwest::Client {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .tls_backend_rustls()
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .expect("range http client")
    })
}

fn map_err(err: impl std::fmt::Display) -> String {
    err.to_string()
}

fn header_value<'a>(headers: &'a HashMap<String, String>, name: &str) -> Option<&'a str> {
    headers
        .iter()
        .find_map(|(key, value)| key.eq_ignore_ascii_case(name).then_some(value.as_str()))
}

fn host_of(url: &str) -> Option<String> {
    reqwest::Url::parse(url)
        .ok()
        .and_then(|parsed| parsed.host_str().map(str::to_string))
}

fn apply_baidu_user_agent(url: &str, headers: &mut HashMap<String, String>) {
    if header_value(headers, "user-agent").is_some() {
        return;
    }
    let Some(host) = host_of(url) else {
        return;
    };
    if BAIDU_HOSTS.contains(&host.as_str()) {
        headers.insert("User-Agent".into(), "pan.baidu.com".into());
    }
}

fn headers_for_hop(
    source: &HashMap<String, String>,
    from_url: &str,
    to_url: &str,
    range: Option<&str>,
) -> HashMap<String, String> {
    let same_host = host_of(from_url) == host_of(to_url);
    let mut next = HashMap::new();
    for (key, value) in source {
        if key.eq_ignore_ascii_case("range") {
            continue;
        }
        if key.eq_ignore_ascii_case("authorization") && !same_host {
            continue;
        }
        next.insert(key.clone(), value.clone());
    }
    if let Some(range) = range {
        next.insert("Range".into(), range.into());
    }
    apply_baidu_user_agent(to_url, &mut next);
    next
}

fn apply_headers(
    mut builder: reqwest::RequestBuilder,
    headers: &HashMap<String, String>,
) -> reqwest::RequestBuilder {
    for (key, value) in headers {
        builder = builder.header(key, value);
    }
    builder
}

fn with_timeout(
    mut builder: reqwest::RequestBuilder,
    options: &HttpOptions,
) -> reqwest::RequestBuilder {
    if let Some(timeout) = options.timeout {
        if timeout > 0 {
            builder = builder.timeout(Duration::from_millis(timeout));
        }
    }
    builder
}

fn http_error(status: u16, body: &str) -> String {
    let suffix = if body.is_empty() {
        String::new()
    } else {
        format!(",message: {body}")
    };
    match status {
        404 => format!("File not found! status: {status}{suffix}"),
        403 => format!("Forbidden! status: {status}{suffix}"),
        401 => format!("Unauthorized! status: {status}{suffix}"),
        _ => format!("HTTP error! status: {status}{suffix}"),
    }
}

fn begin_abort(url: &str) -> tokio::sync::oneshot::Receiver<()> {
    let (sender, receiver) = tokio::sync::oneshot::channel();
    inflight()
        .lock()
        .expect("http inflight")
        .insert(url.to_string(), sender);
    receiver
}

fn finish_abort(url: &str) {
    inflight().lock().expect("http inflight").remove(url);
}

async fn read_body(
    app: &AppHandle,
    url: &str,
    mut response: reqwest::Response,
    mut cancel: tokio::sync::oneshot::Receiver<()>,
    report_progress: bool,
    declared_length: u64,
    progress_base: u64,
    complete_body: bool,
) -> Result<Vec<u8>, String> {
    let mut received = 0u64;
    let mut body = Vec::new();
    loop {
        let next = tokio::select! {
            biased;
            _ = &mut cancel => return Err("AbortError".into()),
            chunk = response.chunk() => chunk.map_err(map_err)?,
        };
        let Some(chunk) = next else {
            break;
        };
        if chunk.is_empty() {
            continue;
        }
        received += chunk.len() as u64;
        body.extend_from_slice(&chunk);
        if report_progress {
            let _ = app.emit(
                "http-download-progress",
                serde_json::json!({
                    "url": url,
                    "contentLength": declared_length,
                    "receivedLength": progress_base + received,
                    "done": complete_body && declared_length > 0 && received >= declared_length,
                }),
            );
        }
    }
    if complete_body && declared_length > 0 && received < declared_length {
        return Err("Incomplete download".into());
    }
    Ok(body)
}

fn content_length_of(response: &reqwest::Response, fallback: Option<f64>) -> u64 {
    if let Some(length) = response.content_length() {
        return length;
    }
    fallback
        .filter(|value| value.is_finite() && *value > 0.0)
        .map(|value| value as u64)
        .unwrap_or(0)
}

fn parse_content_range_total(value: Option<&str>) -> Option<u64> {
    let value = value?;
    let (_, total) = value.split_once('/')?;
    let total = total.trim();
    if total == "*" {
        return None;
    }
    total.parse().ok()
}

fn redirect_target(
    current: &str,
    status: u16,
    headers: &reqwest::header::HeaderMap,
) -> Option<String> {
    if !REDIRECT_STATUSES.contains(&status) {
        return None;
    }
    let location = headers.get(reqwest::header::LOCATION)?.to_str().ok()?;
    let base = reqwest::Url::parse(current).ok()?;
    base.join(location).ok().map(|url| url.to_string())
}

enum Payload {
    Empty,
    Bytes(Vec<u8>),
    Form(reqwest::multipart::Form),
}

fn apply_payload(builder: reqwest::RequestBuilder, payload: Payload) -> reqwest::RequestBuilder {
    match payload {
        Payload::Empty => builder,
        Payload::Bytes(bytes) => builder.body(bytes),
        Payload::Form(form) => builder.multipart(form),
    }
}

async fn send(
    client: &reqwest::Client,
    method: reqwest::Method,
    url: &str,
    headers: &HashMap<String, String>,
    options: &HttpOptions,
    payload: Payload,
) -> Result<reqwest::Response, String> {
    let builder = apply_headers(client.request(method, url), headers);
    let builder = with_timeout(builder, options);
    apply_payload(builder, payload)
        .send()
        .await
        .map_err(map_err)
}

fn sends_json(_data: &Value, options: &HttpOptions) -> bool {
    if options.request_body_type.as_deref() == Some("raw") {
        return true;
    }
    options
        .headers
        .as_ref()
        .and_then(|headers| header_value(headers, "content-type"))
        .is_some_and(|value| value.to_ascii_lowercase().contains("application/json"))
}

fn json_text(data: &Value) -> String {
    match data {
        Value::String(text) => text.clone(),
        other => other.to_string(),
    }
}

fn post_payload(data: &Value, options: &HttpOptions) -> Payload {
    if sends_json(data, options) {
        return Payload::Bytes(json_text(data).into_bytes());
    }
    if let Some(fields) = data.as_object() {
        let mut form = reqwest::multipart::Form::new();
        for (key, value) in fields {
            let text = match value {
                Value::String(text) => text.clone(),
                other => other.to_string(),
            };
            form = form.text(key.clone(), text);
        }
        return Payload::Form(form);
    }
    if let Some(text) = data.as_str() {
        return Payload::Bytes(text.as_bytes().to_vec());
    }
    Payload::Empty
}

fn ensure_json_content_type(
    headers: &mut HashMap<String, String>,
    data: &Value,
    options: &HttpOptions,
) {
    if sends_json(data, options) && header_value(headers, "content-type").is_none() {
        headers.insert("Content-Type".into(), "application/json".into());
    }
}

async fn fetch_value(
    app: &AppHandle,
    method: reqwest::Method,
    url: String,
    options: HttpOptions,
    payload: Payload,
) -> Result<Value, String> {
    let mut headers = options.headers.clone().unwrap_or_default();
    apply_baidu_user_agent(&url, &mut headers);
    let cancel = begin_abort(&url);
    let result = async {
        let response = send(shared_client(), method, &url, &headers, &options, payload).await?;
        let status = response.status().as_u16();
        if !response.status().is_success() {
            let message = response.text().await.unwrap_or_default();
            return Err(http_error(status, &message));
        }
        let bytes = read_body(app, &url, response, cancel, false, 0, 0, false).await?;
        let kind = options.response_type.as_deref().unwrap_or("json");
        if kind == "text" {
            return Ok(Value::String(String::from_utf8_lossy(&bytes).into_owned()));
        }
        if kind != "json" {
            return Ok(Value::String(String::from_utf8_lossy(&bytes).into_owned()));
        }
        Ok(serde_json::from_slice(&bytes).unwrap_or(Value::Object(Default::default())))
    }
    .await;
    finish_abort(&url);
    result
}

async fn fetch_bytes(
    app: &AppHandle,
    url: String,
    options: HttpOptions,
) -> Result<Response, String> {
    let mut headers = options.headers.clone().unwrap_or_default();
    apply_baidu_user_agent(&url, &mut headers);
    let cancel = begin_abort(&url);
    let result = async {
        let response = send(
            shared_client(),
            reqwest::Method::GET,
            &url,
            &headers,
            &options,
            Payload::Empty,
        )
        .await?;
        let status = response.status().as_u16();
        if !response.status().is_success() {
            let message = response.text().await.unwrap_or_default();
            return Err(http_error(status, &message));
        }
        let report = options.report_progress.unwrap_or(false);
        let declared = content_length_of(&response, options.content_length);
        let bytes = read_body(app, &url, response, cancel, report, declared, 0, true).await?;
        Ok(Response::new(bytes))
    }
    .await;
    finish_abort(&url);
    result
}

#[tauri::command]
pub async fn http_get_value(
    app: AppHandle,
    url: String,
    options: Option<HttpOptions>,
) -> Result<Value, String> {
    fetch_value(
        &app,
        reqwest::Method::GET,
        url,
        options.unwrap_or_default(),
        Payload::Empty,
    )
    .await
}

#[tauri::command]
pub async fn http_get_bytes(
    app: AppHandle,
    url: String,
    options: Option<HttpOptions>,
) -> Result<Response, String> {
    fetch_bytes(&app, url, options.unwrap_or_default()).await
}

#[tauri::command]
pub async fn http_post_value(
    app: AppHandle,
    url: String,
    data: Option<Value>,
    options: Option<HttpOptions>,
) -> Result<Value, String> {
    let options = options.unwrap_or_default();
    let data = data.unwrap_or(Value::Null);
    let mut headers = options.headers.clone().unwrap_or_default();
    ensure_json_content_type(&mut headers, &data, &options);
    let mut next = options;
    next.headers = Some(headers);
    let payload = post_payload(&data, &next);
    fetch_value(&app, reqwest::Method::POST, url, next, payload).await
}

#[tauri::command]
pub async fn http_post_bytes(
    app: AppHandle,
    url: String,
    data: Option<Value>,
    options: Option<HttpOptions>,
) -> Result<Response, String> {
    let options = options.unwrap_or_default();
    let data = data.unwrap_or(Value::Null);
    let mut headers = options.headers.clone().unwrap_or_default();
    ensure_json_content_type(&mut headers, &data, &options);
    apply_baidu_user_agent(&url, &mut headers);
    let mut next = options;
    next.headers = Some(headers.clone());
    let payload = post_payload(&data, &next);
    let cancel = begin_abort(&url);
    let result = async {
        let response = send(
            shared_client(),
            reqwest::Method::POST,
            &url,
            &headers,
            &next,
            payload,
        )
        .await?;
        let status = response.status().as_u16();
        if !response.status().is_success() {
            let message = response.text().await.unwrap_or_default();
            return Err(http_error(status, &message));
        }
        let bytes = read_body(&app, &url, response, cancel, false, 0, 0, false).await?;
        Ok(Response::new(bytes))
    }
    .await;
    finish_abort(&url);
    result
}

#[tauri::command]
pub async fn http_get_range(
    app: AppHandle,
    id: String,
    url: String,
    start: u64,
    end: u64,
    options: Option<HttpOptions>,
) -> Result<Response, String> {
    if end < start {
        return Err(format!("Invalid byte range: {start}-{end}"));
    }
    let options = options.unwrap_or_default();
    let source = options.headers.clone().unwrap_or_default();
    let range_header = format!("bytes={start}-{}", end.saturating_sub(1));
    let cancel = begin_abort(&url);
    let result = async {
        let mut current = url.clone();
        let mut previous = url.clone();
        let mut seen = HashSet::new();
        for followed in 0..=MAX_REDIRECTS {
            if !seen.insert(current.clone()) {
                break;
            }
            let headers = headers_for_hop(&source, &previous, &current, Some(&range_header));
            let response = send(
                range_client(),
                reqwest::Method::GET,
                &current,
                &headers,
                &options,
                Payload::Empty,
            )
            .await?;
            let status = response.status().as_u16();
            if let Some(next) = redirect_target(&current, status, response.headers()) {
                if followed < MAX_REDIRECTS && !seen.contains(&next) {
                    previous = current;
                    current = next;
                    continue;
                }
            }
            if !response.status().is_success() && status != 206 {
                let message = response.text().await.unwrap_or_default();
                return Err(http_error(status, &message));
            }
            let partial = status == 206;
            let total_size = partial
                .then(|| {
                    parse_content_range_total(
                        response
                            .headers()
                            .get(reqwest::header::CONTENT_RANGE)
                            .and_then(|value| value.to_str().ok()),
                    )
                })
                .flatten();
            let stored = options
                .content_length
                .filter(|value| value.is_finite() && *value > 0.0)
                .map(|value| value as u64);
            let file_total = stored.unwrap_or(if partial {
                total_size.unwrap_or(0)
            } else {
                content_length_of(&response, None)
            });
            let progress_base = if partial { start } else { 0 };
            let report = options.report_progress.unwrap_or(false);
            let bytes = read_body(
                &app,
                &url,
                response,
                cancel,
                report,
                file_total,
                progress_base,
                false,
            )
            .await?;
            range_meta().lock().expect("range meta").insert(
                id.clone(),
                RangeMeta {
                    status,
                    partial,
                    total_size,
                },
            );
            return Ok(Response::new(bytes));
        }
        Err("Too many redirects".into())
    }
    .await;
    finish_abort(&url);
    result
}

#[tauri::command]
pub fn take_http_range_meta(id: String) -> Option<RangeMeta> {
    range_meta().lock().expect("range meta").remove(&id)
}

#[tauri::command]
pub fn http_abort(url: String) {
    if let Some(sender) = inflight().lock().expect("http inflight").remove(&url) {
        let _ = sender.send(());
    }
}
