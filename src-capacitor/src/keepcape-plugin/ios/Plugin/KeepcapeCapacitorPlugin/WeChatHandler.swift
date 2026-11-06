import Foundation
import Capacitor
import WechatOpenSDK

@objc public class WeChatHandler: NSObject, WXApiDelegate {
    
    @objc public static let shared = WeChatHandler()
    private override init() {}
    
    private var isInitWeixin:Bool = false;
    private var authCallBack:CAPPluginCall? = nil;

    @objc public func loginWeChat(_ call:CAPPluginCall){
        //向微信注册
        if !isInitWeixin{
            let appId = call.getString("appId", "");
            let weixinUniversalLink = call.getString("weixinUniversalLink", "");
            WXApi.registerApp(appId,universalLink:weixinUniversalLink);
        }
        
        if !WXApi.isWXAppInstalled(){
            call.reject("微信客户端未安装")
            return;
        }
        authCallBack = call;
        let req = SendAuthReq()
        req.scope = "snsapi_userinfo"
        req.state = "capacitor-ios-wechat"
        WXApi.send(req){ success in
            if !success{
                self.authCallBack?.reject("Failed to launch WeChat")
                self.authCallBack = nil
            }
        }
    }
    
    @objc public func isWXAppInstalled(_ call:CAPPluginCall){
        let installed = WXApi.isWXAppInstalled()
        call.resolve(["installed": installed])
    }
    
    // MARK: - 处理 URL 方式回调
    @objc public func handleOpenURL(_ url: URL) -> Bool {
        return WXApi.handleOpen(url, delegate: self)
    }
    
    // MARK: - 处理 Universal Link 回调
    @objc public func handleOpenUniversalLink(_ userActivity: NSUserActivity) -> Bool {
        return WXApi.handleOpenUniversalLink(userActivity, delegate: self)
    }
    
    // MARK: - WXApiDelegate 回调方法
    public func onReq(_ req: BaseReq) {
        // 处理微信请求，登录回调主要关注 onResp
//        print("收到微信请求: \(req)")
    }
    
    public func onResp(_ resp: BaseResp) {
        // 处理微信响应
        switch resp {
        case let authResp as SendAuthResp:
            handleAuthResponse(authResp)
            return
        default:
//            print("收到其他类型响应: \(resp)")
            return
        }
    }
    
    // MARK: - 处理授权响应
    private func handleAuthResponse(_ authResp: SendAuthResp) {
        switch authResp.errCode {
        case WXSuccess.rawValue:
            // 授权成功，获取临时授权码
            guard let code = authResp.code else {
//                NotificationCenter.default.post(name: .wechatAuthFailed, object: "授权码为空")
                self.authCallBack?.reject("授权码为空")
                self.authCallBack = nil
                return
            }
//            print("微信授权成功，code: \(code)")
            
            self.authCallBack?.resolve(["value":authResp.code ?? ""])
            self.authCallBack = nil
            
        case WXErrCodeUserCancel.rawValue:
            // 用户取消授权
//            print("用户取消微信授权")
            self.authCallBack?.reject("用户取消微信授权")
            
        default:
            // 授权失败
//            let errorMsg = authResp.errStr ?? "未知错误"
//            print("微信授权失败，错误码: \(authResp.errCode), 错误信息: \(errorMsg)")
            //ERR_OK = 0(用户同意) ERR_AUTH_DENIED = -4（用户拒绝授权） ERR_USER_CANCEL = -2（用户取消）
            self.authCallBack?.reject("ERR_USER_CANCEL")
        }
        self.authCallBack = nil
    }
}
