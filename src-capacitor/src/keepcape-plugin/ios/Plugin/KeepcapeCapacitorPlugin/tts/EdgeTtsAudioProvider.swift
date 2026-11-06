import Foundation
import Starscream

protocol ITtsAudioProvider {
    func getAudio(text: String) async throws -> TtsAudioResult
    func getVoices() async throws -> [TtsVoice]
    func resetProviderOptions(options: TtsEngineOptions)
    func dispose()
}

private struct AudioWithChunks {
    let audio: Data
    let chunks: [TtsChunk]
}

class EdgeTtsAudioProvider: ITtsAudioProvider {
    private static let TAG = "EdgeTtsAudioProvider"

    private static let CHROMIUM_FULL_VERSION = "155.0.4283.45"
    private static let CHROMIUM_MAJOR_VERSION = String(CHROMIUM_FULL_VERSION.split(separator: ".").first ?? "0")
    private static let TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4"
    private static let VOICES_URL = "https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/voices/list?trustedclienttoken=\(TRUSTED_CLIENT_TOKEN)"

    private struct SynthEndpoint {
        let host: String
        let url: String
        let subscriptionKey: Bool
    }

    /// 合成端点，按尝试顺序排列。
    /// 旧主机配 v2 令牌可以握手。新主机常返回 200 而不升级 WebSocket，只作回退。
    /// 声音列表仍走旧域名。
    private static let synthEndpoints: [SynthEndpoint] = [
        SynthEndpoint(
            host: "speech.platform.bing.com",
            url: "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1",
            subscriptionKey: false
        ),
        SynthEndpoint(
            host: "api.msedgeservices.com",
            url: "wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1",
            subscriptionKey: true
        ),
    ]

    private static let USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/\(CHROMIUM_MAJOR_VERSION).0.0.0 Safari/537.36 Edg/\(CHROMIUM_MAJOR_VERSION).0.0.0"

    /// iOS AVPlayer 不支持 webm/opus，必须使用 mp3（Android ExoPlayer 支持 webm 所以 Android 端保留 webm）
    private static let OUTPUT_FORMAT = "audio-24khz-48kbitrate-mono-mp3"
    /// 与 Android TtsFileHandler 侧等待一致，避免长句过早超时
    private static let AUDIO_GENERATION_TIMEOUT_SECONDS: TimeInterval = 180
    private static let MAX_RETRIES = 2
    private static let BASE_RETRY_DELAY_SEC: UInt64 = 1
    private static let MAX_RETRY_DELAY_SEC: UInt64 = 4

    private static let DEFAULT_VOICE = "en-US-AvaMultilingualNeural"
    private static let DEFAULT_LANG = "en-US"

    private var currentOptions: TtsEngineOptions
    private var webSocket: Starscream.WebSocket?
    /// 已连接且 speech.config 已发送成功
    private var isSocketOperational = false
    private var disposed = false

    private var audioCallbacks: [String: CheckedContinuation<AudioWithChunks, Error>] = [:]
    private var streams: [String: Data] = [:]
    private var chunksByRequest: [String: [TtsChunk]] = [:]
    private var cachedVoices: [TtsVoice]?

    private let webSocketQueue = DispatchQueue(label: "com.keepcape.websocket")
    private var connectWaiters: [CheckedContinuation<Bool, Error>] = []
    private var connectSecMsGec: String?
    private var connectEndpointIndex = 0
    /// 本次握手已经打开。打开之后断开不再换主机。
    private var handshakeOpened = false
    /// 同一次握手的 error 与 disconnected 只处理一次。
    private var preOpenSettled = false

    init(options: TtsEngineOptions) {
        self.currentOptions = options
    }

    func resetProviderOptions(options: TtsEngineOptions) {
        currentOptions = options
    }

    func getAudio(text: String) async throws -> TtsAudioResult {
        let voiceSettings = currentOptions.voiceSettings ?? VoiceSettings()
        return try await synthesize(text: text, voiceName: voiceSettings.voiceName, lang: voiceSettings.lang)
    }

