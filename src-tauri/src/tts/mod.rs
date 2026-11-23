mod sec_ms_gec;
mod synthesize;

pub use synthesize::{AudioDto, VoiceDto};

#[tauri::command]
pub async fn tts_get_voices() -> Result<Vec<VoiceDto>, String> {
    synthesize::list_voices().await
}

#[tauri::command]
pub async fn tts_synthesize(text: String, voice: String, lang: String) -> Result<AudioDto, String> {
    let spoken = text.trim();
    if spoken.is_empty() {
        return Err("Text is null or empty".to_string());
    }
    synthesize::synthesize(spoken, voice.trim(), lang.trim()).await
}
