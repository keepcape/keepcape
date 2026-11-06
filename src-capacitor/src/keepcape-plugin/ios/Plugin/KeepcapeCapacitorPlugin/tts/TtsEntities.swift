import Foundation
import Capacitor

// MARK: - TTS Voice
struct TtsVoice: Codable {
    var isDefault: Bool = false
    var lang: String?
    var displayName: String?
    var name: String?
    var voiceURI: String?
    var styles: [String]?
    var roles: [String]?
    /// 性别
    var gender: String?
    /// 区域名称
    var localeName: String?
}

// MARK: - Voice Settings
struct VoiceSettings: Codable {
    var pitch: Double = 1.0
    var lang: String = "en-us"
    var voiceName: String = "en-US-AvaMultilingualNeural"
    var styleMap: [String: String]?
    var roleMap: [String: String]?
}

// MARK: - TTS Engine Extra Options
struct TtsEngineExtraOptions: Codable {
}

// MARK: - TTS Engine Options
struct TtsEngineOptions: Codable {
    var name: String?
    var title: String?
    var isCurrent: Bool = false
    var extra: TtsEngineExtraOptions?
    var voiceSettings: VoiceSettings?
    /// Edge TTS 使用的 User-Agent，来自 AppSettings.edgeTtsUserAgent
    var edgeTtsUserAgent: String?

    init(name: String? = nil, title: String? = nil, isCurrent: Bool = false) {
        self.name = name
        self.title = title
        self.isCurrent = isCurrent
        self.voiceSettings = VoiceSettings()
    }
}

// MARK: - Utterance Extra
struct UtteranceExtra: Codable {
    var url: String?
    var offset: Int64 = 0
    var endOffset: Int64 = 0
}

// MARK: - TTS Chunk (WordBoundary / SentenceBoundary，与 Android 及前端 ITtsAudioProvider 对齐)
struct TtsChunk: Codable {
    /// "WordBoundary" 或 "SentenceBoundary"
    var type: String?
    /// 偏移（100 纳秒单位）
    var offset: Int64 = 0
    var duration: Int64 = 0
    var text: String?
}

// MARK: - Utterance
struct Utterance: Codable {
    var text: String?
    var rawText: String?
    var audioUrl: String?
    var extra: UtteranceExtra?
    var textId: String?
    var textSourceId: String?
    var audio: String?
    var filePath: String?
    var isLast: Bool?
    var index: Int64?
    var chunks: [TtsChunk]?

    init() {
        index = 0
        isLast = false
    }
}

// MARK: - TTS Audio Result
struct TtsAudioResult: Codable {
    var success: Bool = false
    var code: Int?
    var audio: Data?
    var description: String?
    var chunks: [TtsChunk]?
}

// MARK: - Interfaces
protocol IAudioLoadListener: AnyObject {
    func onAudioLoadedSuccess(utterance: Utterance)
    func onAudioLoadedFail(utterance: Utterance, errorMsg: String)
}

protocol ITtsFileHandler {
    func reset(engineName: String, cacheDir: String, options: TtsEngineOptions)
    func resetProviderOptions(engineName: String, options: TtsEngineOptions)
    func getUtterance(textsFilePath: String, textId: String) -> Utterance?
    func getUtteranceByIndex(index: Int64) -> Utterance?
    /// 与 Android `TtsFileHandler.startCachingAudio(long)` 对齐
    func startCachingAudio(index: Int64)
    func getUtterancesSize() -> Int?
    func getVoices() -> [TtsVoice]
    func removeFile(filePath: String)
    func resetTextAudios()
    func dispose()
}

protocol ITextToSpeech {
    func ttsProviderInitialize(_ call: CAPPluginCall)
    func ttsGetVoices(_ call: CAPPluginCall)
    func ttsSetSettings(_ call: CAPPluginCall)
    func ttsChangeProviderOptions(_ call: CAPPluginCall)
    func ttsPlayerSetMetaData(_ call: CAPPluginCall)
    func ttsPlayerStartPlay(_ call: CAPPluginCall)
    func ttsPlayerAction(_ call: CAPPluginCall)
    func ttsPlayerGetState(_ call: CAPPluginCall)
    func ttsSynthesizeClip(_ call: CAPPluginCall)
    func resetTextAudios(_ call: CAPPluginCall)
    func ttsProviderDispose(_ call: CAPPluginCall)
    func ttsPlayerDispose(_ call: CAPPluginCall)
    func ttsDispose(_ call: CAPPluginCall)
    func setNotifyListeners(_ plugin: KeepcapeCapacitorPlugin?)
    /// 与 Android `ITextToSpeech.setAppInForeground` 对齐（用于 timeupdate 后台节流与回前台补发）
    func setAppInForeground(_ isForeground: Bool)
}
