package com.keepcape.plugin.capacitor.tts.entity;

import java.util.ArrayList;
import java.util.List;

public class Utterance {
    public String text;
    public String rawText;
    public String audioUrl;
    public UtteranceExtra extra;
    public String textId;
    public String textSourceId;
    public String audio;
    public String filePath;
    public boolean isLast;
    /** 音频片段边界信息列表 (WordBoundary/SentenceBoundary) */
    public List<TtsChunk> chunks;
    public double currentTime;

    public long index;

    public Utterance deepCopy() {
        Utterance copied = new Utterance();
        copied.text = this.text;
        copied.rawText = this.rawText;
        copied.audioUrl = this.audioUrl;
        copied.textId = this.textId;
        copied.textSourceId = this.textSourceId;
        copied.audio = this.audio;
        copied.filePath = this.filePath;
        copied.isLast = this.isLast;
        copied.currentTime = this.currentTime;
        copied.index = this.index;

        if (this.extra != null) {
            UtteranceExtra copiedExtra = new UtteranceExtra();
            copiedExtra.url = this.extra.url;
            copiedExtra.offset = this.extra.offset;
            copiedExtra.endOffset = this.extra.endOffset;
            copied.extra = copiedExtra;
        }

        if (this.chunks != null) {
            List<TtsChunk> copiedChunks = new ArrayList<>(this.chunks.size());
            for (TtsChunk chunk : this.chunks) {
                if (chunk == null) {
                    copiedChunks.add(null);
                    continue;
                }
                copiedChunks.add(new TtsChunk(chunk.type, chunk.offset, chunk.duration, chunk.text));
            }
            copied.chunks = copiedChunks;
        }

        return copied;
    }

}
