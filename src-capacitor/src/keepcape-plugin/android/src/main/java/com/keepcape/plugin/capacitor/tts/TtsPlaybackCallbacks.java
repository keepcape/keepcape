package com.keepcape.plugin.capacitor.tts;

/**
 * {@link TtsAudioPlayerService} 将 ExoPlayer / MediaSession 上的切歌、状态与进度转发到宿主（通常为 {@link TextToSpeech}）。
 */
public interface TtsPlaybackCallbacks {

    void requestPlayPreviousFromPlayer();

    void requestPlayNextFromPlayer();

    void onNotifyState(String stateType);

    void onNotifyTimeUpdate(long currentPositionMs);
}
