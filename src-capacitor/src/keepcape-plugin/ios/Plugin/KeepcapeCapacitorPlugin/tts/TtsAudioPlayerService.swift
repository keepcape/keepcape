import Foundation
import AVFoundation
import MediaPlayer
import UIKit

class TtsAudioPlayerService: NSObject {
    static let shared = TtsAudioPlayerService()

    private static let TAG = "TtsAudioPlayerService"
    private static let positionUpdateIntervalSeconds: Double = 0.3

    private var player: AVPlayer?
    private var playerItem: AVPlayerItem?
    private var timeObserver: Any?

    /// 与 Android ExoPlayer.isPlaying() 对齐：当前是否正在主动播放
    private(set) var isPlaying: Bool = false
    /// 是否处于暂停态（区分暂停与停止，用于 handlePlayAction 恢复判断）
    private(set) var isPaused: Bool = false

    private var currentRate: Float = 1.0
    private var currentVolume: Float = 1.0
    private var currentTitle: String = "朗读"
    private var currentText: String = ""
    private var currentCoverUrl: String?
    private var coverImage: UIImage?

    /// 与 Android onIsPlayingChanged 去重对齐，避免重复触发相同状态回调
    private var lastNotifiedState: String = ""

    private weak var playbackCallbacks: TtsPlaybackCallbacks?
    private let audioSessionManager = TtsAudioSessionManager.shared

    private override init() {
        super.init()
        setupAudioSessionManager()
        setupNotifications()
    }

    private func setupAudioSessionManager() {
        audioSessionManager.delegate = self
        audioSessionManager.setupAudioSession()
        audioSessionManager.setupRemoteCommandCenter()
    }

