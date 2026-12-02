package com.keepcape.plugin.capacitor.tts;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.view.KeyEvent;

import androidx.media3.common.util.UnstableApi;

import com.keepcape.plugin.capacitor.tts.entity.TtsDefinitionsType;

@UnstableApi
public class TtsMediaButtonReceiver extends BroadcastReceiver {

    /** 与历史 PlaybackStateCompat 动作位一致，供通知 PendingIntent requestCode 与按键映射使用 */
    public static final long MEDIA_ACTION_PLAY = 1L << 2;
    public static final long MEDIA_ACTION_PAUSE = 1L << 1;
    public static final long MEDIA_ACTION_STOP = 1L << 0;
    public static final long MEDIA_ACTION_SKIP_TO_PREVIOUS = 1L << 5;
    public static final long MEDIA_ACTION_SKIP_TO_NEXT = 1L << 6;

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        TextToSpeech manager = TextToSpeech.getInstance(context.getApplicationContext());

        if (TtsDefinitionsType.ACTION_PLAY.equals(action)) {
            manager.resume();
        } else if (TtsDefinitionsType.ACTION_PAUSE.equals(action)) {
            manager.pause();
        } else if (TtsDefinitionsType.ACTION_STOP.equals(action)) {
//            manager.stop();
            manager.pause();
        } else if (TtsDefinitionsType.ACTION_PREVIOUS.equals(action)) {
            manager.Previous();
        } else if (TtsDefinitionsType.ACTION_NEXT.equals(action)) {
            manager.Next();
        } else if (Intent.ACTION_MEDIA_BUTTON.equals(action)) {
            KeyEvent event = intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
            if (event != null && event.getAction() == KeyEvent.ACTION_DOWN) {
                switch (event.getKeyCode()) {
                    case KeyEvent.KEYCODE_MEDIA_PLAY:
                        manager.resume();
                        break;
                    case KeyEvent.KEYCODE_MEDIA_PAUSE:
                        manager.pause();
                        break;
                    case KeyEvent.KEYCODE_MEDIA_STOP:
//                        manager.stop();
                        manager.pause();
                        break;
                    case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
                        manager.Previous();
                        break;
                    case KeyEvent.KEYCODE_MEDIA_NEXT:
                        manager.Next();
                        break;
                }
            }
        }
    }

    public static PendingIntent buildMediaButtonPendingIntent(Context context, long action) {
        Intent intent = new Intent(Intent.ACTION_MEDIA_BUTTON);
        intent.setClass(context, TtsMediaButtonReceiver.class);
        intent.putExtra(Intent.EXTRA_KEY_EVENT, new KeyEvent(KeyEvent.ACTION_DOWN, getKeyCodeForAction(action)));
        return PendingIntent.getBroadcast(context, (int) action, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /**
     * 通知栏媒体按钮使用显式 action（与 manifest intent-filter 一致），避免 OEM 对 MEDIA_BUTTON 解析不一致导致缺键。
     */
    public static PendingIntent buildTransportActionPendingIntent(Context context, String action, int requestCode) {
        Intent intent = new Intent(action);
        intent.setPackage(context.getPackageName());
        intent.setClass(context, TtsMediaButtonReceiver.class);
        return PendingIntent.getBroadcast(
                context,
                requestCode,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static int getKeyCodeForAction(long action) {
        if (action == MEDIA_ACTION_PLAY) {
            return KeyEvent.KEYCODE_MEDIA_PLAY;
        } else if (action == MEDIA_ACTION_PAUSE) {
            return KeyEvent.KEYCODE_MEDIA_PAUSE;
        } else if (action == MEDIA_ACTION_STOP) {
            return KeyEvent.KEYCODE_MEDIA_STOP;
        } else if (action == MEDIA_ACTION_SKIP_TO_PREVIOUS) {
            return KeyEvent.KEYCODE_MEDIA_PREVIOUS;
        } else if (action == MEDIA_ACTION_SKIP_TO_NEXT) {
            return KeyEvent.KEYCODE_MEDIA_NEXT;
        }
        return KeyEvent.KEYCODE_MEDIA_PLAY;
    }
}

