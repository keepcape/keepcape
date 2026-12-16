package com.keepcape.plugin.capacitor.tts;

import android.util.Base64;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import androidx.media3.common.util.UnstableApi;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import com.google.gson.reflect.TypeToken;
import com.keepcape.plugin.capacitor.INotifyListeners;
import com.keepcape.plugin.capacitor.tts.entity.TtsDefinitionsType;
import com.keepcape.plugin.capacitor.tts.entity.TtsEngineOptions;
import com.keepcape.plugin.capacitor.tts.entity.TtsVoice;
import com.keepcape.plugin.capacitor.tts.entity.Utterance;
import com.keepcape.plugin.capacitor.utils.GsonUtils;

import org.json.JSONException;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@UnstableApi
public class TextToSpeech implements ITextToSpeech, IAudioLoadListener, TtsPlaybackCallbacks {

    private String TAG = "TextToSpeech";
    private static TextToSpeech instance;
    private ITtsFileHandler ttsFileHandler;
    private INotifyListeners notifyListeners;
    private Context context;
    private String title;
    private String coverUrl;
    private volatile Utterance playingUtterance;
    private volatile JSObject playingUtteranceObj;

    private volatile long playingIndex = -1;

    // 添加服务连接相关变量
    private boolean serviceBound = false;
    private boolean bindInFlight = false;
    private volatile boolean shuttingDown = false;
    private Runnable pendingWhenBound;
    private float cachedRate = 1f;
    private float cachedVolume = 1f;
    private TtsAudioPlayerService ttsAudioPlayerService;
    private final ServiceConnection serviceConnection = new ServiceConnection() {
        @Override
        public void onServiceConnected(ComponentName name, IBinder service) {
            TtsAudioPlayerService.LocalBinder binder = (TtsAudioPlayerService.LocalBinder) service;
            ttsAudioPlayerService = binder.getService();
            serviceBound = true;
            bindInFlight = false;
            ttsAudioPlayerService.attachCallbacks(TextToSpeech.this);
            if (shuttingDown) {
                ttsAudioPlayerService.shutdownPlayback();
                unbindTtsAudioPlayerService();
                return;
            }
            applyCachedPlaybackSettings();
            Runnable pending = pendingWhenBound;
            pendingWhenBound = null;
            if (pending != null) {
                pending.run();
            }
        }

        @Override
        public void onServiceDisconnected(ComponentName name) {
            if (ttsAudioPlayerService != null) {
                ttsAudioPlayerService.detachCallbacks();
            }
            serviceBound = false;
            bindInFlight = false;
            ttsAudioPlayerService = null;
        }
    };

    private static final ExecutorService executorService = Executors.newCachedThreadPool();

    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private final Object playbackLock = new Object();
    private volatile boolean isAppInForeground = true;
    private volatile long lastTimeUpdateMs = -1L;
    private final Object pendingNotifyLock = new Object();
    private final Map<String, PendingNotifyEvent> pendingNotifyByType = new HashMap<>();
    private static final int LOADING_RETRY_MAX_TIMES = 6;
    private static final long LOADING_RETRY_INTERVAL_MS = 350L;
    private volatile long loadingRetryToken = 0L;

    private static final class PendingNotifyEvent {
        private final String type;
        private final long currentTime;
        private final long eventAtMs;
        private final JSObject utteranceSnapshot;

        private PendingNotifyEvent(String type, long currentTime, long eventAtMs, JSObject utteranceSnapshot) {
            this.type = type;
            this.currentTime = currentTime;
            this.eventAtMs = eventAtMs;
            this.utteranceSnapshot = utteranceSnapshot;
        }
    }

    public static synchronized TextToSpeech getInstance(Context context) {
        if (instance == null) {
            instance = new TextToSpeech(context);
        }
        return instance;
    }

    public static synchronized TextToSpeech peekInstance() {
        return instance;
    }

    public boolean isShuttingDown() {
        return shuttingDown;
    }

    private TextToSpeech(Context context) {
        this.context = context;
        this.ttsFileHandler = new TtsFileHandler(context, this);
    }

