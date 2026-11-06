import UIKit
import Capacitor
import KeepcapePlugin

class SceneDelegate: UIResponder, UIWindowSceneDelegate {

    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else {
            return
        }
        window = window ?? windowScene.windows.first
        if window == nil {
            let created = UIWindow(windowScene: windowScene)
            created.rootViewController = UIStoryboard(name: "Main", bundle: nil).instantiateInitialViewController()
            created.makeKeyAndVisible()
            window = created
        }
        (UIApplication.shared.delegate as? AppDelegate)?.window = window

        for context in connectionOptions.urlContexts {
            _ = IncomingLinkRouter.handle(url: context.url)
        }
        for activity in connectionOptions.userActivities {
            _ = IncomingLinkRouter.handle(userActivity: activity)
        }
        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        let forwarded = URLContexts.filter { !IncomingLinkRouter.handle(url: $0.url) }
        if !forwarded.isEmpty {
            SceneDelegateProxy.shared.scene(scene, openURLContexts: Set(forwarded))
        }
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        if IncomingLinkRouter.handle(userActivity: userActivity) {
            return
        }
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

enum IncomingLinkRouter {
    static func handle(url: URL) -> Bool {
        if url.scheme?.hasPrefix("wx") == true {
            return WeChatHandler.shared.handleOpenURL(url)
        }
        if url.isFileURL {
            OpenedFileUrls.remember(url)
        }
        return false
    }

    static func handle(userActivity: NSUserActivity) -> Bool {
        guard userActivity.activityType == NSUserActivityTypeBrowsingWeb,
              let url = userActivity.webpageURL,
              url.absoluteString.contains("wechat") else {
            return false
        }
        return WeChatHandler.shared.handleOpenUniversalLink(userActivity)
    }
}
