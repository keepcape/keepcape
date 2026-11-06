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
import com.tencent.mm.opensdk.openapi.IWXAPIEventHandler;

public class WXPayEntryActivity extends ComponentActivity implements IWXAPIEventHandler {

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
    public void onReq(BaseReq req) {
    }

    @Override
    public void onResp(BaseResp resp) {
        if (WeChatHandler.getWeChatHandler() != null && resp.getType() == ConstantsAPI.COMMAND_PAY_BY_WX) {
            Message msgPlugin = Message.obtain();
            msgPlugin.what = ConstantsAPI.COMMAND_PAY_BY_WX;
            Bundle data = new Bundle();
            data.putInt("errCode", resp.errCode);
            msgPlugin.setData(data);
            WeChatHandler.getWeChatHandler().sendMessage(msgPlugin);
        }
        finish();
    }
}