    private func setupNotifications() {
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(playerItemDidPlayToEndTime),
            name: .AVPlayerItemDidPlayToEndTime,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(playerItemFailedToPlayToEndTime),
            name: .AVPlayerItemFailedToPlayToEndTime,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAudioSessionInterruption),
            name: AVAudioSession.interruptionNotification,
            object: AVAudioSession.sharedInstance()
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleRouteChange),
            name: AVAudioSession.routeChangeNotification,
            object: AVAudioSession.sharedInstance()
        )
    }

    func initialize(plugin: KeepcapeCapacitorPlugin) {
        _ = plugin
    }

    func attachCallbacks(_ callbacks: TtsPlaybackCallbacks?) {
        playbackCallbacks = callbacks
    }

    func detachCallbacks() {
        playbackCallbacks = nil
    }

    // MARK: - 元数据设置（与 Android TtsAudioPlayerService.updateMetadata / setCurrentText 对齐）

    func setSettings(rate: Float?, volume: Float?) {
        if let rate = rate {
            currentRate = rate
            if isPlaying && !isPaused {
                player?.rate = rate
            }
        }
        if let volume = volume {
            currentVolume = volume
            player?.volume = volume
        }
        updateNowPlayingInfo()
    }

    func setCurrentText(_ text: String?) {
        currentText = text ?? ""
        updateNowPlayingInfo()
    }

    func setMetadata(title: String?, coverUrl: String?) {
        if let title = title {
            currentTitle = title
        }
        if let coverUrl = coverUrl {
            let urlString = coverUrl.hasPrefix("/") ? "file://" + coverUrl : coverUrl
            currentCoverUrl = urlString
            loadCoverImage(from: urlString)
        }
        updateNowPlayingInfo()
    }

    // MARK: - 播放控制（与 Android TtsAudioPlayerService 接口对齐）

    /// 与 Android `TtsAudioPlayerService.playUrl(String url)` 完全对齐：
    /// 仅负责播放 URL，元数据由调用方提前通过 setMetadata / setCurrentText 注入。
    func playUrl(_ audioUrl: String) {
        guard !audioUrl.isEmpty else { return }

        let urlString = audioUrl.hasPrefix("/") ? "file://" + audioUrl : audioUrl
        guard let url = URL(string: urlString) else {
            print("\(TtsAudioPlayerService.TAG): Invalid audio URL: \(audioUrl)")
            return
        }

        stopCurrentPlayer()

        playerItem = AVPlayerItem(url: url)
        player = AVPlayer(playerItem: playerItem)

        setupPlayerObservers()

        player?.volume = currentVolume
        player?.play()
        player?.rate = currentRate

        isPlaying = true
        isPaused = false
        lastNotifiedState = ""
        // 与 Android ExoPlayer.onIsPlayingChanged(true) 触发 start 回调对齐
        onIsPlayingChanged(true)
        updateNowPlayingInfo()
    }

    /// 与 Android `TtsAudioPlayerService.play()` 对齐（暂停后恢复播放）
    func play() {
        guard player != nil else { return }
        player?.play()
        player?.rate = currentRate
        isPlaying = true
        isPaused = false
        onIsPlayingChanged(true)
        updateNowPlayingInfo()
    }

    func pause() {
        player?.pause()
        isPlaying = false
        isPaused = true
        // 与 Android ExoPlayer.onIsPlayingChanged(false) 触发 pause 回调对齐
        onIsPlayingChanged(false)
        updateNowPlayingInfo()
    }

    func resume() {
        play()
    }

    /// 与 Android `TtsAudioPlayerService.stopAndAwaitMainThread` 对齐：
    /// 停止播放并在正在播放时触发 pause 回调，不触发 stop 通知。
    /// TextToSpeech.stop() 会在此调用后显式发送 stop 通知，确保 pause→stop 的顺序与 Android 一致。
    func stop() {
        let wasPlaying = isPlaying
        stopCurrentPlayer()
        clearNowPlayingInfo()
        // 只有正在播放时才补发 pause，与 Android ExoPlayer.onIsPlayingChanged(false) 行为一致
        if wasPlaying {
            onIsPlayingChanged(false)
        }
    }

    /// 与 Android `TtsAudioPlayerService.stopPlaying()` 对齐：
    /// 静默停止（切曲/重新开始前打断），不触发任何回调
    func stopPlaybackOnly() {
        if Thread.isMainThread {
            stopCurrentPlayer()
        } else {
            DispatchQueue.main.sync { [weak self] in
                self?.stopCurrentPlayer()
            }
        }
        lastNotifiedState = ""
        clearNowPlayingInfo()
    }

    /// 与 Android `TtsAudioPlayerService.isPlaying()` 对齐
    func isServicePlaying() -> Bool {
        return isPlaying && !isPaused
    }

    /// 与 Android `TextToSpeech.ttsPlayerGetState` 使用的 isPlaying() 对齐
    func getState() -> [String: Bool] {
        let speaking = isPlaying && !isPaused
        return [
            "speaking": speaking,
            "paused": !speaking
        ]
    }

    func dispose() {
        stopCurrentPlayer()
        clearNowPlayingInfo()
        NotificationCenter.default.removeObserver(self)
        audioSessionManager.cleanupRemoteCommandCenter()
        coverImage = nil
        detachCallbacks()
    }

    // MARK: - ExoPlayer.onIsPlayingChanged 等价（统一播放态变更入口）

    private func onIsPlayingChanged(_ playing: Bool) {
        let state = playing ? TtsDefinitionsType.notifyStateStart : TtsDefinitionsType.notifyStatePause
        notifyState(state)
    }

    // MARK: - Private helpers

    private func stopCurrentPlayer() {
        if let timeObserver = timeObserver {
            player?.removeTimeObserver(timeObserver)
            self.timeObserver = nil
        }
        playerItem?.removeObserver(self, forKeyPath: "status")
        playerItem = nil
        player?.pause()
        player = nil
        isPlaying = false
        isPaused = false
    }

    /// 去重通知，与 Android ExoPlayer.onIsPlayingChanged 的重复保护逻辑对齐
    private func notifyState(_ state: String) {
        guard state != lastNotifiedState else { return }
        lastNotifiedState = state
        playbackCallbacks?.onNotifyState(state)
    }

    private func setupPlayerObservers() {
        let interval = CMTime(
            seconds: Self.positionUpdateIntervalSeconds,
            preferredTimescale: CMTimeScale(NSEC_PER_SEC)
        )
        timeObserver = player?.addPeriodicTimeObserver(forInterval: interval, queue: .main) { [weak self] time in
            guard let self = self, self.isPlaying, !self.isPaused else { return }
            self.updateNowPlayingInfo()
            let seconds = CMTimeGetSeconds(time)
            if seconds.isNaN || seconds.isInfinite { return }
            let ms = Int64(seconds * 1000.0)
            self.playbackCallbacks?.onNotifyTimeUpdate(ms)
        }
        playerItem?.addObserver(self, forKeyPath: "status", options: [.new], context: nil)
    }

    override func observeValue(
        forKeyPath keyPath: String?,
        of object: Any?,
        change: [NSKeyValueChangeKey: Any]?,
        context: UnsafeMutableRawPointer?
    ) {
        guard keyPath == "status", let playerItem = object as? AVPlayerItem else { return }
        switch playerItem.status {
        case .readyToPlay:
            updateNowPlayingInfo()
        case .failed:
            print("\(TtsAudioPlayerService.TAG): Player item failed: \(playerItem.error?.localizedDescription ?? "Unknown")")
            // 与 Android ExoPlayer.onPlayerError → playNextInternal(true) → notify(end) + requestNext 对齐
            notifyState(TtsDefinitionsType.notifyStateEnd)
            playbackCallbacks?.requestPlayNextFromPlayer()
        default:
            break
        }
    }

    // 与 Android ExoPlayer STATE_ENDED → playNextInternal(true) → notify(end) + requestPlayNextFromPlayer 对齐
    @objc private func playerItemDidPlayToEndTime() {
        isPlaying = false
        isPaused = false
        updateNowPlayingInfo()
        notifyState(TtsDefinitionsType.notifyStateEnd)
        playbackCallbacks?.requestPlayNextFromPlayer()
    }

    @objc private func playerItemFailedToPlayToEndTime() {
        isPlaying = false
        isPaused = false
        updateNowPlayingInfo()
        notifyState(TtsDefinitionsType.notifyStateEnd)
        playbackCallbacks?.requestPlayNextFromPlayer()
    }

    @objc private func handleAudioSessionInterruption(notification: Notification) {
        audioSessionManager.handleAudioSessionInterruption(notification: notification)
    }

    @objc private func handleRouteChange(notification: Notification) {
        audioSessionManager.handleRouteChange(notification: notification)
    }

    private func updateNowPlayingInfo() {
        var info: [String: Any] = [:]
        info[MPMediaItemPropertyTitle] = currentTitle
        info[MPMediaItemPropertyArtist] = currentText

        if let coverImage = coverImage {
            let artwork = MPMediaItemArtwork(boundsSize: coverImage.size) { _ in coverImage }
            info[MPMediaItemPropertyArtwork] = artwork
        }

        if let player = player, let item = player.currentItem {
            let duration = item.duration.seconds
            let currentTime = player.currentTime().seconds
            if !duration.isNaN && !duration.isInfinite {
                info[MPMediaItemPropertyPlaybackDuration] = duration
            }
            if !currentTime.isNaN && !currentTime.isInfinite {
                info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = currentTime
            }
            info[MPNowPlayingInfoPropertyPlaybackRate] = (isPlaying && !isPaused) ? currentRate : 0.0
        }

        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    private func clearNowPlayingInfo() {
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
    }

    private func loadCoverImage(from urlString: String) {
        guard let url = URL(string: urlString) else { return }
        DispatchQueue.global().async { [weak self] in
            if let data = try? Data(contentsOf: url), let image = UIImage(data: data) {
                DispatchQueue.main.async {
                    self?.coverImage = image
                    self?.updateNowPlayingInfo()
                }
            }
        }
    }
}

// MARK: - TtsAudioSessionDelegate（与 Android TtsSessionPlayer 行为对齐）

extension TtsAudioPlayerService: TtsAudioSessionDelegate {
    func handlePlayAction() {
        if isPaused {
            resume()
        }
    }

    func handlePauseAction() {
        if isPlaying && !isPaused {
            pause()
        }
    }

    /// 与 Android TtsSessionPlayer.stop() → pause() 对齐：系统「停止」指令实为暂停，不清空队列
    func handleStopAction() {
        pause()
    }

    func handlePreviousAction() {
        playbackCallbacks?.requestPlayPreviousFromPlayer()
    }

    func handleNextAction() {
        playbackCallbacks?.requestPlayNextFromPlayer()
    }
}
