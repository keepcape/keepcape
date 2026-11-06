import Foundation

class TtsFileHandler: ITtsFileHandler {
    private static let TAG = "TtsFileHandler"
    private static let MAX_CONCURRENT_CACHE = 3
    private static let FILE_EXTENSION = ".mp3"

    private var cacheDir: String = ""
    private var textsFilePath: String?
    private var utterances: [Utterance] = []
    private var loadedIndexFilePath: [String: String] = [:]
    private var isProcessing = false
    private var isStopCaching = false
    private weak var audioLoadListener: IAudioLoadListener?
    private var currentStartIndex: Int64 = 0
    private var audioProvider: ITtsAudioProvider?
    /// 保存最后一次 reset() 的 options，用于 dispose 后懒加载重建 audioProvider
    private var lastOptions: TtsEngineOptions?
    private let queue = DispatchQueue(label: "com.keepcape.ttsfilehandler", qos: .userInitiated, attributes: .concurrent)

    init(audioLoadListener: IAudioLoadListener) {
        self.audioLoadListener = audioLoadListener
    }

    func reset(engineName: String, cacheDir: String, options: TtsEngineOptions) {
        self.cacheDir = cacheDir
        if !cacheDir.isEmpty && !cacheDir.hasSuffix("/") {
            self.cacheDir = cacheDir + "/"
        }

        self.lastOptions = options
        if self.audioProvider == nil {
            self.audioProvider = EdgeTtsAudioProvider(options: options)
        }
    }

    func resetProviderOptions(engineName: String, options: TtsEngineOptions) {
        self.lastOptions = options
        if let provider = self.audioProvider as? EdgeTtsAudioProvider {
            provider.resetProviderOptions(options: options)
        }
    }

    /// dispose 后 ttsProviderInitialize 不会被重调，用此方法按需重建 audioProvider，避免 nil 导致的静默失败
    private func ensureAudioProvider() -> ITtsAudioProvider? {
        if audioProvider == nil, let options = lastOptions {
            print("\(TtsFileHandler.TAG): audioProvider was nil, rebuilding from lastOptions")
            audioProvider = EdgeTtsAudioProvider(options: options)
        }
        return audioProvider
    }
    
    func getUtterancesSize() -> Int?{
        return self.utterances.count
    }

    func getUtterance(textsFilePath: String, textId: String) -> Utterance? {
        guard !textsFilePath.isEmpty else {
            return nil
        }

        ensureTextsFilePath(textsFilePath)

        return queue.sync {
            if utterances.isEmpty {
                return nil
            }

            var item: Utterance?
            for (index, utterance) in utterances.enumerated() {
                if utterance.textId == textId {
                    item = utterance
                    item?.index = Int64(index)
                    break
                }
            }

            if item == nil {
                item = utterances.first
                item?.index = 0
            }

            if let item = item {
                scheduleCachingFromIndex(item.index ?? 0)
            }
            return item
        }
    }

    func getUtteranceByIndex(index: Int64) -> Utterance? {
        return queue.sync {
            if utterances.isEmpty {
                return nil
            }

            if index < 0 || index >= utterances.count {
                return nil
            }

            let thisIndex = index

            if thisIndex >= 0 && thisIndex < utterances.count {
                var item = utterances[Int(thisIndex)]
                item.index = thisIndex
                let indexKey = "\(thisIndex)"
                if item.audioUrl == nil{
                    let audioUrl = self.getAudioFilePath(textId: item.textId ?? "")
                    let fileManager = FileManager.default
                    if fileManager.fileExists(atPath: audioUrl ?? ""){
                        item.audioUrl = audioUrl
                    }
                    
//                    let audioUrl = readLoadedFilePath(forKey: indexKey)
//                    if audioUrl != nil{
//                        item.audioUrl = audioUrl
//                    }
                }
                scheduleCachingFromIndex(thisIndex)
                return item
            }

            return nil
        }
    }
    
    private func readLoadedFilePath(forKey key: String) -> String? {
        return queue.sync {
            self.loadedIndexFilePath[key]
        }
    }

    private func writeLoadedFilePath(_ value: String, forKey key: String) {
        queue.async(flags: .barrier) {
            self.loadedIndexFilePath[key] = value
        }
    }

    private func shouldGenerateAudio(indexKey: String, audioUrl: String) -> Bool {
        return queue.sync {
            let fileManager = FileManager.default
            return self.loadedIndexFilePath[indexKey] == nil || !fileManager.fileExists(atPath: audioUrl)
        }
    }

