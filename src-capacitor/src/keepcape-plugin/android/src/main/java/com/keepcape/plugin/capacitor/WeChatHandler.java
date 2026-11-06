package com.keepcape.plugin.capacitor;

import android.os.Bundle;
import android.os.Handler;
import android.os.Message;

import com.getcapacitor.Bridge;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import com.tencent.mm.opensdk.constants.ConstantsAPI;
import com.tencent.mm.opensdk.modelbase.BaseResp;

public class WeChatHandler extends Handler {

    private static WeChatHandler weChatHandler = null;

    public static void initLoginHandler(Bridge bridge, String lastWeChatLoginCallBackId) {
        WeChatHandler weChatHandler = getWeChatHandler(bridge);
        weChatHandler.lastWeChatLoginCallBackId = lastWeChatLoginCallBackId;
    }

    public static void initPayHandler(Bridge bridge, String lastWeChatPayCallBackId) {
        WeChatHandler weChatHandler = getWeChatHandler(bridge);
        weChatHandler.lastWeChatPayCallBackId = lastWeChatPayCallBackId;
    }

    public static WeChatHandler getWeChatHandler() {
        return weChatHandler;
    }

    public static WeChatHandler getWeChatHandler(Bridge bridge) {
        if (weChatHandler == null && bridge != null) {
            weChatHandler = new WeChatHandler(bridge);
        }
        return weChatHandler;
    }

    private String lastWeChatLoginCallBackId;
    private String lastWeChatPayCallBackId;

    private Bridge bridge;

    public WeChatHandler(Bridge bridge) {
        this.bridge = bridge;
    }

    @Override
    public void handleMessage(Message msg) {
        int tag = msg.what;
        Bundle data = msg.getData();
        if (tag == ConstantsAPI.COMMAND_SENDAUTH) {
            PluginCall call = bridge.getSavedCall(lastWeChatLoginCallBackId);
            if (call == null) return;
            int errCode = data.getInt("errCode");
            String code = data.getString("code");
            String errStr = data.getString("errStr");
            //ERR_OK = 0(用户同意) ERR_AUTH_DENIED = -4（用户拒绝授权） ERR_USER_CANCEL = -2（用户取消）
            if (errCode == BaseResp.ErrCode.ERR_OK) {
                JSObject result = new JSObject();
                result.put("value", code);
                call.resolve(result);
            } else {
                call.reject(errStr != null ? errStr : errCode == BaseResp.ErrCode.ERR_AUTH_DENIED ? "AUTH DENIED" : errCode == BaseResp.ErrCode.ERR_USER_CANCEL ? "USER CANCEL" : "Login failed");
            }
        } else if (tag == ConstantsAPI.COMMAND_PAY_BY_WX) {
            PluginCall call = bridge.getSavedCall(lastWeChatPayCallBackId);
            if (call == null) return;
            int errCode = data.getInt("errCode");
            String errStr = data.getString("errStr");
            //ERR_OK = 0(用户同意) ERR_AUTH_DENIED = -4（用户拒绝授权） ERR_USER_CANCEL = -2（用户取消）
            JSObject result = new JSObject();
            if (errCode == BaseResp.ErrCode.ERR_OK) {
                result.put("result", "success");
                call.resolve(result);
            } else {
                call.reject(errStr != null ? errStr : errCode == BaseResp.ErrCode.ERR_AUTH_DENIED ? "AUTH DENIED" : errCode == BaseResp.ErrCode.ERR_USER_CANCEL ? "USER CANCEL" : "Pay failed");
            }
        }
    }
}
