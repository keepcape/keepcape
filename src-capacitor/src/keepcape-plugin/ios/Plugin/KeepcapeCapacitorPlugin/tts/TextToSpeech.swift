import Foundation
import Capacitor

@objc final class TextToSpeech: NSObject, ITextToSpeech, IAudioLoadListener, TtsPlaybackCallbacks {
    private static let TAG = "TextToSpeech"

    private static var instance: TextToSpeech?
    private var ttsFileHandler: TtsFileHandler?
    private weak var plugin: KeepcapeCapacitorPlugin?
    private let queue = DispatchQueue(label: "com.keepcape.tts", qos: .userInitiated)

    private var title: String?
    private var coverUrl: String?
    private var playingUtterance: Utterance?
    private var playingUtteranceDict: [String: Any]?
    private var playingIndex: Int64 = -1

    private var isAppInForeground: Bool = true
    private var lastTimeUpdateMs: Int64 = -1

    static func getInstance() -> TextToSpeech {
        if let instance = instance {
            return instance
        }
        let newInstance = TextToSpeech()
        instance = newInstance
        newInstance.initialized()
        return newInstance
    }

    private override init() {
        super.init()
    }

    private func initialized() {
        self.ttsFileHandler = TtsFileHandler(audioLoadListener: self)
    }

    func setNotifyListeners(_ plugin: KeepcapeCapacitorPlugin?) {
        self.plugin = plugin
        if plugin != nil {
            TtsAudioPlayerService.shared.initialize(plugin: plugin!)
            TtsAudioPlayerService.shared.attachCallbacks(self)
        } else {
            TtsAudioPlayerService.shared.detachCallbacks()
        }
    }

    func setAppInForeground(_ isForeground: Bool) {
        let was = isAppInForeground
        isAppInForeground = isForeground
        if !was && isForeground && lastTimeUpdateMs >= 0 {
            notify(TtsDefinitionsType.notifyStateTimeupdate, currentTimeMs: lastTimeUpdateMs)
        }
    }

    func ttsProviderInitialize(_ call: CAPPluginCall) {
        let engineName = call.getString("engineName") ?? "edge"
        let cacheDir = sanitizeFilePath(call.getString("cacheDir"))
        let options = parseEngineOptions(call.getObject("ttsEngineOptions"))
        ttsFileHandler?.reset(engineName: engineName, cacheDir: cacheDir, options: options)

        call.resolve([
            "available": true
        ])
    }

    func ttsGetVoices(_ call: CAPPluginCall) {
        queue.async {
            let voices = self.ttsFileHandler?.getVoices()
            let voicesArray = self.encodeToJsonArray(voices ?? [])
            call.resolve([
                "voices": voicesArray
            ])
        }
    }

    func ttsSetSettings(_ call: CAPPluginCall) {
        let rate = call.getFloat("rate")
        let volume = call.getFloat("volume")
        TtsAudioPlayerService.shared.setSettings(rate: rate, volume: volume)
        call.resolve()
    }

    func ttsChangeProviderOptions(_ call: CAPPluginCall) {
        let engineName = call.getString("engineName") ?? "edge"
        let options = parseEngineOptions(call.getObject("ttsEngineOptions"))
        ttsFileHandler?.resetProviderOptions(engineName: engineName, options: options)
        call.resolve()
    }

    func ttsPlayerSetMetaData(_ call: CAPPluginCall) {
        let title = call.getString("title")
        let coverUrl = sanitizeFilePath(call.getString("coverUrl"))
        updateMetadata(title: title, coverUrl: coverUrl)
        call.resolve()
    }

    func ttsPlayerStartPlay(_ call: CAPPluginCall) {
        let filePath = sanitizeFilePath(call.getString("filePath"))
        let textId = call.getString("textId")
        guard !filePath.isEmpty, let textId = textId else {
            call.reject("Missing required parameters: filePath = \(call.getString("filePath") ?? ""), textId = \(call.getString("textId") ?? "")")
            return
        }
        ttsPlay(filePath: filePath, textId: textId)
        call.resolve()
    }

    func ttsPlayerAction(_ call: CAPPluginCall) {
        let action = call.getString("action") ?? ""
        switch action {
        case "pause":
            pause()
        case "resume":
            resume()
        case "stop":
            stop()
        default:
            break
        }
        call.resolve()
    }

    func ttsPlayerGetState(_ call: CAPPluginCall) {
        let state = TtsAudioPlayerService.shared.getState()
        call.resolve(state)
    }

