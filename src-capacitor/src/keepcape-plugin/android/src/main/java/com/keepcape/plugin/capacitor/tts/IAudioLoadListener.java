package com.keepcape.plugin.capacitor.tts;

import com.keepcape.plugin.capacitor.tts.entity.Utterance;

public interface IAudioLoadListener {
    void onAudioLoadedSuccess(Utterance utterance);

    void onAudioLoadedFail(Utterance utterance,String errorMsg);
}
