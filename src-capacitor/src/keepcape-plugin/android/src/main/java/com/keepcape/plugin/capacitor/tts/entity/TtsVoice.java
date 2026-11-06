package com.keepcape.plugin.capacitor.tts.entity;

import java.util.List;

/**
 * TTS语音
 */
public class TtsVoice {
    /** 是否是默认 */
    public boolean isDefault;
    /** 语言 */
    public String lang;
    /** 显示名称 */
    public String displayName;
    /** 名称 */
    public String name;
    /** 地址 */
    public String voiceURI;
    /** 风格 */
    public List<String> styles;
    /** 角色 */
    public List<String> roles;
    /** 性别 */
    public String gender;
    /** 区域名称 */
    public String localeName;

    public TtsVoice() {
        this.isDefault = false;
    }
}



