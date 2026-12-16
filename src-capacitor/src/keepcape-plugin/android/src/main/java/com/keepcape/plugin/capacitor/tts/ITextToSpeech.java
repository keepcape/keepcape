package com.keepcape.plugin.capacitor.tts;

import com.getcapacitor.PluginCall;
import com.keepcape.plugin.capacitor.INotifyListeners;

public interface ITextToSpeech {
    void ttsProviderInitialize(PluginCall call);

    void ttsGetVoices(PluginCall call);

    void ttsSetSettings(PluginCall call);

    void ttsChangeProviderOptions(PluginCall call);

    void ttsPlayerSetMetaData(PluginCall call);

    void ttsPlayerStartPlay(PluginCall call);

    void ttsPlayerAction(PluginCall call);

    void ttsPlayerGetState(PluginCall call);

    void ttsSynthesizeClip(PluginCall call);

    void resetTextAudios(PluginCall call);

    void ttsDispose(PluginCall call);

    void shutdown();

    void setNotifyListeners(INotifyListeners iNotifyListeners);

    void setAppInForeground(boolean isForeground);
}
