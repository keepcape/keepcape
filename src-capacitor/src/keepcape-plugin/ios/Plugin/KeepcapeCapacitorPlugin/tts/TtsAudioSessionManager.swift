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

    private let sessionQueue = DispatchQueue(label: "com.keepcape.tts.audio-session", qos: .userInitiated)
    private var isInitialized = false
    private var isActivating = false

    private init() {}

    func setupAudioSession() {
        let shouldActivate: Bool = sessionQueue.sync {
            if isInitialized || isActivating {
                return false
            }
            isActivating = true
            return true
        }
        guard shouldActivate else { return }

        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.playback,
                                     mode: .spokenAudio,
                                     options: [.allowAirPlay, .allowBluetooth])
        } catch {
            sessionQueue.sync { [weak self] in
                self?.isActivating = false
            }
            print("TtsAudioSessionManager: Failed to setup audio session: \(error)")
            return
        }

        if #available(iOS 27.0, *) {
            session.activate(options: []) { [weak self] active, error in
                self?.finishActivation(active: active, error: error)
            }
        } else {
            sessionQueue.async { [weak self] in
                guard let self = self, self.isActivating else { return }
                do {
                    try session.setActive(true)
                    guard self.isActivating else { return }
                    self.isActivating = false
                    self.isInitialized = true
                } catch {
                    self.isActivating = false
                    print("TtsAudioSessionManager: Failed to setup audio session: \(error)")
                }
            }
        }
    }

    private func finishActivation(active: Bool, error: Error?) {
        sessionQueue.async { [weak self] in
            guard let self = self, self.isActivating else { return }
            self.isActivating = false
            if active {
                self.isInitialized = true
            } else {
                let message = error.map { "\($0)" } ?? "unknown"
                print("TtsAudioSessionManager: Failed to setup audio session: \(message)")
            }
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
        sessionQueue.sync {
            isInitialized = false
            isActivating = false
        }

        let session = AVAudioSession.sharedInstance()
        if #available(iOS 27.0, *) {
            session.deactivate(options: .notifyOthersOnDeactivation) { _, error in
                if let error = error {
                    print("TtsAudioSessionManager: Failed to deactivate audio session: \(error)")
                }
            }
        } else {
            sessionQueue.async {
                do {
                    try session.setActive(false, options: .notifyOthersOnDeactivation)
                } catch {
                    print("TtsAudioSessionManager: Failed to deactivate audio session: \(error)")
                }
            }
        }
    }
}
