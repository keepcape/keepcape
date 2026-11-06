package com.keepcape.reader.wxapi;

import android.content.Intent;
import android.os.Bundle;
import android.os.Message;

import androidx.activity.ComponentActivity;

import com.keepcape.plugin.capacitor.KeepcapeCapacitor;
import com.keepcape.plugin.capacitor.WeChatHandler;
import com.tencent.mm.opensdk.constants.ConstantsAPI;
import com.tencent.mm.opensdk.modelbase.BaseReq;
import com.tencent.mm.opensdk.modelbase.BaseResp;
import com.tencent.mm.opensdk.modelmsg.SendAuth;
import com.tencent.mm.opensdk.openapi.IWXAPIEventHandler;

public class WXEntryActivity extends ComponentActivity implements IWXAPIEventHandler {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (KeepcapeCapacitor.getWxApi() != null) {
            KeepcapeCapacitor.getWxApi().handleIntent(getIntent(), this);
        } else {
            finish();
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (KeepcapeCapacitor.getWxApi() != null) {
            KeepcapeCapacitor.getWxApi().handleIntent(intent, this);
        } else {
            finish();
        }
    }

    @Override
    public void onReq(BaseReq baseReq) {

    }

    public void onResp(BaseResp resp) {
        if (WeChatHandler.getWeChatHandler() != null && resp.getType() == ConstantsAPI.COMMAND_SENDAUTH) {
            Message msgPlugin = Message.obtain();
            msgPlugin.what = ConstantsAPI.COMMAND_SENDAUTH;
            Bundle data = new Bundle();
            data.putInt("errCode", resp.errCode);
            data.putString("code", ((SendAuth.Resp) resp).code);
            data.putString("errStr", resp.errStr);
            msgPlugin.setData(data);
            WeChatHandler.getWeChatHandler().sendMessage(msgPlugin);
        }
        finish();
    }
}