    func getVoices() -> [TtsVoice] {
        guard let provider = ensureAudioProvider() else {
            print("\(TtsFileHandler.TAG): getVoices skipped: audioProvider is nil and no lastOptions to rebuild")
            return []
        }

        var result: [TtsVoice] = []
        let semaphore = DispatchSemaphore(value: 0)

        Task {
            do {
                result = try await provider.getVoices()
            } catch {
                print("\(TtsFileHandler.TAG): getVoices failed: \(error.localizedDescription)")
                result = []
            }
            semaphore.signal()
        }

        let timeoutResult = semaphore.wait(timeout: .now() + 60)
        if timeoutResult == .timedOut {
            print("\(TtsFileHandler.TAG): getVoices timed out after 60 seconds")
            return []
        }
        return result
    }

    func synthesizeClip(text: String, voiceName: String, lang: String) async -> Data? {
        guard let provider = ensureAudioProvider() as? EdgeTtsAudioProvider else {
            print("\(TtsFileHandler.TAG): synthesizeClip audioProvider is not ready")
            return nil
        }
        do {
            let result = try await provider.synthesize(text: text, voiceName: voiceName, lang: lang)
            guard result.success, let audio = result.audio, !audio.isEmpty else {
                print("\(TtsFileHandler.TAG): synthesizeClip failed: \(result.description ?? "empty audio")")
                return nil
            }
            return audio
        } catch {
            print("\(TtsFileHandler.TAG): synthesizeClip failed: \(error.localizedDescription)")
            return nil
        }
    }

    func removeFile(filePath: String) {
        guard !filePath.isEmpty else { return }

        queue.async {
            let fileManager = FileManager.default
            if fileManager.fileExists(atPath: filePath) {
                try? fileManager.removeItem(atPath: filePath)
            }
        }
    }

    func resetTextAudios() {
        isStopCaching = true
        queue.async(flags: .barrier) {
            let fileManager = FileManager.default
            for (_, filePath) in self.loadedIndexFilePath {
                if fileManager.fileExists(atPath: filePath) {
                    try? fileManager.removeItem(atPath: filePath)
                }
            }
            self.loadedIndexFilePath.removeAll()
        }
    }

    func dispose() {
        isStopCaching = true
        isProcessing = false

        audioProvider?.dispose()
        audioProvider = nil

        clearCacheAudio()

        queue.sync(flags: .barrier) {
            utterances.removeAll()
            loadedIndexFilePath.removeAll()
        }
    }

    private func ensureTextsFilePath(_ textsFilePath: String) {
        guard !textsFilePath.isEmpty else { return }

        if self.textsFilePath != textsFilePath || utterances.isEmpty {
            if let oldPath = self.textsFilePath, oldPath != textsFilePath {
                let fileManager = FileManager.default
                if fileManager.fileExists(atPath: oldPath) {
                    try? fileManager.removeItem(atPath: oldPath)
                }
            }

            self.textsFilePath = textsFilePath
            clearCacheAudio()
            loadUtterancesFromFile(textsFilePath)
        }
    }

    private func clearCacheAudio() {
        queue.sync(flags: .barrier) {
            self.utterances.removeAll()
        }
        resetTextAudios()
    }

    private func loadUtterancesFromFile(_ jsonFilePath: String) {
        let fileManager = FileManager.default
        guard fileManager.fileExists(atPath: jsonFilePath) else {
            print("\(TtsFileHandler.TAG): JSON file does not exist: \(jsonFilePath)")
            return
        }

        guard let data = try? Data(contentsOf: URL(fileURLWithPath: jsonFilePath)),
              let loadedUtterances = try? JSONDecoder().decode([Utterance].self, from: data),
              !loadedUtterances.isEmpty else {
            print("\(TtsFileHandler.TAG): Failed to load utterances from file")
            return
        }

        queue.async(flags: .barrier) {
            var mutableUtterances = loadedUtterances
            if let lastIndex = mutableUtterances.indices.last {
                mutableUtterances[lastIndex].isLast = true
            }
            self.utterances = mutableUtterances
            print("\(TtsFileHandler.TAG): Loaded \(loadedUtterances.count) utterances from file")
        }
    }

    func startCachingAudio(index: Int64) {
        scheduleCachingFromIndex(index)
    }

