package com.keepcape.plugin.capacitor.tts.entity;

/**
 * TTS 音频片段边界信息
 * 用于 WordBoundary 或 SentenceBoundary 数据
 */
public class TtsChunk {
    /** 类型: "WordBoundary" 或 "SentenceBoundary" */
    public String type;
    /** 偏移量 (100纳秒单位) */
    public long offset;
    /** 持续时间 (100纳秒单位) */
    public long duration;
    /** 文本内容 */
    public String text;

    public TtsChunk() {
    }

    public TtsChunk(String type, long offset, long duration, String text) {
        this.type = type;
        this.offset = offset;
        this.duration = duration;
        this.text = text;
    }
}
