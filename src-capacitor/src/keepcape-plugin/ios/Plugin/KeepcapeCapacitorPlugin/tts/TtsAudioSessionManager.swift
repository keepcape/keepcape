import Foundation
import AVFoundation
import MediaPlayer

protocol TtsAudioSessionDelegate: AnyObject {
    func handlePlayAction()
    func handlePauseAction()
    func handleStopAction()
    func handlePreviousAction()
    func handleNextAction()
}

class TtsAudioSessionManager {
    static let shared = TtsAudioSessionManager()

    weak var delegate: TtsAudioSessionDelegate?

    private var isInitialized = false

    private init() {}

    func setupAudioSession() {
        guard !isInitialized else { return }
        do {
            try AVAudioSession.sharedInstance().setCategory(.playback,
                                                             mode: .spokenAudio,
                                                             options: [.allowAirPlay, .allowBluetooth])
            try AVAudioSession.sharedInstance().setActive(true)
            isInitialized = true
        } catch {
            print("TtsAudioSessionManager: Failed to setup audio session: \(error)")
        }
    }

    func setupRemoteCommandCenter() {
        let commandCenter = MPRemoteCommandCenter.shared()

        commandCenter.playCommand.isEnabled = true
        commandCenter.playCommand.addTarget { [weak self] _ in
            self?.delegate?.handlePlayAction()
            return .success
        }

        commandCenter.pauseCommand.isEnabled = true
        commandCenter.pauseCommand.addTarget { [weak self] _ in
            self?.delegate?.handlePauseAction()
            return .success
        }

        commandCenter.stopCommand.isEnabled = true
        commandCenter.stopCommand.addTarget { [weak self] _ in
            self?.delegate?.handleStopAction()
            return .success
        }

        commandCenter.nextTrackCommand.isEnabled = true
        commandCenter.nextTrackCommand.addTarget { [weak self] _ in
            self?.delegate?.handleNextAction()
            return .success
        }

        commandCenter.previousTrackCommand.isEnabled = true
        commandCenter.previousTrackCommand.addTarget { [weak self] _ in
            self?.delegate?.handlePreviousAction()
            return .success
        }
    }

    func cleanupRemoteCommandCenter() {
        let commandCenter = MPRemoteCommandCenter.shared()
        commandCenter.playCommand.removeTarget(self)
        commandCenter.pauseCommand.removeTarget(self)
        commandCenter.stopCommand.removeTarget(self)
        commandCenter.skipForwardCommand.removeTarget(self)
        commandCenter.skipBackwardCommand.removeTarget(self)
    }

    func handleAudioSessionInterruption(notification: Notification) {
        guard let info = notification.userInfo,
              let typeValue = info[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: typeValue) else {
            return
        }

        switch type {
        case .began:
            delegate?.handlePauseAction()
        case .ended:
            if let optionsValue = info[AVAudioSessionInterruptionOptionKey] as? UInt {
                let options = AVAudioSession.InterruptionOptions(rawValue: optionsValue)
                if options.contains(.shouldResume) {
                    delegate?.handlePlayAction()
                }
            }
        @unknown default:
            break
        }
    }

    func handleRouteChange(notification: Notification) {
        guard let info = notification.userInfo,
              let reasonValue = info[AVAudioSessionRouteChangeReasonKey] as? UInt,
              let reason = AVAudioSession.RouteChangeReason(rawValue: reasonValue) else {
            return
        }

        if reason == .oldDeviceUnavailable {
            delegate?.handlePauseAction()
        }
    }

    func dispose() {
        cleanupRemoteCommandCenter()
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        isInitialized = false
    }
}
