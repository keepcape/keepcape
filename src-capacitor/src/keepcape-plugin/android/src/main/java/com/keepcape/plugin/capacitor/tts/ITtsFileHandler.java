package com.keepcape.plugin.capacitor.tts;

import com.keepcape.plugin.capacitor.tts.entity.TtsEngineOptions;
import com.keepcape.plugin.capacitor.tts.entity.TtsVoice;
import com.keepcape.plugin.capacitor.tts.entity.Utterance;

import java.util.List;

public interface ITtsFileHandler {
    void reset(String engineName, String cacheDir, TtsEngineOptions ttsEngineOptions);

    void resetProviderOptions(String engineName, TtsEngineOptions ttsEngineOptions);

    Utterance getUtterance(String textsFilePath, String textId);

    Utterance getUtteranceByIndex(long index);

    void startCachingAudio(long index);

    List<TtsVoice> getVoices();

    byte[] synthesizeClip(String text, String voiceName, String lang);

    void removeFile(String filePath);

    void resetTextAudios();

    void dispose();
}
