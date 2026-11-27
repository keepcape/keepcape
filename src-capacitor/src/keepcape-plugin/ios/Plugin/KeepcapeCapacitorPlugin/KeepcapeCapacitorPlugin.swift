import Foundation
import Capacitor
import StoreKit
import UIKit
import WebKit

/// Forwards safe-area changes that arrive after the status bar hide call returns.
private final class StatusBarInsetWatcher: UIView {
    var onChange: (() -> Void)?

    override func safeAreaInsetsDidChange() {
        super.safeAreaInsetsDidChange()
        onChange?()
    }
}

/// Keeps the URL object iOS passed to `application(_:open:)`.
/// Security scope is bound to that instance; rebuilding from `absoluteString` drops it.
public enum OpenedFileUrls {
    private static let lock = NSLock()
    private static var urls: [String: URL] = [:]

    public static func remember(_ url: URL) {
        guard url.isFileURL else {
            return
        }
        lock.lock()
        defer { lock.unlock() }
        store(url)
    }

    static func original(matching raw: String) -> URL? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty {
            return nil
        }
        lock.lock()
        defer { lock.unlock() }
        if let url = urls[trimmed] {
            return url
        }
        if let decoded = trimmed.removingPercentEncoding, let url = urls[decoded] {
            return url
        }
        if let parsed = URL(string: trimmed) {
            return urls[parsed.absoluteString]
        }
        return nil
    }

    static func forget(_ url: URL) {
        lock.lock()
        defer { lock.unlock() }
        let absolute = url.absoluteString
        let decoded = absolute.removingPercentEncoding
        urls = urls.filter { key, stored in
            stored.absoluteString != absolute && key != absolute && key != decoded
        }
    }

    private static func store(_ url: URL) {
        let absolute = url.absoluteString
        urls[absolute] = url
        if let decoded = absolute.removingPercentEncoding, decoded != absolute {
            urls[decoded] = url
        }
    }
}

/**
 * Please read the Capacitor iOS Plugin Development Guide
 * here: https://capacitorjs.com/docs/plugins/ios
 */