    private void bindTtsAudioPlayerService() {
        if (context == null || shuttingDown || serviceBound || bindInFlight) {
            return;
        }
        bindInFlight = true;
        Intent serviceIntent = new Intent(context, TtsAudioPlayerService.class);
        try {
            context.bindService(serviceIntent, serviceConnection, Context.BIND_AUTO_CREATE);
        } catch (Exception e) {
            bindInFlight = false;
            Log.e(TAG, "bindService failed", e);
        }
    }

    /**
     * 服务未连上时只记下动作并 bind，不在主线程等待。
     * {@link ServiceConnection#onServiceConnected} 与播放请求都在主线程，sleep 会卡死连接回调。
     */
    private void requestServiceThen(Runnable action) {
        if (shuttingDown || action == null) {
            return;
        }
        if (isServiceRunning()) {
            action.run();
            return;
        }
        pendingWhenBound = action;
        bindTtsAudioPlayerService();
    }

    private void applyCachedPlaybackSettings() {
        if (!isServiceRunning()) {
            return;
        }
        ttsAudioPlayerService.setPlaybackSpeed(cachedRate);
        ttsAudioPlayerService.setVolume(cachedVolume);
        if (title != null || coverUrl != null) {
            ttsAudioPlayerService.updateMetadata(title, coverUrl);
        }
    }

    /**
     * 获取当前播放状态
     */
    public boolean isPlaying() {
        if (isServiceRunning() && ttsAudioPlayerService != null) {
            try {
                return ttsAudioPlayerService.isPlaying();
            } catch (Exception e) {
                Log.e(TAG, "Error getting play state from service", e);
            }
        }
        return false;
    }

    /**
     * 获取服务是否正在运行
     */
    public boolean isServiceRunning() {
        return serviceBound && ttsAudioPlayerService != null && ttsAudioPlayerService.isServiceReady();
    }

    public void ttsPlay(String filePath, String textId) {
        shuttingDown = false;
        stopPlaying();
        this.ttsFileHandler.resetTextAudios();
        this.playingIndex = -1;
        executorService.execute(() -> {
            try {
                Utterance tempUtterance = this.ttsFileHandler.getUtterance(filePath, textId);
                if (tempUtterance == null) {
                    tempUtterance = this.ttsFileHandler.getUtteranceByIndex(0);
                }
                if (tempUtterance != null) {
                    this.playingUtterance = tempUtterance;
                }
                checkPlay(tempUtterance);
            } catch (Exception e) {
                e.printStackTrace();
            }
        });
    }

    private void stopPlaying() {
        if (isPlaying()) {
            ttsAudioPlayerService.stopPlaying();
        }
    }

