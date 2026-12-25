import Foundation
import Capacitor
#if canImport(AVFoundation)
import AVFoundation
#endif

#if canImport(AVFoundation)
private final class AudioPromptSynthesizerDelegate: NSObject, AVSpeechSynthesizerDelegate {
    var onFinishedOrCancelled: (() -> Void)?

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        onFinishedOrCancelled?()
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        onFinishedOrCancelled?()
    }
}
#endif

@objc(NaviVoteAudioPromptPlugin)
public class NaviVoteAudioPromptPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NaviVoteAudioPromptPlugin"
    public let jsName = "NaviVoteAudioPrompt"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isSupported", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "speak", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise)
    ]

    #if canImport(AVFoundation)
    private let synthesizer = AVSpeechSynthesizer()
    private let synthDelegate = AudioPromptSynthesizerDelegate()
    private var activeUtteranceCount = 0
    #endif

    public override func load() {
        super.load()
        #if canImport(AVFoundation)
        synthesizer.delegate = synthDelegate
        synthDelegate.onFinishedOrCancelled = { [weak self] in
            DispatchQueue.main.async {
                guard let self = self else { return }
                self.activeUtteranceCount = max(0, self.activeUtteranceCount - 1)
                if self.activeUtteranceCount == 0 && !self.synthesizer.isSpeaking {
                    self.deactivateAudioSession()
                }
            }
        }
        #endif
    }

    @objc func isSupported(_ call: CAPPluginCall) {
        #if canImport(AVFoundation)
        call.resolve([
            "supported": true,
            "platform": "ios",
            "supportsDucking": true
        ])
        #else
        call.resolve([
            "supported": false,
            "platform": "ios",
            "supportsDucking": false
        ])
        #endif
    }

    @objc func speak(_ call: CAPPluginCall) {
        #if canImport(AVFoundation)
        let text = (call.getString("text") ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else {
            call.resolve(["spoken": false, "ducked": false])
            return
        }
        let lang = call.getString("lang") ?? "ko-KR"
        let requestedRate = call.getFloat("rate") ?? 1.05
        let duckOthers = call.getBool("duckOthers") ?? true

        DispatchQueue.main.async {
            let session = AVAudioSession.sharedInstance()
            var options: AVAudioSession.CategoryOptions = [.mixWithOthers]
            if duckOthers {
                options.insert(.duckOthers)
                options.insert(.interruptSpokenAudioAndMixWithOthers)
            }
            do {
                try session.setCategory(.playback, mode: .voicePrompt, options: options)
                try session.setActive(true)
            } catch {
                // Keep speaking even if audio session category negotiation fails in Simulator
            }

            if self.synthesizer.isSpeaking {
                self.synthesizer.stopSpeaking(at: .immediate)
            }

            let utterance = AVSpeechUtterance(string: text)
            utterance.voice = AVSpeechSynthesisVoice(language: lang)
            let scaledRate = AVSpeechUtteranceDefaultSpeechRate * requestedRate
            utterance.rate = min(
                AVSpeechUtteranceMaximumSpeechRate,
                max(AVSpeechUtteranceMinimumSpeechRate, scaledRate)
            )
            utterance.volume = 1.0
            self.activeUtteranceCount += 1
            self.synthesizer.speak(utterance)

            call.resolve([
                "spoken": true,
                "ducked": duckOthers
            ])
        }
        #else
        call.resolve(["spoken": false, "ducked": false])
        #endif
    }

    @objc func stop(_ call: CAPPluginCall) {
        #if canImport(AVFoundation)
        DispatchQueue.main.async {
            if self.synthesizer.isSpeaking {
                self.synthesizer.stopSpeaking(at: .immediate)
            }
            self.activeUtteranceCount = 0
            self.deactivateAudioSession()
            call.resolve(["stopped": true])
        }
        #else
        call.resolve(["stopped": false])
        #endif
    }

    #if canImport(AVFoundation)
    private func deactivateAudioSession() {
        do {
            try AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        } catch {
            // Non-fatal if another audio stream already owns the session
        }
    }
    #endif
}