    /// 用传入音色合成，不修改 currentOptions。
    func synthesize(text: String, voiceName: String, lang: String) async throws -> TtsAudioResult {
        guard !text.isEmpty else {
            return TtsAudioResult(success: false, description: "Text is null or empty")
        }

        let escapedText = text
            .replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")

        var voiceSettings = VoiceSettings()
        voiceSettings.voiceName = voiceName
        voiceSettings.lang = lang
        let resolved: (String, String)
        do {
            resolved = try await resolveVoiceNameAndLang(voiceSettings: voiceSettings)
        } catch {
            return TtsAudioResult(success: false, description: error.localizedDescription)
        }

        let ssml = getSSMLTemplate(input: escapedText, voice: resolved.0, lang: resolved.1)

        for attempt in 0..<Self.MAX_RETRIES {
            let isDisposed: Bool = await withCheckedContinuation { cont in
                webSocketQueue.async { cont.resume(returning: self.disposed) }
            }
            if isDisposed {
                return TtsAudioResult(success: false, description: "Provider disposed")
            }

            do {
                let connected = try await ensureConnected()
                if !connected {
                    if attempt < Self.MAX_RETRIES - 1 {
                        await invalidateConnectionForRetry()
                        await sleepBeforeRetry(attempt: attempt)
                        continue
                    }
                    return TtsAudioResult(success: false, description: "Failed to connect to WebSocket (timeout or handshake failed)")
                }

                let requestId = getRequestId()
                let audioPayload = try await waitForAudioRoundtrip(ssml: ssml, requestId: requestId)

                if audioPayload.audio.isEmpty {
                    return TtsAudioResult(success: false, description: "Received empty audio data")
                }
                let chunkList: [TtsChunk]? = audioPayload.chunks.isEmpty ? [] : audioPayload.chunks
                return TtsAudioResult(success: true, audio: audioPayload.audio, description: nil, chunks: chunkList)
            } catch {
                if attempt < Self.MAX_RETRIES - 1 {
                    let recoverable = isRecoverableConnectionError(error)
                    let stillDisposed: Bool = await withCheckedContinuation { cont in
                        webSocketQueue.async { cont.resume(returning: self.disposed) }
                    }
                    if recoverable && !stillDisposed {
                        await invalidateConnectionForRetry()
                        await sleepBeforeRetry(attempt: attempt)
                        continue
                    }
                }
                return TtsAudioResult(success: false, description: error.localizedDescription)
            }
        }

        return TtsAudioResult(success: false, description: "Unknown error")
    }

