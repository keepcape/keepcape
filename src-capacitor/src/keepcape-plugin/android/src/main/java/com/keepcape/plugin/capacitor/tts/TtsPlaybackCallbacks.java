package com.keepcape.plugin.capacitor.tts;

/**
 * {@link TtsAudioPlayerService} 将 ExoPlayer / MediaSession 上的切歌、状态与进度转发到宿主（通常为 {@link TextToSpeech}）。
 */
public interface TtsPlaybackCallbacks {

    void requestPlayPreviousFromPlayer();

    void requestPlayNextFromPlayer();

    /** 系统媒体会话或状态栏要求完全停止，而不是暂停。 */
    void requestStopFromPlayer();

    void onNotifyState(String stateType);

    void onNotifyTimeUpdate(long currentPositionMs);
}
