package com.keepcape.plugin.capacitor.tts.entity;

/**
 * TTS引擎选项
 */
public class TtsEngineOptions {
    public String name;
    public String title;
    public boolean isCurrent;
    public TtsEngineExtraOptions extra;
    /**
     * 发音参数
     */
    public VoiceSettings voiceSettings;
    /**
     * Edge TTS 使用的 User-Agent，从 AppSettings.edgeTtsUserAgent 注入
     */
    public String edgeTtsUserAgent;

    public TtsEngineOptions(String name, String title, boolean isCurrent) {
        this.name = name;
        this.title = title;
        this.isCurrent = isCurrent;
        this.voiceSettings = new VoiceSettings();
    }
}



