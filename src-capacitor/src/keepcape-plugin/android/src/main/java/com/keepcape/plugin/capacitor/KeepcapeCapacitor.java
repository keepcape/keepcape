package com.keepcape.plugin.capacitor;

import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.DisplayMetrics;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import com.tencent.mm.opensdk.modelmsg.SendAuth;
import com.tencent.mm.opensdk.modelpay.PayReq;
import com.tencent.mm.opensdk.openapi.IWXAPI;
import com.tencent.mm.opensdk.openapi.WXAPIFactory;

import org.json.JSONObject;

public class KeepcapeCapacitor {

    private final AppCompatActivity activity;
    private static IWXAPI wxApi;

    public KeepcapeCapacitor(AppCompatActivity activity) {
        this.activity = activity;
    }

    public static IWXAPI getWxApi() {
        return wxApi;
    }

    public void loginWeChat(PluginCall call) {

        if (wxApi == null) {
            String appId = call.getString("appId");
            if (appId == null) {
                call.reject("微信AppId为空");
                return;
            }
            wxApi = WXAPIFactory.createWXAPI(activity, appId, true);
            wxApi.registerApp(appId);
        }

        if (!wxApi.isWXAppInstalled()) {
            call.reject("微信客户端未安装");
            return;
        }

        // 发起微信授权请求
        SendAuth.Req req = new SendAuth.Req();
        req.scope = "snsapi_userinfo"; // 请求用户信息权限
        req.state = "capacitor-wechat";   // 自定义状态字符串
        // 发送请求
        boolean result = wxApi.sendReq(req);
        if (!result) {
            call.reject("发送微信登录请求失败");
        }
    }

    public void isWXAppInstalled(PluginCall call) {
        call.resolve(new JSObject().put("installed", true));
    }

    public void weChatPay(PluginCall call) {
        String appId = call.getString("appId");
        if (wxApi == null) {
            if (appId == null) {
                call.reject("微信AppId为空");
                return;
            }
            wxApi = WXAPIFactory.createWXAPI(activity, appId, true);
            wxApi.registerApp(appId);
        }

        if (!wxApi.isWXAppInstalled()) {
            call.reject("微信客户端未安装");
            return;
        }

        PayReq request = new PayReq();
        request.appId = appId;

        String payRequestJson = call.getString("payRequestJson");
        try {
            JSONObject jsonObject = new JSONObject(payRequestJson);
            request.partnerId = jsonObject.getString("partnerId");
            request.prepayId = jsonObject.getString("prepayId");
            request.packageValue = jsonObject.getString("packageValue");
            request.nonceStr = jsonObject.getString("nonceStr");
            request.timeStamp = jsonObject.getString("timeStamp");
            request.sign = jsonObject.getString("sign");
            boolean result = wxApi.sendReq(request);
            if (!result) {
                call.reject("发送微信支付请求失败");
            }
        } catch (Exception e) {
            call.reject("支付参数错误");
        }
    }

    public void devicePixelRatio(PluginCall call) {
        DisplayMetrics metrics = activity.getResources().getDisplayMetrics();
        double density = (double) metrics.widthPixels / metrics.xdpi;
        call.resolve(new JSObject().put("density", density));
    }
}