    public void playPrevious() {
        if (shuttingDown) {
            return;
        }
        try {
            long index = this.playingIndex - 1;
            Utterance tempUtterance = this.ttsFileHandler.getUtteranceByIndex(index);
            if (tempUtterance != null) {
                this.playingUtterance = tempUtterance;
                checkPlay(tempUtterance);
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    public void playNext() {
        if (shuttingDown) {
            return;
        }
        try {
            long index = this.playingIndex + 1;
            Utterance tempUtterance = this.ttsFileHandler.getUtteranceByIndex(index);
            Log.d(TAG, "playNext currentIndex=" + this.playingIndex
                    + ", nextIndex=" + index
                    + ", hasNextUtterance=" + (tempUtterance != null));
            if (tempUtterance != null) {
                this.playingUtterance = tempUtterance;
                checkPlay(tempUtterance);
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    public void checkPlay(Utterance utterance) {
        if (shuttingDown) {
            return;
        }
        if (utterance == null) {
            Log.w(TAG, "checkPlay skipped: utterance is null");
            return;
        }
        Log.d(TAG, "checkPlay index=" + utterance.index
                + ", textId=" + utterance.textId
                + ", hasAudioUrl=" + (utterance.audioUrl != null)
                + ", audioUrl=" + (utterance.audioUrl != null ? utterance.audioUrl : "null")
                + ", prevPlayingIndex=" + this.playingIndex);
        if (this.playingIndex != utterance.index) {
            this.ttsFileHandler.startCachingAudio(utterance.index);
        }
        this.playingIndex = utterance.index;

        mainHandler.post(() -> {
            requestServiceThen(() -> playBoundUtterance(utterance));
        });
    }

    private void playBoundUtterance(Utterance utterance) {
        if (shuttingDown || utterance == null || !isServiceRunning()) {
            return;
        }
        Log.d(TAG, "checkPlay mainThread index=" + utterance.index
                + ", textId=" + utterance.textId
                + ", hasAudioUrl=" + (utterance.audioUrl != null));
        ttsAudioPlayerService.updateMetadata(title, coverUrl);
        ttsAudioPlayerService.setCurrentText(utterance.text);
        if (utterance.audioUrl != null) {
            loadingRetryToken++;
            try {
                this.playingUtteranceObj = new JSObject(GsonUtils.toJson(utterance));
            } catch (JSONException e) {
                throw new RuntimeException(e);
            }
            Log.d(TAG, "checkPlay -> playUrl index=" + utterance.index + ", textId=" + utterance.textId);
            ttsAudioPlayerService.playUrl(utterance.audioUrl);
        } else {
            Log.d(TAG, "checkPlay -> notify loading index=" + utterance.index + ", textId=" + utterance.textId);
            notify(TtsDefinitionsType.notify_state_loading);
            scheduleLoadingRetry(utterance, 1, loadingRetryToken + 1);
        }
    }

    private void scheduleLoadingRetry(Utterance targetUtterance, int attempt, long token) {
        loadingRetryToken = token;
        if (targetUtterance == null) {
            return;
        }
        final long retryToken = token;
        final long targetIndex = targetUtterance.index;
        final String targetTextId = targetUtterance.textId;
        mainHandler.postDelayed(() -> {
            if (retryToken != loadingRetryToken) {
                return;
            }
            if (attempt > LOADING_RETRY_MAX_TIMES) {
                Log.w(TAG, "loading retry exhausted index=" + targetIndex + ", textId=" + targetTextId);
                return;
            }
            if (playingUtterance == null || !Objects.equals(playingUtterance.textId, targetTextId)) {
                Log.d(TAG, "loading retry cancelled by current item change, targetTextId=" + targetTextId);
                return;
            }
            Utterance latestUtterance = ttsFileHandler.getUtteranceByIndex(targetIndex);
            boolean hasAudioUrl = latestUtterance != null && latestUtterance.audioUrl != null && !latestUtterance.audioUrl.isEmpty();
            Log.d(TAG, "loading retry attempt=" + attempt
                    + ", index=" + targetIndex
                    + ", textId=" + targetTextId
                    + ", hasAudioUrl=" + hasAudioUrl);
            if (hasAudioUrl) {
                playingUtterance = latestUtterance;
                checkPlay(latestUtterance);
                return;
            }
            scheduleLoadingRetry(targetUtterance, attempt + 1, retryToken);
        }, LOADING_RETRY_INTERVAL_MS);
    }

    public void notify(String type) {
        notify(type, -1);
    }

    /**
     * 通知播放进度更新 (timeupdate)
     *
     * @param currentTime 当前播放时间 (毫秒)
     */
    public void notifyTimeUpdate(long currentTime) {
        notify(TtsDefinitionsType.notify_state_timeupdate, currentTime);
    }

    /**
     * 通知事件
     *
     * @param type        事件类型
     * @param currentTime 当前播放时间 (毫秒), -1 表示不传
     */
    public void notify(String type, long currentTime) {
        try {
            if (this.notifyListeners == null) {
                return;
            }
            if (Objects.equals(type, TtsDefinitionsType.notify_state_timeupdate)) {
                this.lastTimeUpdateMs = currentTime;
                double timeSeconds = (double) currentTime / 1000.0; // 转换为秒
                if (this.playingUtteranceObj != null) {
                    this.playingUtteranceObj.put("currentTime", timeSeconds);
                }
            }
            if (!isAppInForeground) {
                enqueuePendingNotify(type, currentTime);
                return;
            }
            emitNotifyNow(type, this.playingUtteranceObj);
        } catch (Exception e) {
        }
    }

    private void enqueuePendingNotify(String type, long currentTime) {
        JSObject utteranceSnapshot = cloneJsObject(this.playingUtteranceObj);
        PendingNotifyEvent event = new PendingNotifyEvent(type, currentTime, SystemClock.elapsedRealtime(), utteranceSnapshot);
        synchronized (pendingNotifyLock) {
            pendingNotifyByType.put(type, event);
        }
    }

    private void flushPendingNotifiesInOrder() {
        List<PendingNotifyEvent> pendingEvents;
        synchronized (pendingNotifyLock) {
            if (pendingNotifyByType.isEmpty()) {
                return;
            }
            pendingEvents = new ArrayList<>(pendingNotifyByType.values());
            pendingNotifyByType.clear();
        }
        Collections.sort(pendingEvents, Comparator.comparingLong(event -> event.eventAtMs));
        for (PendingNotifyEvent event : pendingEvents) {
            if (Objects.equals(event.type, TtsDefinitionsType.notify_state_timeupdate) && event.currentTime >= 0) {
                this.lastTimeUpdateMs = event.currentTime;
            }
            emitNotifyNow(event.type, event.utteranceSnapshot);
        }
    }

    private void emitNotifyNow(String type, JSObject utterance) {
        if (this.notifyListeners == null) {
            return;
        }
        JSObject jsObject = new JSObject();
        jsObject.put("state", type);
        jsObject.put("utterance", utterance);
        this.notifyListeners.notifyListeners(TtsDefinitionsType.notify_event_name, jsObject);
    }

    private JSObject cloneJsObject(JSObject source) {
        if (source == null) {
            return null;
        }
        try {
            return new JSObject(source.toString());
        } catch (JSONException e) {
            return source;
        }
    }

    private void updateMetadata(String title, String coverUrl) {
        this.title = title;
        this.coverUrl = coverUrl;
        if (isServiceRunning()) {
            ttsAudioPlayerService.updateMetadata(title, coverUrl);
        }
    }

    public void pause() {
        if (isServiceRunning()) {
            ttsAudioPlayerService.pause();
        } else {
            notify(TtsDefinitionsType.notify_state_pause);
        }
    }

    public void resume() {
        if (shuttingDown) {
            return;
        }
        requestServiceThen(() -> {
            if (!shuttingDown && isServiceRunning()) {
                ttsAudioPlayerService.play();
            }
        });
    }

    public void Previous() {
        if (shuttingDown) {
            return;
        }
        requestServiceThen(this::playPrevious);
    }

    public void Next() {
        if (shuttingDown) {
            return;
        }
        requestServiceThen(this::playNext);
    }

    @Override
    public void requestPlayPreviousFromPlayer() {
        playPrevious();
    }

    @Override
    public void requestPlayNextFromPlayer() {
        playNext();
    }

    @Override
    public void onNotifyState(String stateType) {
        notify(stateType);
    }

    @Override
    public void onNotifyTimeUpdate(long currentPositionMs) {
        this.lastTimeUpdateMs = currentPositionMs;
        notifyTimeUpdate(currentPositionMs);
    }

    @Override
    public void setAppInForeground(boolean isForeground) {
        boolean wasInForeground = this.isAppInForeground;
        this.isAppInForeground = isForeground;
        if (!wasInForeground && isForeground) {
            flushPendingNotifiesInOrder();
        }
    }

    public void stop() {
        shutdownService();
        if (ttsFileHandler != null) {
            ttsFileHandler.resetTextAudios();
        }
        notify(TtsDefinitionsType.notify_state_stop);
        synchronized (playbackLock) {
            this.playingUtterance = null;
            this.playingUtteranceObj = null;
        }
    }

    @Override
    public void shutdown() {
        shutdownService();
    }

    /**
     * 先在 Binder 仍有效时停播并 stopSelf，再 unbind。
     */
    private void shutdownService() {
        shuttingDown = true;
        loadingRetryToken++;
        pendingWhenBound = null;
        TtsAudioPlayerService service = ttsAudioPlayerService;
        if (service != null) {
            service.shutdownPlayback();
        }
        unbindTtsAudioPlayerService();
    }

    public void dispose() {
        shutdownService();
        executorService.execute(() -> {
            if (ttsFileHandler != null) {
                ttsFileHandler.dispose();
            }
        });
    }

    public void unbindTtsAudioPlayerService() {
        if ((!serviceBound && !bindInFlight) || context == null) {
            serviceBound = false;
            bindInFlight = false;
            ttsAudioPlayerService = null;
            return;
        }
        try {
            if (ttsAudioPlayerService != null) {
                ttsAudioPlayerService.detachCallbacks();
            }
            context.unbindService(serviceConnection);
        } catch (Exception e) {
            Log.e(TAG, "unbindService failed", e);
        }
        serviceBound = false;
        bindInFlight = false;
        ttsAudioPlayerService = null;
    }

    @Override
    public void setNotifyListeners(INotifyListeners notifyListeners) {
        this.notifyListeners = notifyListeners;
    }

    @Override
    public void ttsProviderInitialize(PluginCall call) {
        String engineName = call.getString("engineName");
        String cacheDir = call.getString("cacheDir");
        JSObject options = call.getObject("ttsEngineOptions");

        //将options转换为TtsEngineOptions
        TtsEngineOptions ttsEngineOptions = GsonUtils.fromJson(options.toString(), new TypeToken<TtsEngineOptions>() {
        }.getType());
        cacheDir = getFilePath(cacheDir);
        this.ttsFileHandler.reset(engineName, cacheDir, ttsEngineOptions);

        JSObject result = new JSObject();
        result.put("available", true);
        call.resolve(result);
    }

    @Override
    public void ttsGetVoices(PluginCall call) {
        executorService.execute(() -> {
            JSObject result = new JSObject();
            JSArray voicesObj = new JSArray();
            try {
                List<TtsVoice> voices = this.ttsFileHandler.getVoices();
                voicesObj = new JSArray(GsonUtils.toJson(voices));
            } catch (JSONException e) {
            }
            result.put("voices", voicesObj);
            call.resolve(result);
        });
    }

    @Override
    public void ttsSetSettings(PluginCall call) {
        Float rate = call.getFloat("rate");
        Float volume = call.getFloat("volume");
        cachedRate = rate != null ? rate : 1.0f;
        cachedVolume = volume != null ? volume : 1.0f;
        if (isServiceRunning()) {
            ttsAudioPlayerService.setPlaybackSpeed(cachedRate);
            ttsAudioPlayerService.setVolume(cachedVolume);
        }
        call.resolve();
    }

    @Override
    public void ttsChangeProviderOptions(PluginCall call) {
        try {
            String engineName = call.getString("engineName");
            JSObject options = call.getObject("ttsEngineOptions");
            TtsEngineOptions ttsEngineOptions = GsonUtils.fromJson(options.toString(), new TypeToken<TtsEngineOptions>() {
            }.getType());
            this.ttsFileHandler.resetProviderOptions(engineName, ttsEngineOptions);
        } catch (Exception e) {

        }
        call.resolve();
    }

    @Override
    public void ttsPlayerSetMetaData(PluginCall call) {
        String title = call.getString("title");
        String coverUrl = getFilePath(call.getString("coverUrl"));
        updateMetadata(title, coverUrl);
        call.resolve();
    }

    @Override
    public void ttsPlayerStartPlay(PluginCall call) {
        String filePath = call.getString("filePath");
        String textId = call.getString("textId");
        if (filePath != null && textId != null) {
            filePath = getFilePath(filePath);
            ttsPlay(filePath, textId);
//            notify(TtsDefinitionsType.notify_state_start);
            call.resolve();
        } else {
            call.reject("Missing required parameters: filePath = " + filePath + ",textId = " + textId);
        }
    }

    @Override
    public void ttsPlayerAction(PluginCall call) {
        String action = call.getString("action");
        //"pause" | "resume" | "stop"
        if (Objects.equals(action, "play")) {

        } else if (Objects.equals(action, "pause")) {
            this.pause();
        } else if (Objects.equals(action, "resume")) {
            this.resume();
        } else if (Objects.equals(action, "stop")) {
            this.stop();
        }
        call.resolve();
    }

    @Override
    public void ttsPlayerGetState(PluginCall call) {
        JSObject result = new JSObject();
        result.put("speaking", isPlaying());
        result.put("paused", !isPlaying());
        call.resolve(result);
    }

    @Override
    public void ttsSynthesizeClip(PluginCall call) {
        String text = call.getString("text");
        String voiceName = call.getString("voiceName", "");
        String lang = call.getString("lang", "");
        if (text == null || text.trim().isEmpty()) {
            call.reject("Text is empty");
            return;
        }
        executorService.execute(() -> {
            byte[] audio = ttsFileHandler.synthesizeClip(text, voiceName, lang);
            if (audio == null || audio.length == 0) {
                call.reject("Could not synthesize audio");
                return;
            }
            JSObject result = new JSObject();
            result.put("audioBase64", Base64.encodeToString(audio, Base64.NO_WRAP));
            result.put("mimeType", "audio/mpeg");
            call.resolve(result);
        });
    }

    @Override
    public void resetTextAudios(PluginCall call) {
        stopPlaying();
        this.ttsFileHandler.resetTextAudios();
        call.resolve();
    }

    @Override
    public void ttsDispose(PluginCall call) {
        this.dispose();
        call.resolve();
    }

    @Override
    public void onAudioLoadedSuccess(Utterance utterance) {
        if (utterance != null && this.playingUtterance != null && Objects.equals(utterance.textId, this.playingUtterance.textId)) {
            Log.d(TAG, "onAudioLoadedSuccess textId=" + utterance.textId
                    + ", index=" + utterance.index
                    + ", hasAudioUrl=" + (utterance.audioUrl != null)
                    + ", isAppInForeground=" + isAppInForeground);
            if (utterance.audioUrl != null) {
                this.checkPlay(utterance);
            } else {
                mainHandler.post(this::playNext);
            }
        } else {
            Log.d(TAG, "onAudioLoadedSuccess ignored"
                    + ", utteranceNull=" + (utterance == null)
                    + ", playingUtteranceNull=" + (this.playingUtterance == null)
                    + ", loadedTextId=" + (utterance != null ? utterance.textId : "null")
                    + ", currentTextId=" + (this.playingUtterance != null ? this.playingUtterance.textId : "null"));
        }
    }

    @Override
    public void onAudioLoadedFail(Utterance utterance, String errorMsg) {
        if (utterance != null && this.playingUtterance != null && Objects.equals(this.playingUtterance.textId, utterance.textId)) {
            Log.w(TAG, "onAudioLoadedFail textId=" + utterance.textId
                    + ", index=" + utterance.index
                    + ", errorMsg=" + (errorMsg != null ? errorMsg : "unknown")
                    + ", isAppInForeground=" + isAppInForeground
                    + ", action=playNext");
            mainHandler.post(this::playNext);
        } else {
            Log.w(TAG, "onAudioLoadedFail ignored"
                    + ", utteranceNull=" + (utterance == null)
                    + ", playingUtteranceNull=" + (this.playingUtterance == null)
                    + ", failedTextId=" + (utterance != null ? utterance.textId : "null")
                    + ", currentTextId=" + (this.playingUtterance != null ? this.playingUtterance.textId : "null")
                    + ", errorMsg=" + (errorMsg != null ? errorMsg : "unknown"));
        }
    }

    private String getFilePath(String filePath) {
        if (filePath != null && filePath.startsWith("file://")) {
            filePath = filePath.substring(7);
        }
        return filePath;
    }
}