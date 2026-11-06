package com.keepcape.plugin.capacitor.tts;

import com.keepcape.plugin.capacitor.tts.entity.TtsAudioResult;
import com.keepcape.plugin.capacitor.tts.entity.TtsEngineOptions;
import com.keepcape.plugin.capacitor.tts.entity.TtsVoice;

import java.util.List;
import java.util.concurrent.CompletableFuture;

/**
 * TTS音频提供者接口
 */
public interface ITtsAudioProvider extends IDispose {
    /**
     * 获取音频
     * @param text 文本
     */
    CompletableFuture<TtsAudioResult> getAudio(String text);

    /**
     * 获取语音列表
     */
    List<TtsVoice> getVoices();

    void resetProviderOptions(TtsEngineOptions ttsEngineOptions);

}