    func ttsSynthesizeClip(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? ""
        let voiceName = call.getString("voiceName") ?? ""
        let lang = call.getString("lang") ?? ""
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            call.reject("Text is empty")
            return
        }
        guard let handler = ttsFileHandler else {
            call.reject("TTS is not ready")
            return
        }
        Task {
            guard let audio = await handler.synthesizeClip(text: text, voiceName: voiceName, lang: lang) else {
                call.reject("Could not synthesize audio")
                return
            }
            call.resolve([
                "audioBase64": audio.base64EncodedString(),
                "mimeType": "audio/mpeg",
            ])
        }
    }

    func resetTextAudios(_ call: CAPPluginCall) {
        stopPlaybackOnly()
        ttsFileHandler?.resetTextAudios()
        call.resolve()
    }

    func ttsProviderDispose(_ call: CAPPluginCall) {
        call.resolve()
    }

    func ttsPlayerDispose(_ call: CAPPluginCall) {
        TtsAudioPlayerService.shared.dispose()
        call.resolve()
    }

    func ttsDispose(_ call: CAPPluginCall) {
        dispose()
        call.resolve()
    }

    // MARK: - TtsPlaybackCallbacks

    func onNotifyState(_ stateType: String) {
        notify(stateType)
    }

    func onNotifyTimeUpdate(_ currentPositionMs: Int64) {
        lastTimeUpdateMs = currentPositionMs
        notify(TtsDefinitionsType.notifyStateTimeupdate, currentTimeMs: currentPositionMs)
    }

    func requestPlayPreviousFromPlayer() {
        playPrevious()
    }

    func requestPlayNextFromPlayer() {
        playNext()
    }

    // MARK: - Playback（与 Android TextToSpeech 对齐）

    private func stopPlaybackOnly() {
        TtsAudioPlayerService.shared.stopPlaybackOnly()
    }

    private func ttsPlay(filePath: String, textId: String) {
        stopPlaybackOnly()
        ttsFileHandler?.resetTextAudios()
        playingIndex = -1

        queue.async {
            var ut = self.ttsFileHandler?.getUtterance(textsFilePath: filePath, textId: textId)
            if ut == nil {
                ut = self.ttsFileHandler?.getUtteranceByIndex(index: 0)
            }
            guard let utterance = ut else { return }
            self.playingUtterance = utterance
            DispatchQueue.main.async {
                self.checkPlay(utterance)
            }
        }
    }

    private func checkPlay(_ utterance: Utterance) {
        if playingIndex != utterance.index {
            if let idx = utterance.index {
                ttsFileHandler?.startCachingAudio(index: idx)
            }
        }
        playingIndex = utterance.index ?? playingIndex

        // 与 Android TextToSpeech.checkPlay 对齐：先设置元数据，再播放 URL
        TtsAudioPlayerService.shared.setMetadata(title: title, coverUrl: coverUrl)
        TtsAudioPlayerService.shared.setCurrentText(utterance.text)

        if let audioUrl = utterance.audioUrl, !audioUrl.isEmpty {
            playingUtteranceDict = utterancePayloadWithoutText(utterance)
            playingUtterance = utterance
            TtsAudioPlayerService.shared.playUrl(audioUrl)
        } else {
            playingUtteranceDict = utterancePayloadWithoutText(utterance)
            notify(TtsDefinitionsType.notifyStateLoading)
        }
    }

    private func pause() {
        TtsAudioPlayerService.shared.pause()
    }

    private func resume() {
        TtsAudioPlayerService.shared.resume()
    }

    /// 与 Android `TextToSpeech.stop()` 完全对齐：
    /// 1. 先调用 service.stop() 阻塞等待播放器停止（期间可能触发 pause 回调）
    /// 2. 重置文件状态
    /// 3. 显式发送 stop 通知（携带最后的 playingUtteranceDict）
    /// 4. 清空播放状态
    private func stop() {
        if Thread.isMainThread {
            TtsAudioPlayerService.shared.stop()
        } else {
            DispatchQueue.main.sync {
                TtsAudioPlayerService.shared.stop()
            }
        }
        ttsFileHandler?.resetTextAudios()
        notify(TtsDefinitionsType.notifyStateStop)
        playingUtterance = nil
        playingUtteranceDict = nil
        playingIndex = -1
    }

    private func playPrevious() {
        queue.async {
            let index = self.playingIndex - 1
            guard let ut = self.ttsFileHandler?.getUtteranceByIndex(index: index) else { return }
            DispatchQueue.main.async {
                self.playingUtterance = ut
                self.checkPlay(ut)
            }
        }
    }

    private func playNext() {
        queue.async {
            let index = self.playingIndex + 1
            guard let ut = self.ttsFileHandler?.getUtteranceByIndex(index: index) else { return }
            DispatchQueue.main.async {
                self.playingUtterance = ut
                self.checkPlay(ut)
            }
        }
    }

    private func dispose() {
        queue.async {
            self.stop()
            self.ttsFileHandler?.dispose()
        }
    }

    private func updateMetadata(title: String?, coverUrl: String?) {
        if let title = title {
            self.title = title
        }
        if let coverUrl = coverUrl {
            self.coverUrl = coverUrl
        }
        TtsAudioPlayerService.shared.setMetadata(title: self.title, coverUrl: self.coverUrl)
    }

    private func notify(_ type: String, currentTimeMs: Int64 = -1) {
        guard let plugin = plugin else { return }

        if type == TtsDefinitionsType.notifyStateTimeupdate {
            lastTimeUpdateMs = currentTimeMs
            let timeSeconds = Double(currentTimeMs) / 1000.0
            if var u = playingUtteranceDict {
                u["currentTime"] = timeSeconds
                playingUtteranceDict = u
            }
            // 后台时仅保留最新进度，不向前台桥接高频事件，避免解锁后出现事件堆积感
            if !isAppInForeground {
                return
            }
        }

        var payload = JSObject()
        payload["state"] = type
        if let dict = playingUtteranceDict {
            payload["utterance"] = dictionaryToJSObject(dict)
        } else {
            payload["utterance"] = JSObject()
        }

        plugin.notifyListeners(TtsDefinitionsType.notifyEventName, data: payload)
    }

    /// Capacitor 8：`JSObject` = `[String: JSValue]`，不能直接把 `[String: Any]` 赋给子键。
    private func dictionaryToJSObject(_ dict: [String: Any]) -> JSObject {
        var o = JSObject()
        for (k, v) in dict {
            if let jv = anyToJSValue(v) {
                o[k] = jv
            }
        }
        return o
    }

    private func anyToJSValue(_ value: Any) -> JSValue? {
        switch value {
        case let s as String:
            return s
        case let b as Bool:
            return b
        case let i as Int:
            return i
        case let i as Int8:
            return Int(i)
        case let i as Int16:
            return Int(i)
        case let i as Int32:
            return Int(i)
        case let i as Int64:
            return Int(i)
        case let u as UInt:
            return Int(u)
        case let u as UInt32:
            return Int(u)
        case let u as UInt64:
            if u <= UInt64(Int.max) {
                return Int(u)
            }
            return NSNumber(value: u)
        case let d as Double:
            return d
        case let f as Float:
            return Double(f)
        case let n as NSNumber:
            return n
        case is NSNull:
            return NSNull()
        case let arr as [Any]:
            let converted: [JSValue] = arr.compactMap { anyToJSValue($0) }
            return converted
        case let nested as [String: Any]:
            return dictionaryToJSObject(nested)
        case let dict as NSDictionary:
            var swift: [String: Any] = [:]
            dict.enumerateKeysAndObjects { key, obj, _ in
                if let ks = key as? String {
                    swift[ks] = obj
                }
            }
            return dictionaryToJSObject(swift)
        case let arr as NSArray:
            return arr.compactMap { anyToJSValue($0) }
        default:
            return nil
        }
    }

    private func utterancePayloadWithoutText(_ utterance: Utterance) -> [String: Any] {
        guard let data = try? JSONEncoder().encode(utterance),
              var json = try? JSONSerialization.jsonObject(with: data, options: []) as? [String: Any] else {
            return [:]
        }
        json.removeValue(forKey: "text")
        return json
    }

    private func sanitizeFilePath(_ path: String?) -> String {
        guard let path = path else { return "" }
        if path.hasPrefix("file://") {
            return String(path.dropFirst(7))
        }
        return path
    }

    private func parseEngineOptions(_ options: JSObject?) -> TtsEngineOptions {
        guard let options = options else {
            return TtsEngineOptions()
        }
        do {
            let data = try JSONSerialization.data(withJSONObject: options, options: [])
            return try JSONDecoder().decode(TtsEngineOptions.self, from: data)
        } catch {
            return TtsEngineOptions()
        }
    }

    private func encodeToJsonArray<T: Encodable>(_ values: [T]) -> [Any] {
        do {
            let data = try JSONEncoder().encode(values)
            let json = try JSONSerialization.jsonObject(with: data, options: []) as? [Any] ?? []
            return json
        } catch {
            return []
        }
    }

    func onAudioLoadedSuccess(utterance: Utterance) {
        guard let playing = playingUtterance, playing.textId == utterance.textId else {
            return
        }
        DispatchQueue.main.async {
            if let url = utterance.audioUrl, !url.isEmpty {
                self.checkPlay(utterance)
            } else {
                self.playNext()
            }
        }
    }

    func onAudioLoadedFail(utterance: Utterance, errorMsg: String) {
        guard let playing = playingUtterance, playing.textId == utterance.textId else {
            return
        }
        DispatchQueue.main.async {
            self.playNext()
        }
    }
}