    private func scheduleCachingFromIndex(_ index: Int64) {
        queue.async(flags: .barrier) {
            guard !self.utterances.isEmpty else { return }

            guard index >= 0 && index < self.utterances.count else {
                print("\(TtsFileHandler.TAG): Invalid index \(index)")
                return
            }

            self.currentStartIndex = index
            self.isStopCaching = false

            if self.isProcessing {
                return
            }

            if self.loadedIndexFilePath.count >= self.utterances.count {
                return
            }

            self.isProcessing = true

            Task {
                defer { self.isProcessing = false }

                var startIndex = self.currentStartIndex
                var cacheIndex = Int(startIndex)
                var maxCacheIndex = min(cacheIndex + TtsFileHandler.MAX_CONCURRENT_CACHE, self.utterances.count)

                while cacheIndex < maxCacheIndex && !self.isStopCaching {
                    if self.currentStartIndex != startIndex {
                        startIndex = self.currentStartIndex
                        cacheIndex = Int(startIndex)
                        maxCacheIndex = min(cacheIndex + TtsFileHandler.MAX_CONCURRENT_CACHE, self.utterances.count)
                        continue
                    }

                    guard cacheIndex < self.utterances.count else { break }

                    let utterance = self.utterances[cacheIndex]
                    var mutableUtterance = utterance
                    mutableUtterance.index = Int64(cacheIndex)
                    guard let textId = utterance.textId else {
                        cacheIndex += 1
                        continue
                    }

                    let audioUrl = self.getAudioFilePath(textId: textId)
                    guard let audioUrl = audioUrl else {
                        cacheIndex += 1
                        continue
                    }

                    let indexKey = "\(cacheIndex)"
                    let needsGeneration = self.shouldGenerateAudio(indexKey: indexKey, audioUrl: audioUrl)

                    if needsGeneration, let text = mutableUtterance.text, !text.isEmpty {
                        mutableUtterance.audioUrl = nil
                        await self.generateAndSaveAudio(utterance: mutableUtterance, audioUrl: audioUrl)
                    } else if FileManager.default.fileExists(atPath: audioUrl) {
                        mutableUtterance.audioUrl = audioUrl
                        self.writeLoadedFilePath(audioUrl, forKey: indexKey)
                    }

                    cacheIndex += 1
                }
            }
        }
    }

    private func generateAndSaveAudio(utterance: Utterance, audioUrl: String) async {
        var mutableUtterance = utterance
        mutableUtterance.audioUrl = nil
        guard let provider = ensureAudioProvider(),
              let text = utterance.text,
              !text.isEmpty else {
            return
        }

        let fileManager = FileManager.default
        if fileManager.fileExists(atPath: audioUrl) {
            mutableUtterance.audioUrl = audioUrl
            self.writeLoadedFilePath(audioUrl, forKey: "\(utterance.index ?? 0)")
            return
        }

        do {
            let result = try await provider.getAudio(text: text)
            if result.success, let audioData = result.audio, !audioData.isEmpty {
                if self.saveAudioFile(filePath: audioUrl, audioData: audioData) {
                    var mutableUtterance = utterance
                    mutableUtterance.audioUrl = audioUrl
                    mutableUtterance.chunks = result.chunks
                    let idx = Int(utterance.index ?? 0)
                    let indexKey = "\(utterance.index ?? 0)"
                    let chunksCopy = result.chunks
                    queue.async(flags: .barrier) {
                        if idx >= 0 && idx < self.utterances.count {
                            self.utterances[idx].audioUrl = audioUrl
                            self.utterances[idx].chunks = chunksCopy
                        }
                        self.loadedIndexFilePath[indexKey] = audioUrl
                        let u = mutableUtterance
                        DispatchQueue.main.async {
                            self.audioLoadListener?.onAudioLoadedSuccess(utterance: u)
                        }
                    }
                } else {
                    await MainActor.run {
                        self.audioLoadListener?.onAudioLoadedFail(utterance: utterance, errorMsg: "Failed to save audio file")
                    }
                }
            } else {
                await MainActor.run {
                    self.audioLoadListener?.onAudioLoadedFail(utterance: utterance, errorMsg: result.description ?? "Failed to generate audio")
                }
            }
        } catch {
            await MainActor.run {
                self.audioLoadListener?.onAudioLoadedFail(utterance: utterance, errorMsg: error.localizedDescription)
            }
        }
    }

    private func saveAudioFile(filePath: String, audioData: Data) -> Bool {
        let fileManager = FileManager.default
        let directory = (filePath as NSString).deletingLastPathComponent

        if !fileManager.fileExists(atPath: directory) {
            try? fileManager.createDirectory(atPath: directory, withIntermediateDirectories: true, attributes: nil)
        }

        do {
            try audioData.write(to: URL(fileURLWithPath: filePath))
            return fileManager.fileExists(atPath: filePath)
        } catch {
            print("\(TtsFileHandler.TAG): Error saving audio file: \(error)")
            return false
        }
    }

    private func getAudioFilePath(textId: String) -> String? {
        guard !textId.isEmpty, !cacheDir.isEmpty else {
            return nil
        }

        let safeTextId = textId.lowercased().replacingOccurrences(of: "[^a-z0-9_-]", with: "_", options: .regularExpression)
        return cacheDir + safeTextId + TtsFileHandler.FILE_EXTENSION
    }
}
