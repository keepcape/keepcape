package com.keepcape.plugin.capacitor.tts.entity;

import java.util.List;

/**
 * TTS音频结果
 */
public class TtsAudioResult {
    /** 是否获取成功 */
    public boolean success;
    /** 代号 */
    public Integer code;
    /** 音频数据 (byte数组) */
    public byte[] audio;
    /** 描述信息 */
    public String description;
    /** 音频片段边界信息列表 (WordBoundary/SentenceBoundary) */
    public List<TtsChunk> chunks;

    public TtsAudioResult() {
        this.success = false;
    }
}