@objc(KeepcapeCapacitorPlugin)
public class KeepcapeCapacitorPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "KeepcapeCapacitorPlugin"
    public let jsName = "KeepcapeCapacitor"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "loginWeChat", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "isWXAppInstalled", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSystemMenuDisabled", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearSystemBarBackdrop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSystemStatusBarHidden", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ttsProviderInitialize", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ttsGetVoices", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ttsSetSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ttsChangeProviderOptions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ttsPlayerSetMetaData", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ttsPlayerStartPlay", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ttsPlayerAction", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ttsProviderDispose", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "resetTextAudios", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ttsDispose", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ttsPlayerGetState", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ttsSynthesizeClip", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ttsPlayerDispose", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "copyFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "appendFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showFileInNativeApp", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "statUri", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "copyImageToClipboard", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestReview", returnType: CAPPluginReturnPromise)
    ]
    private let implementation = KeepcapeCapacitor()
    private let textToSpeech = TextToSpeech.getInstance()
    /// Top inset measured while the status bar is visible, keyed by interface orientation.
    private var visibleStatusBarTop: [UIInterfaceOrientation: CGFloat] = [:]
    private var readingStatusBarHidden = false
    private var statusBarInsetWatcher: StatusBarInsetWatcher?
    
    // 标记是否禁用系统菜单（由前端调用 setSystemMenuDisabled 方法控制）
    // 使用 internal 访问级别，以便在 WKWebView extension 中访问
    internal static var isSystemMenuDisabled = false

    @objc func loginWeChat(_ call:CAPPluginCall){
        WeChatHandler.shared.loginWeChat(call)
    }
    
    @objc func isWXAppInstalled(_ call:CAPPluginCall){
        WeChatHandler.shared.isWXAppInstalled(call)
    }
    
    // 设置是否禁用系统菜单
    // 当网页中有文本选中时，前端调用此方法设置为 true，禁止系统菜单弹出
    // 当需要恢复系统菜单时，调用此方法设置为 false
    @objc func setSystemMenuDisabled(_ call: CAPPluginCall) {
        guard let disabled = call.getBool("disabled") else {
            call.reject("Missing 'disabled' parameter")
            return
        }
        KeepcapeCapacitorPlugin.isSystemMenuDisabled = disabled
        call.resolve()
    }

    @objc func clearSystemBarBackdrop(_ call: CAPPluginCall) {
        call.resolve()
    }

    /// Hide the status bar glyphs and keep the top slot that disappeared.
    /// iPad's top inset is the status bar itself, so hiding it would otherwise collapse safeAreaInsets.top to 0.
    @objc func setSystemStatusBarHidden(_ call: CAPPluginCall) {
        guard let hidden = call.getBool("hidden") else {
            call.reject("Missing 'hidden' parameter")
            return
        }
        DispatchQueue.main.async {
            guard let controller = self.bridge?.viewController as? CAPBridgeViewController else {
                call.reject("Unable to get view controller")
                return
            }
            self.applyReadingStatusBar(hidden: hidden, on: controller)
            call.resolve()
        }
    }
    
    @objc func showFileInNativeApp(_ call: CAPPluginCall) {
        guard let urlString = call.getString("url"),
              let url = URL(string: urlString) else {
            call.reject("Missing or invalid 'url' parameter")
            return
        }
        
        DispatchQueue.main.async {
            let documentInteractionController = UIDocumentInteractionController(url: url)
            documentInteractionController.delegate = self
            
            let presentedViewController = self.bridge?.viewController
            guard let rootViewController = presentedViewController else {
                call.reject("Unable to get view controller")
                return
            }
            
            if documentInteractionController.presentOptionsMenu(from: rootViewController.view.bounds, in: rootViewController.view, animated: true) {
                call.resolve()
            } else {
                call.reject("Unable to present document interaction controller")
            }
        }
    }

    @objc func copyImageToClipboard(_ call: CAPPluginCall) {
        guard let data = call.getString("data"), !data.isEmpty else {
            call.reject("Missing 'data' parameter")
            return
        }
        guard let imageData = Data(base64Encoded: data),
              let image = UIImage(data: imageData) else {
            call.reject("Invalid image data")
            return
        }
        DispatchQueue.main.async {
            UIPasteboard.general.image = image
            call.resolve()
        }
    }

    @objc func statUri(_ call: CAPPluginCall) {
        let url = call.getString("url") ?? ""
        let name = URL(string: url)?.lastPathComponent ?? ""
        call.resolve(["size": 0, "name": name])
    }

    @objc func copyFile(_ call: CAPPluginCall) {
        guard let url = call.getString("url"), !url.isEmpty else {
            call.reject("Missing 'url' parameter")
            return
        }
        let remembered = OpenedFileUrls.original(matching: url)
        guard let fileUrl = remembered ?? self.fileUrl(from: url), fileUrl.isFileURL else {
            call.reject("Unable to copy the file")
            return
        }
        guard let copied = self.copyToDocumentsBooks(fileUrl, fileName: call.getString("fileName")) else {
            call.reject("Unable to copy the file")
            return
        }
        call.resolve(["uri": copied.absoluteString])
    }

    @objc func appendFile(_ call: CAPPluginCall) {
        guard let sourceRaw = call.getString("source"), !sourceRaw.isEmpty,
              let destinationRaw = call.getString("destination"), !destinationRaw.isEmpty else {
            call.reject("Missing file path")
            return
        }
        guard let source = self.fileUrl(from: sourceRaw), let destination = self.fileUrl(from: destinationRaw) else {
            call.reject("Unable to open the file")
            return
        }
        do {
            let bytes = try self.appendLocalFile(from: source, to: destination)
            call.resolve(["bytes": bytes])
        } catch {
            call.reject("Unable to append the file")
        }
    }

    private func appendLocalFile(from source: URL, to destination: URL) throws -> Int {
        let startedSource = source.startAccessingSecurityScopedResource()
        let startedDestination = destination.startAccessingSecurityScopedResource()
        defer {
            if startedSource {
                source.stopAccessingSecurityScopedResource()
            }
            if startedDestination {
                destination.stopAccessingSecurityScopedResource()
            }
        }
        let parent = destination.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: parent, withIntermediateDirectories: true)
        if !FileManager.default.fileExists(atPath: destination.path) {
            FileManager.default.createFile(atPath: destination.path, contents: nil)
        }
        let input = try FileHandle(forReadingFrom: source)
        defer { try? input.close() }
        let output = try FileHandle(forWritingTo: destination)
        defer { try? output.close() }
        _ = try output.seekToEnd()
        var total = 0
        let chunk = 1024 * 1024
        while true {
            let data = try input.read(upToCount: chunk) ?? Data()
            if data.isEmpty {
                break
            }
            try output.write(contentsOf: data)
            total += data.count
        }
        return total
    }

    @objc func openFile(_ call: CAPPluginCall) {
        guard let url = call.getString("url"), !url.isEmpty else {
            call.reject("Missing 'url' parameter")
            return
        }
        let mimeType = call.getString("mimeType") ?? ""
        let remembered = OpenedFileUrls.original(matching: url)
        guard let fileUrl = remembered ?? self.fileUrl(from: url), fileUrl.isFileURL else {
            let name = call.getString("name") ?? (URL(string: url)?.lastPathComponent ?? "")
            call.resolve([
                "uri": url.removingPercentEncoding ?? url,
                "name": name,
                "mimeType": mimeType
            ])
            return
        }
        let copied = self.libraryCachesUrl(for: fileUrl)
        if copied != nil {
            OpenedFileUrls.forget(fileUrl)
        }
        let resolved = copied ?? fileUrl
        let absolute = resolved.absoluteString
        let path = absolute.removingPercentEncoding ?? absolute
        let name = call.getString("name") ?? resolved.lastPathComponent
        call.resolve([
            "uri": path,
            "name": name.removingPercentEncoding ?? name,
            "mimeType": mimeType
        ])
    }

    /// Keeps a Library/Caches file as-is. Copies tmp, Inbox, and files outside the app container once into Library/Caches.
    private func libraryCachesUrl(for url: URL) -> URL? {
        if self.isLibraryCaches(url) {
            return url
        }
        if self.isInsideAppContainer(url) && !self.isEphemeralIosFile(url) {
            return url
        }
        return self.copyToLibraryCaches(url)
    }

    /// Copies into Documents/keepcape/books with FileManager. Bytes stay on disk.
    private func copyToDocumentsBooks(_ url: URL, fileName: String?) -> URL? {
        let started = url.startAccessingSecurityScopedResource()
        defer {
            if started {
                url.stopAccessingSecurityScopedResource()
            }
        }
        guard let books = self.importedBooksDirectory() else {
            return nil
        }
        let folder = books.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let target = folder.appendingPathComponent(self.safeBookFileName(fileName, fallback: url.lastPathComponent))
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            if FileManager.default.fileExists(atPath: target.path) {
                try FileManager.default.removeItem(at: target)
            }
            try FileManager.default.copyItem(at: url, to: target)
            return target
        } catch {
            return nil
        }
    }

    /// Documents is not purged, but it is backed up. Imported books stay out of iCloud backup.
    private func importedBooksDirectory() -> URL? {
        guard let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else {
            return nil
        }
        let books = documents.appendingPathComponent("keepcape", isDirectory: true)
            .appendingPathComponent("books", isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: books, withIntermediateDirectories: true)
        } catch {
            return nil
        }
        var excluded = books
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? excluded.setResourceValues(values)
        return books
    }

    private func safeBookFileName(_ preferred: String?, fallback: String) -> String {
        let trimmed = preferred?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let chosen = trimmed.isEmpty ? fallback : trimmed
        let stripped = chosen
            .replacingOccurrences(of: "/", with: "")
            .replacingOccurrences(of: "\\", with: "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        if stripped.isEmpty || stripped == "." || stripped == ".." {
            return "book"
        }
        return stripped
    }

    private func copyToLibraryCaches(_ url: URL) -> URL? {
        let started = url.startAccessingSecurityScopedResource()
        defer {
            if started {
                url.stopAccessingSecurityScopedResource()
            }
        }
        guard let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else {
            return nil
        }
        let folder = caches.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let target = folder.appendingPathComponent(url.lastPathComponent)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            if FileManager.default.fileExists(atPath: target.path) {
                try FileManager.default.removeItem(at: target)
            }
            try FileManager.default.copyItem(at: url, to: target)
            if self.isEphemeralIosFile(url) {
                try? FileManager.default.removeItem(at: url)
            }
            return target
        } catch {
            return nil
        }
    }

    private func isLibraryCaches(_ url: URL) -> Bool {
        return url.resolvingSymlinksInPath().path.range(of: "/Library/Caches/", options: .caseInsensitive) != nil
    }

    private func isEphemeralIosFile(_ url: URL) -> Bool {
        let path = url.resolvingSymlinksInPath().path
        return path.range(of: "/tmp/", options: .caseInsensitive) != nil
            || path.range(of: "/Inbox/", options: .caseInsensitive) != nil
    }

    private func isInsideAppContainer(_ url: URL) -> Bool {
        let path = url.resolvingSymlinksInPath().path
        guard let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else {
            return false
        }
        let container = documents.deletingLastPathComponent().resolvingSymlinksInPath().path
        return path.hasPrefix(container)
    }

    private func fileUrl(from raw: String) -> URL? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty {
            return nil
        }
        if trimmed.hasPrefix("/") {
            return URL(fileURLWithPath: trimmed)
        }
        let lower = trimmed.lowercased()
        if lower.hasPrefix("file:") {
            if let url = URL(string: trimmed), url.isFileURL {
                return url
            }
            var path = trimmed
            if lower.hasPrefix("file://") {
                path = String(trimmed.dropFirst("file://".count))
            }
            if path.lowercased().hasPrefix("localhost") {
                path = String(path.dropFirst("localhost".count))
            }
            let decoded = path.removingPercentEncoding ?? path
            if decoded.isEmpty {
                return nil
            }
            return URL(fileURLWithPath: decoded.hasPrefix("/") ? decoded : "/" + decoded)
        }
        return nil
    }
    
    public override func load() {
        guard let webview = self.bridge?.webView else { return }
        
        // 设置 WKUIDelegate 来拦截系统菜单
        webview.uiDelegate = self
        
        // 初始化方法交换（只交换一次）
        WKWebView.swizzleCanPerformAction()
        
        // 监听系统菜单即将显示的通知
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(willShowMenuNotif),
            name: UIMenuController.willShowMenuNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(onAppWillResignActive),
            name: UIApplication.willResignActiveNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(onAppDidBecomeActive),
            name: UIApplication.didBecomeActiveNotification,
            object: nil
        )
        textToSpeech.setNotifyListeners(self)
        textToSpeech.setAppInForeground(true)
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(onViewWillTransition),
            name: .capacitorViewWillTransition,
            object: nil
        )
        installStatusBarInsetWatcher()
    }

    /// UIKit drops the status-bar inset after setNeedsStatusBarAppearanceUpdate returns.
    /// A menu dismiss animation makes that drop land later, so the first measurement still sees the old top and writes 0.
    private func installStatusBarInsetWatcher() {
        guard statusBarInsetWatcher == nil, let view = bridge?.viewController?.view else {
            return
        }
        let watcher = StatusBarInsetWatcher(frame: .zero)
        watcher.isUserInteractionEnabled = false
        watcher.backgroundColor = .clear
        watcher.onChange = { [weak self] in
            DispatchQueue.main.async {
                guard let self, self.readingStatusBarHidden else {
                    return
                }
                self.applyPreservedStatusBarInset()
            }
        }
        view.addSubview(watcher)
        statusBarInsetWatcher = watcher
    }

    @objc private func onViewWillTransition() {
        if !readingStatusBarHidden {
            rememberVisibleStatusBarTop()
        }
        guard let controller = bridge?.viewController else {
            return
        }
        let apply = { [weak self] in
            guard let self else {
                return
            }
            if self.readingStatusBarHidden {
                self.applyPreservedStatusBarInset()
            } else {
                self.rememberVisibleStatusBarTop()
            }
        }
        if let coordinator = controller.transitionCoordinator {
            coordinator.animate(alongsideTransition: nil) { _ in
                apply()
            }
        } else {
            DispatchQueue.main.async(execute: apply)
        }
    }

    private func applyReadingStatusBar(hidden: Bool, on controller: CAPBridgeViewController) {
        controller.statusBarAnimation = .none
        if hidden {
            if !readingStatusBarHidden {
                rememberVisibleStatusBarTop()
            }
            readingStatusBarHidden = true
            UIView.performWithoutAnimation {
                controller.isStatusBarVisible = false
                controller.setNeedsStatusBarAppearanceUpdate()
                controller.view.layoutIfNeeded()
                applyPreservedStatusBarInset(on: controller)
            }
            schedulePreservedStatusBarInset()
            return
        }
        readingStatusBarHidden = false
        UIView.performWithoutAnimation {
            setAdditionalStatusBarTop(0, on: controller)
            controller.isStatusBarVisible = true
            controller.setNeedsStatusBarAppearanceUpdate()
            controller.view.layoutIfNeeded()
        }
        rememberVisibleStatusBarTop()
    }

    private func schedulePreservedStatusBarInset() {
        DispatchQueue.main.async { [weak self] in
            guard let self, self.readingStatusBarHidden else {
                return
            }
            self.applyPreservedStatusBarInset()
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
            guard let self, self.readingStatusBarHidden else {
                return
            }
            self.applyPreservedStatusBarInset()
        }
    }

    private func applyPreservedStatusBarInset() {
        guard let controller = bridge?.viewController as? CAPBridgeViewController else {
            return
        }
        applyPreservedStatusBarInset(on: controller)
    }

    private func applyPreservedStatusBarInset(on controller: UIViewController) {
        UIView.performWithoutAnimation {
            setAdditionalStatusBarTop(preservedStatusBarTop(for: controller), on: controller)
            controller.view.layoutIfNeeded()
        }
    }

    /// Extra top inset that puts the safe area back where it was while the bar was drawn.
    private func preservedStatusBarTop(for controller: UIViewController) -> CGFloat {
        let orientation = interfaceOrientation(for: controller)
        let systemTop = systemStatusBarTop(for: controller)
        if UIDevice.current.userInterfaceIdiom == .phone && orientation.isLandscape {
            return 0
        }
        let cached: CGFloat?
        if UIDevice.current.userInterfaceIdiom == .pad {
            cached = visibleStatusBarTop[orientation] ?? visibleStatusBarTop.values.max()
        } else {
            cached = visibleStatusBarTop[orientation]
        }
        guard let cached else {
            return 0
        }
        return max(0, cached - systemTop)
    }

    private func rememberVisibleStatusBarTop() {
        guard !readingStatusBarHidden, let controller = bridge?.viewController else {
            return
        }
        let top = systemStatusBarTop(for: controller)
        guard top > 0 else {
            return
        }
        visibleStatusBarTop[interfaceOrientation(for: controller)] = top
    }

    private func systemStatusBarTop(for controller: UIViewController) -> CGFloat {
        max(0, controller.view.safeAreaInsets.top - controller.additionalSafeAreaInsets.top)
    }

    private func setAdditionalStatusBarTop(_ top: CGFloat, on controller: UIViewController) {
        var insets = controller.additionalSafeAreaInsets
        guard insets.top != top else {
            return
        }
        insets.top = top
        controller.additionalSafeAreaInsets = insets
    }

    private func interfaceOrientation(for controller: UIViewController) -> UIInterfaceOrientation {
        controller.view.window?.windowScene?.interfaceOrientation ?? .portrait
    }

    @objc private func onAppWillResignActive() {
        textToSpeech.setAppInForeground(false)
    }

    @objc private func onAppDidBecomeActive() {
        textToSpeech.setAppInForeground(true)
    }
    
    @objc func willShowMenuNotif() {
        // 只有在禁用状态时才隐藏菜单
        if KeepcapeCapacitorPlugin.isSystemMenuDisabled {
            UIMenuController.shared.hideMenu()
        }
    }
    
    // MARK: - TTS Player Methods

    @objc func ttsProviderInitialize(_ call: CAPPluginCall) {
        textToSpeech.ttsProviderInitialize(call)
    }

    @objc func ttsGetVoices(_ call: CAPPluginCall) {
        textToSpeech.ttsGetVoices(call)
    }

    @objc func ttsSetSettings(_ call: CAPPluginCall) {
        textToSpeech.ttsSetSettings(call)
    }

    @objc func ttsChangeProviderOptions(_ call: CAPPluginCall) {
        textToSpeech.ttsChangeProviderOptions(call)
    }

    @objc func ttsPlayerSetMetaData(_ call: CAPPluginCall) {
        textToSpeech.ttsPlayerSetMetaData(call)
    }

    @objc func ttsPlayerStartPlay(_ call: CAPPluginCall) {
        textToSpeech.ttsPlayerStartPlay(call)
    }

    @objc func ttsPlayerAction(_ call: CAPPluginCall) {
        textToSpeech.ttsPlayerAction(call)
    }

    @objc func ttsProviderDispose(_ call: CAPPluginCall) {
        textToSpeech.ttsProviderDispose(call)
    }

    @objc func resetTextAudios(_ call: CAPPluginCall) {
        textToSpeech.resetTextAudios(call)
    }

    @objc func ttsDispose(_ call: CAPPluginCall) {
        textToSpeech.ttsDispose(call)
    }
    
    @objc func ttsPlayerGetState(_ call: CAPPluginCall) {
        textToSpeech.ttsPlayerGetState(call)
    }

    @objc func ttsSynthesizeClip(_ call: CAPPluginCall) {
        textToSpeech.ttsSynthesizeClip(call)
    }
    
    @objc func ttsPlayerDispose(_ call: CAPPluginCall) {
        textToSpeech.ttsPlayerDispose(call)
    }

    @objc func requestReview(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let scene = self.bridge?.viewController?.view.window?.windowScene else {
                call.reject("In-app review is not available")
                return
            }
            if #available(iOS 16.0, *) {
                AppStore.requestReview(in: scene)
            } else {
                SKStoreReviewController.requestReview(in: scene)
            }
            call.resolve()
        }
    }
    
    public func notifyListeners(eventName : String, data:JSObject){
        super.notifyListeners(eventName, data:data);
    }
}
extension KeepcapeCapacitorPlugin: WKUIDelegate {
    @available(iOS 16.0, *)
    public func webView(_ webView: WKWebView, willPresentEditMenuWithAnimator animator: UIEditMenuInteractionAnimating) {
        // 只有在禁用状态时才拦截菜单
        if KeepcapeCapacitorPlugin.isSystemMenuDisabled {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
                let tempView = UIView()
                self.bridge?.webView?.addSubview(tempView)
                UIMenuController.shared.showMenu(from: tempView, rect: CGRect(x: 0, y: 0, width: 0, height: 0))
                UIMenuController.shared.hideMenu(from: tempView)
                tempView.removeFromSuperview()
            }
        }
    }

    // iOS 15 or earlier
    public func webView(_ webView: WKWebView, contextMenuWillPresentForElement elementInfo: WKContextMenuElementInfo) {
        // 只有在禁用状态时才拦截菜单
        if KeepcapeCapacitorPlugin.isSystemMenuDisabled {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
                let tempView = UIView()
                self.bridge?.webView?.addSubview(tempView)
                UIMenuController.shared.showMenu(from: tempView, rect: CGRect(x: 0, y: 0, width: 0, height: 0))
                UIMenuController.shared.hideMenu(from: tempView)
                tempView.removeFromSuperview()
            }
        }
    }
}

