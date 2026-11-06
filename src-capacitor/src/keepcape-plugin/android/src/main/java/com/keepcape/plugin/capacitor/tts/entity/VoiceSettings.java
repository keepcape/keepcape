package com.keepcape.plugin.capacitor.tts.entity;

import java.util.Map;

/**
 * 语音设置
 */
public class VoiceSettings {
    /** 音高，默认1，范围0~2 */
    public double pitch = 1.0;
    /** 语言 */
    public String lang;
    /** 声音标识 */
    public String voiceName;
    /** 风格 key=voiceName,value=style */
    public Map<String, String> styleMap;
    /** 角色 */
    public Map<String, String> roleMap;

    public VoiceSettings() {
        this.lang = "en-us";
        this.voiceName = "en-US-AvaMultilingualNeural";
    }
}