    private func waitForAudioRoundtrip(ssml: String, requestId: String) async throws -> AudioWithChunks {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<AudioWithChunks, Error>) in
            let capturedId = requestId
            webSocketQueue.async {
                self.audioCallbacks[capturedId] = continuation
                self.streams[capturedId] = Data()
                self.chunksByRequest[capturedId] = []
                if !self.sendRawSSMLRequest(ssml: ssml, requestId: capturedId) {
                    self.cleanupRequest(capturedId)
                    continuation.resume(throwing: NSError(domain: "EdgeTtsAudioProvider", code: -1, userInfo: [NSLocalizedDescriptionKey: "WebSocket not ready or send failed"]))
                    return
                }
                Task {
                    try? await Task.sleep(nanoseconds: UInt64(Self.AUDIO_GENERATION_TIMEOUT_SECONDS * 1_000_000_000))
                    self.webSocketQueue.async {
                        if let cont = self.audioCallbacks.removeValue(forKey: capturedId) {
                            self.streams.removeValue(forKey: capturedId)
                            self.chunksByRequest.removeValue(forKey: capturedId)
                            cont.resume(throwing: NSError(domain: "EdgeTtsAudioProvider", code: -1, userInfo: [NSLocalizedDescriptionKey: "Timeout waiting for audio data"]))
                        }
                    }
                }
            }
        }
    }

    private func sleepBeforeRetry(attempt: Int) async {
        let shift = min(attempt, 3)
        let delay = min(Self.BASE_RETRY_DELAY_SEC << shift, Self.MAX_RETRY_DELAY_SEC)
        try? await Task.sleep(nanoseconds: delay * 1_000_000_000)
    }

    private func isRecoverableConnectionError(_ error: Error) -> Bool {
        let ns = error as NSError
        if ns.domain == NSURLErrorDomain { return true }
        if ns.domain == NSPOSIXErrorDomain { return true }
        let msg = error.localizedDescription.lowercased()
        return msg.contains("websocket")
            || msg.contains("connection")
            || msg.contains("timeout")
            || msg.contains("network")
            || msg.contains("audio data")
    }

    private func ensureConnected() async throws -> Bool {
        try await withCheckedThrowingContinuation { (cont: CheckedContinuation<Bool, Error>) in
            webSocketQueue.async {
                if self.disposed {
                    cont.resume(throwing: NSError(domain: "EdgeTtsAudioProvider", code: -1, userInfo: [NSLocalizedDescriptionKey: "Provider disposed"]))
                    return
                }
                if self.isSocketOperational, self.webSocket != nil {
                    cont.resume(returning: true)
                    return
                }
                self.connectWaiters.append(cont)
                if self.connectWaiters.count == 1 {
                    self.startConnectFromQueue()
                }
            }
        }
    }

    private func startConnectFromQueue() {
        Task {
            let secMsGec: String
            do {
                secMsGec = try await generateSecMsGec()
            } catch {
                webSocketQueue.async {
                    self.flushConnectWaiters(error: error)
                }
                return
            }
            if secMsGec.isEmpty {
                webSocketQueue.async {
                    self.flushConnectWaiters(error: NSError(domain: "EdgeTtsAudioProvider", code: -1, userInfo: [NSLocalizedDescriptionKey: "SecMsGec empty"]))
                }
                return
            }

            webSocketQueue.async {
                if self.disposed {
                    self.flushConnectWaiters(error: NSError(domain: "EdgeTtsAudioProvider", code: -1, userInfo: [NSLocalizedDescriptionKey: "Provider disposed"]))
                    return
                }
                self.connectSecMsGec = secMsGec
                self.openSynthSocket(secMsGec: secMsGec, endpointIndex: 0)
            }
        }
    }

    /// 须在 `webSocketQueue` 上调用。
    private func openSynthSocket(secMsGec: String, endpointIndex: Int) {
        if disposed {
            flushConnectWaiters(error: NSError(domain: "EdgeTtsAudioProvider", code: -1, userInfo: [NSLocalizedDescriptionKey: "Provider disposed"]))
            return
        }
        guard endpointIndex >= 0, endpointIndex < Self.synthEndpoints.count else {
            flushConnectWaiters(error: nil, success: false)
            return
        }
        let endpoint = Self.synthEndpoints[endpointIndex]
        connectEndpointIndex = endpointIndex
        handshakeOpened = false
        preOpenSettled = false
        let finalUrl = buildSynthUrl(endpoint: endpoint, secMsGec: secMsGec)
        guard let url = URL(string: finalUrl) else {
            if endpointIndex + 1 < Self.synthEndpoints.count {
                print("\(Self.TAG): Invalid WebSocket URL for \(endpoint.host), falling back")
                openSynthSocket(secMsGec: secMsGec, endpointIndex: endpointIndex + 1)
                return
            }
            flushConnectWaiters(error: NSError(domain: "EdgeTtsAudioProvider", code: -1, userInfo: [NSLocalizedDescriptionKey: "Invalid WebSocket URL"]))
            return
        }
        var request = URLRequest(url: url)
        let userAgent = currentOptions.edgeTtsUserAgent.flatMap { $0.isEmpty ? nil : $0 } ?? Self.USER_AGENT
        request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        let ws = WebSocket(request: request)
        webSocket = ws
        isSocketOperational = false
        ws.delegate = self
        print("\(Self.TAG): Connecting Edge TTS via \(endpoint.host)")
        ws.connect()
    }

    private func buildSynthUrl(endpoint: SynthEndpoint, secMsGec: String) -> String {
        let connectionId = UUID().uuidString.replacingOccurrences(of: "-", with: "")
        var url = "\(endpoint.url)?TrustedClientToken=\(Self.TRUSTED_CLIENT_TOKEN)&Sec-MS-GEC=\(secMsGec)&Sec-MS-GEC-Version=2-\(Self.CHROMIUM_FULL_VERSION)&ConnectionId=\(connectionId)"
        if endpoint.subscriptionKey {
            url += "&Ocp-Apim-Subscription-Key=\(Self.TRUSTED_CLIENT_TOKEN)"
        }
        return url
    }

    private func isCurrentSocket(_ client: WebSocketClient) -> Bool {
        guard let current = webSocket else { return false }
        return ObjectIdentifier(current) == ObjectIdentifier(client)
    }

    private func flushConnectWaiters(error: Error? = nil, success: Bool = false) {
        let waiters = connectWaiters
        connectWaiters.removeAll()
        for w in waiters {
            if let err = error {
                w.resume(throwing: err)
            } else {
                w.resume(returning: success)
            }
        }
    }

    private func invalidateConnectionForRetry() async {
        await withCheckedContinuation { (cont: CheckedContinuation<Void, Never>) in
            webSocketQueue.async {
                self.isSocketOperational = false
                self.preOpenSettled = true
                self.rejectPendingAudio(error: NSError(domain: "EdgeTtsAudioProvider", code: -1, userInfo: [NSLocalizedDescriptionKey: "WebSocket connection reset for retry"]))
                let ws = self.webSocket
                self.webSocket = nil
                ws?.disconnect()
                cont.resume()
            }
        }
    }

    private func rejectPendingAudio(error: Error) {
        let pending = audioCallbacks
        audioCallbacks.removeAll()
        for (key, _) in pending {
            streams.removeValue(forKey: key)
            chunksByRequest.removeValue(forKey: key)
        }
        for (_, cont) in pending {
            cont.resume(throwing: error)
        }
    }

    func getVoices() async throws -> [TtsVoice] {
        if let cached = cachedVoices, !cached.isEmpty {
            return cached
        }

        let secMsGec = try await generateSecMsGec()
        let finalUrl = "\(Self.VOICES_URL)&Sec-MS-GEC=\(secMsGec)&Sec-MS-GEC-Version=2-\(Self.CHROMIUM_FULL_VERSION)"

        guard let url = URL(string: finalUrl) else {
            throw NSError(domain: "EdgeTtsAudioProvider", code: -1, userInfo: [NSLocalizedDescriptionKey: "Invalid URL"])
        }

        var request = URLRequest(url: url)
        let ua = currentOptions.edgeTtsUserAgent.flatMap { $0.isEmpty ? nil : $0 } ?? Self.USER_AGENT
        request.setValue(ua, forHTTPHeaderField: "User-Agent")

        let (data, response) = try await URLSession.shared.data(for: request)

        guard let httpResponse = response as? HTTPURLResponse,
              httpResponse.statusCode == 200 else {
            throw NSError(domain: "EdgeTtsAudioProvider", code: -1, userInfo: [NSLocalizedDescriptionKey: "Failed to get voices"])
        }
        let jsonObject = try JSONSerialization.jsonObject(with: data)
        guard let jsonArray = jsonObject as? [[String: Any]] else {
            return []
        }

        var voices: [TtsVoice] = []
        for voiceDict in jsonArray {
            var voice = TtsVoice()
            let shortName = voiceDict["ShortName"] as? String ?? ""
            let friendlyName = voiceDict["FriendlyName"] as? String ?? ""
            voice.name = shortName
            voice.lang = voiceDict["Locale"] as? String
            voice.voiceURI = ""
            voice.isDefault = false
            let shortNameParts = shortName.split(separator: "-")
            voice.displayName = shortNameParts.isEmpty ? shortName : String(shortNameParts.last!).trimmingCharacters(in: .whitespaces).replacingOccurrences(of: "Neural", with: "")

            var localeName = ""
            if !friendlyName.isEmpty {
                let friendlyParts = friendlyName.split(separator: "-")
                if friendlyParts.count > 1 {
                    localeName = String(friendlyParts.last ?? "").trimmingCharacters(in: .whitespaces)
                }
            }
            voice.localeName = localeName.isEmpty ? nil : localeName
            voice.gender = voiceDict["Gender"] as? String
            voices.append(voice)
        }
        cachedVoices = voices
        return voices
    }

    func dispose() {
        webSocketQueue.async {
            self.disposed = true
            self.preOpenSettled = true
            self.rejectPendingAudio(error: NSError(domain: "EdgeTtsAudioProvider", code: -1, userInfo: [NSLocalizedDescriptionKey: "Provider disposed"]))
            let ws = self.webSocket
            self.webSocket = nil
            self.isSocketOperational = false
            ws?.disconnect()
            self.flushConnectWaiters(error: NSError(domain: "EdgeTtsAudioProvider", code: -1, userInfo: [NSLocalizedDescriptionKey: "Provider disposed"]))
            self.cachedVoices = nil
        }
    }

    // MARK: - Voice / SSML

    private func resolveVoiceNameAndLang(voiceSettings: VoiceSettings) async throws -> (String, String) {
        let rawVoice = voiceSettings.voiceName.trimmingCharacters(in: .whitespacesAndNewlines)
        var lang = voiceSettings.lang.trimmingCharacters(in: .whitespacesAndNewlines)
        if lang.isEmpty {
            lang = Self.DEFAULT_LANG
        }

        if !rawVoice.isEmpty {
            return (rawVoice, lang)
        }

        let voices = try await getVoices()
        let deviceLang = Locale.current.identifier.replacingOccurrences(of: "_", with: "-")
        var matched: TtsVoice?
        for v in voices {
            if let l = v.lang, l.caseInsensitiveCompare(deviceLang) == .orderedSame {
                matched = v
                break
            }
        }
        let voiceName = matched?.name ?? Self.DEFAULT_VOICE
        let outLang = matched?.lang ?? lang
        return (voiceName, outLang.isEmpty ? Self.DEFAULT_LANG : outLang)
    }

    private func sendRawSSMLRequest(ssml: String, requestId: String) -> Bool {
        guard isSocketOperational, let ws = webSocket, !disposed else {
            return false
        }
        let request = "X-RequestId:\(requestId)\r\n" +
            "Content-Type:application/ssml+xml\r\n" +
            "Path:ssml\r\n\r\n" +
            ssml.trimmingCharacters(in: .whitespacesAndNewlines)
        ws.write(string: request)
        return true
    }

    private func getSSMLTemplate(input: String, voice: String, lang: String) -> String {
        let pitch = "+0Hz"
        let rate = 1.0
        let volume = 100.0

        return "<speak version=\"1.0\" xmlns=\"http://www.w3.org/2001/10/synthesis\" xmlns:mstts=\"https://www.w3.org/2001/mstts\" xml:lang=\"\(lang)\">\n" +
            "    <voice name=\"\(voice)\">\n" +
            "        <prosody pitch=\"\(pitch)\" rate=\"\(rate)\" volume=\"\(volume)\">\n" +
            "            \(input)\n" +
            "        </prosody>\n" +
            "    </voice>\n" +
            "</speak>"
    }

    private func getRequestId() -> String {
        UUID().uuidString.replacingOccurrences(of: "-", with: "")
    }

    private func generateSecMsGec() async throws -> String {
        SecMsGec.generateNow()
    }

    private func browserDateToString() -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(identifier: "GMT")
        formatter.dateFormat = "EEE, dd MMM yyyy HH:mm:ss"
        return formatter.string(from: Date()) + " GMT+0000 (Coordinated Universal Time)"
    }

    private func buildSpeechConfigPayload() -> String {
        "X-Timestamp:" + browserDateToString() + "\r\n" +
            "Content-Type:application/json; charset=utf-8\r\n" +
            "Path:speech.config\r\n\r\n" +
            "{\n" +
            "    \"context\": {\n" +
            "        \"synthesis\": {\n" +
            "            \"audio\": {\n" +
            "                \"metadataoptions\": {\n" +
            "                    \"sentenceBoundaryEnabled\": \"true\",\n" +
            "                    \"wordBoundaryEnabled\": \"true\"\n" +
            "                },\n" +
            "                \"outputFormat\": \"" + Self.OUTPUT_FORMAT + "\"\n" +
            "            }\n" +
            "        }\n" +
            "    }\n" +
            "}\n"
    }

    private func extractRequestId(from message: String) -> String? {
        guard let range = message.range(of: "X-RequestId:") else {
            return nil
        }
        let startIndex = range.upperBound
        if let endRange = message.range(of: "\r\n", range: startIndex..<message.endIndex) {
            return String(message[startIndex..<endRange.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        return String(message[startIndex...]).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func cleanupRequest(_ requestId: String) {
        audioCallbacks.removeValue(forKey: requestId)
        streams.removeValue(forKey: requestId)
        chunksByRequest.removeValue(forKey: requestId)
    }

    /// 须在 `webSocketQueue` 上调用（与二进制帧处理同一线程顺序）
    private func handleTextMessage(_ message: String) {
        if message.contains("Path:audio.metadata"), let requestId = extractRequestId(from: message) {
            let newChunks = parseMetadataAllBoundaries(message)
            if !newChunks.isEmpty {
                var list = chunksByRequest[requestId] ?? []
                list.append(contentsOf: newChunks)
                chunksByRequest[requestId] = list
            }
            return
        }

        if message.contains("Path:turn.end"), let requestId = extractRequestId(from: message) {
            let callback = audioCallbacks.removeValue(forKey: requestId)
            let audioData = streams.removeValue(forKey: requestId) ?? Data()
            let audioChunks = chunksByRequest.removeValue(forKey: requestId) ?? []
            guard let cb = callback else { return }
            if !audioData.isEmpty {
                cb.resume(returning: AudioWithChunks(audio: audioData, chunks: audioChunks))
            } else {
                cb.resume(throwing: NSError(domain: "EdgeTtsAudioProvider", code: -1, userInfo: [NSLocalizedDescriptionKey: "No audio data"]))
            }
        }
    }

    private func parseMetadataAllBoundaries(_ message: String) -> [TtsChunk] {
        guard let jsonStart = message.range(of: "\r\n\r\n") else {
            return []
        }
        let jsonStr = String(message[jsonStart.upperBound...]).trimmingCharacters(in: .whitespacesAndNewlines)
        guard let data = jsonStr.data(using: .utf8),
              let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let metadataArray = root["Metadata"] as? [[String: Any]] else {
            return []
        }

        var chunks: [TtsChunk] = []
        for metaObj in metadataArray {
            guard let metaType = metaObj["Type"] as? String else { continue }
            if metaType == "SessionEnd" {
                continue
            }
            if metaType == "WordBoundary" || metaType == "SentenceBoundary" {
                guard let dataObj = metaObj["Data"] as? [String: Any] else { continue }
                let offset = (dataObj["Offset"] as? NSNumber)?.int64Value ?? 0
                let duration = (dataObj["Duration"] as? NSNumber)?.int64Value ?? 0
                var text = ""
                if let textObj = dataObj["text"] as? [String: Any],
                   let t = textObj["Text"] as? String {
                    text = browserUnescape(t)
                }
                chunks.append(TtsChunk(type: metaType, offset: offset, duration: duration, text: text))
            }
        }
        return chunks
    }

    private func browserUnescape(_ text: String) -> String {
        text
            .replacingOccurrences(of: "&quot;", with: "\"")
            .replacingOccurrences(of: "&apos;", with: "'")
            .replacingOccurrences(of: "&lt;", with: "<")
            .replacingOccurrences(of: "&gt;", with: ">")
            .replacingOccurrences(of: "&amp;", with: "&")
    }

    /// 须在 `webSocketQueue` 上调用
    private func handleBinaryMessage(_ data: Data) {
        guard data.count >= 2 else { return }
        let headerLength = Int(data[0]) << 8 | Int(data[1])
        guard data.count > headerLength + 2 else { return }
        let headerData = data.subdata(in: 2..<(2 + headerLength))
        guard let headerString = String(data: headerData, encoding: .utf8),
              headerString.contains("Path:audio") else {
            return
        }
        if let requestId = extractRequestId(from: headerString) {
            let audioData = data.subdata(in: (2 + headerLength)..<data.count)
            if var stream = streams[requestId] {
                stream.append(audioData)
                streams[requestId] = stream
            } else {
                streams[requestId] = audioData
            }
        }
    }

    private func handleWebSocketEvent(_ event: WebSocketEvent, client: WebSocketClient) {
        switch event {
        case .connected(_):
            guard isCurrentSocket(client) else { return }
            handshakeOpened = true
            preOpenSettled = true
            let host = Self.synthEndpoints[connectEndpointIndex].host
            print("\(Self.TAG): WebSocket connected via \(host)")
            let configMessage = buildSpeechConfigPayload()
            client.write(string: configMessage)
            isSocketOperational = true
            flushConnectWaiters(error: nil, success: true)

        case .disconnected(let reason, let code):
            print("\(Self.TAG): WebSocket disconnected: \(reason) (\(code))")
            handleSocketEnded(client: client, error: nil)

        case .text(let string):
            handleTextMessage(string)

        case .binary(let data):
            handleBinaryMessage(data)

        case .error(let error):
            print("\(Self.TAG): WebSocket error: \(error?.localizedDescription ?? "Unknown error")")
            handleSocketEnded(client: client, error: error)

        default:
            break
        }
    }

    /// 须在 `webSocketQueue` 上调用。握手被拒才试下一个主机；已经打开的连接不再换主机。
    private func handleSocketEnded(client: WebSocketClient, error: Error?) {
        guard isCurrentSocket(client) else { return }
        if !handshakeOpened {
            if preOpenSettled { return }
            preOpenSettled = true
            isSocketOperational = false
            let failed = webSocket
            webSocket = nil
            failed?.disconnect()
            if disposed {
                flushConnectWaiters(error: NSError(domain: "EdgeTtsAudioProvider", code: -1, userInfo: [NSLocalizedDescriptionKey: "Provider disposed"]))
                return
            }
            let next = connectEndpointIndex + 1
            if next < Self.synthEndpoints.count, let secMsGec = connectSecMsGec {
                let host = Self.synthEndpoints[connectEndpointIndex].host
                print("\(Self.TAG): Handshake refused by \(host), falling back")
                openSynthSocket(secMsGec: secMsGec, endpointIndex: next)
                return
            }
            if let err = error {
                flushConnectWaiters(error: err)
            } else {
                flushConnectWaiters(error: nil, success: false)
            }
            return
        }

        isSocketOperational = false
        let closed = error ?? NSError(domain: "EdgeTtsAudioProvider", code: -1, userInfo: [NSLocalizedDescriptionKey: "WebSocket connection closed"])
        rejectPendingAudio(error: closed)
        let failed = webSocket
        webSocket = nil
        if let err = error {
            flushConnectWaiters(error: err)
        } else {
            flushConnectWaiters(error: nil, success: false)
        }
        failed?.disconnect()
    }
}

// MARK: - WebSocketDelegate
extension EdgeTtsAudioProvider: WebSocketDelegate {
    func didReceive(event: WebSocketEvent, client: WebSocketClient) {
        webSocketQueue.async {
            self.handleWebSocketEvent(event, client: client)
        }
    }
}