extension KeepcapeCapacitorPlugin: UIDocumentInteractionControllerDelegate {
    public func documentInteractionControllerViewControllerForPreview(_ controller: UIDocumentInteractionController) -> UIViewController {
        return self.bridge!.viewController!
    }
}

extension WKWebView {
    // 标记是否已经进行了方法交换（只交换一次）
    private static var isSwizzled = false
    // 保存原始方法的实现
    private static var originalCanPerformActionIMP: IMP?
    
    static func swizzleCanPerformAction() {
        // 只交换一次，避免重复交换
        guard !isSwizzled else { return }
        
        let originalSelector = #selector(UIResponder.canPerformAction(_ :withSender:))
        guard let originalMethod = class_getInstanceMethod(WKWebView.self, originalSelector) else { return }
        guard let swizzledMethod = class_getInstanceMethod(WKWebView.self, #selector(swizzledCanPerformAction(_:withSender:))) else { return }
        
        // 保存原始实现
        originalCanPerformActionIMP = method_getImplementation(originalMethod)
        
        // 交换方法实现
        method_exchangeImplementations(originalMethod, swizzledMethod)
        isSwizzled = true
    }
    
    @objc func swizzledCanPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
        // 只有在禁用状态时才返回 false，否则调用原始方法
        if KeepcapeCapacitorPlugin.isSystemMenuDisabled {
            return false
        }
        // 调用原始方法实现
        if let originalIMP = WKWebView.originalCanPerformActionIMP {
            typealias OriginalIMP = @convention(c) (AnyObject, Selector, Selector, Any?) -> Bool
            let originalFunc = unsafeBitCast(originalIMP, to: OriginalIMP.self)
            return originalFunc(self, #selector(UIResponder.canPerformAction(_ :withSender:)), action, sender)
        }
        // 如果无法获取原始实现，返回 true（允许菜单操作）
        return true
    }
}

