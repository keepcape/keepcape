import Foundation

struct TtsDefinitionsType {
    static let notifyEventName = "ttsPlayerStateChanged"
    static let notifyStateStart = "start"
    static let notifyStatePause = "pause"
    static let notifyStateEnd = "end"
    static let notifyStateStop = "stop"
    /// 与 Android TtsDefinitionsType.notify_state_loading 对齐
    static let notifyStateLoading = "loading"
    /// 与 Android TtsDefinitionsType.notify_state_timeupdate 对齐
    static let notifyStateTimeupdate = "timeupdate"
    /// 与 Android TtsDefinitionsType.notify_state_error 对齐
    static let notifyStateError = "error"

    static let actionPlay = "com.keepcape.plugin.PLAY"
    static let actionPause = "com.keepcape.plugin.PAUSE"
    static let actionStop = "com.keepcape.plugin.STOP"
    static let actionPrevious = "com.keepcape.plugin.PREVIOUS"
    static let actionNext = "com.keepcape.plugin.NEXT"
    static let actionStartPlay = "com.keepcape.plugin.STARTPLAY"
    static let actionSetAudioSettings = "com.keepcape.plugin.SETSETTINGS"
    static let actionUpdateMetadata = "com.keepcape.plugin.UPDATEMETADATA"
}

enum TtsPlaybackState {
    case idle
    case playing
    case paused
    case stopped
}

/// 与 Android `TtsPlaybackCallbacks` 一致：播放器向 `TextToSpeech` 汇报状态，由后者统一 `notifyListeners`（含 utterance、timeupdate、前后台节流）。
protocol TtsPlaybackCallbacks: AnyObject {
    func onNotifyState(_ stateType: String)
    func onNotifyTimeUpdate(_ currentPositionMs: Int64)
    func requestPlayPreviousFromPlayer()
    func requestPlayNextFromPlayer()
}
