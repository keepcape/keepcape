package com.keepcape.plugin.capacitor.tts;

import android.content.Context;
import android.util.Log;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.keepcape.plugin.capacitor.tts.entity.TtsAudioResult;
import com.keepcape.plugin.capacitor.tts.entity.TtsChunk;
import com.keepcape.plugin.capacitor.tts.entity.TtsEngineOptions;
import com.keepcape.plugin.capacitor.tts.entity.TtsVoice;
import com.keepcape.plugin.capacitor.tts.entity.VoiceSettings;
import com.keepcape.plugin.capacitor.utils.GsonUtils;

import java.io.ByteArrayOutputStream;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.io.IOException;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;

import javax.net.ssl.SSLException;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.ByteString;

/**
 * Edge TTS音频提供者
 */
public class EdgeTtsAudioProvider implements ITtsAudioProvider {
    private static final String TAG = "EdgeTtsAudioProvider";
    private static final String EDGE_TTS_ENGINE_NAME = "edge";

    private static final String CHROMIUM_FULL_VERSION = "155.0.4283.45";
    private static final String CHROMIUM_MAJOR_VERSION = CHROMIUM_FULL_VERSION.split("\\.")[0];
    private static final String TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
    private static final String VOICES_URL = "https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/voices/list?trustedclienttoken=" + TRUSTED_CLIENT_TOKEN;

    /**
     * 合成端点，按尝试顺序排列。
     * 旧主机配 v2 令牌可以握手。新主机常返回 200 而不升级 WebSocket，只作回退。
     * 声音列表仍走旧域名。
     */
    private static final class SynthEndpoint {
        final String host;
        final String url;
        final boolean subscriptionKey;

        SynthEndpoint(String host, String url, boolean subscriptionKey) {
            this.host = host;
            this.url = url;
            this.subscriptionKey = subscriptionKey;
        }
    }

    private static final SynthEndpoint[] SYNTH_ENDPOINTS = new SynthEndpoint[]{
            new SynthEndpoint(
                    "speech.platform.bing.com",
                    "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1",
                    false),
            new SynthEndpoint(
                    "api.msedgeservices.com",
                    "wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1",
                    true),
    };

//    private static final String OUTPUT_FORMAT = "webm-24khz-16bit-mono-opus";
     private static final String OUTPUT_FORMAT = "audio-24khz-48kbitrate-mono-mp3";
    private static final String DEFAULT_USER_AGENT =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/"
                    + CHROMIUM_MAJOR_VERSION + ".0.0.0 Safari/537.36 Edg/"
                    + CHROMIUM_MAJOR_VERSION + ".0.0.0";
    private static final String DEFAULT_VOICE = "en-US-AvaMultilingualNeural";
    private static final String DEFAULT_LANG = "en-US";
    private static final int MAX_RETRIES = 2;
    private static final long BASE_RETRY_DELAY_MS = 1000L;
    private static final long MAX_RETRY_DELAY_MS = 4000L;
    /** 单次建立 WebSocket（含握手与首帧 config）的最长等待 */
    private static final long CONNECT_TIMEOUT_SEC = 90L;

    private final Context context;

    private final OkHttpClient httpClient;
    private TtsEngineOptions currentOptions;

    private final Object connectMonitor = new Object();
    /** 递增世代：超时/重试/dispose 后旧连接的 onOpen/onFailure 不得覆盖新状态 */
    private long connectEpoch = 0L;
    /** dispose 后禁止新连与发送 */
    private volatile boolean disposed = false;
    private WebSocket webSocket;
    /** 当前进行中的 connect Future（单飞：并发 getAudio 共用一个） */
    private CompletableFuture<Boolean> connectInFlight;
    private final Map<String, CompletableFuture<AudioWithChunks>> audioCallbacks = new ConcurrentHashMap<>();
    private final Map<String, ByteArrayOutputStream> streams = new ConcurrentHashMap<>();
    private final Map<String, List<TtsChunk>> chunks = new ConcurrentHashMap<>();
    private List<TtsVoice> cachedVoices;

    /** 音频与 chunks 的包装类，用于在 turn.end 时原子传递 */
    private static class AudioWithChunks {
        final byte[] audio;
        final List<TtsChunk> chunks;

        AudioWithChunks(byte[] audio, List<TtsChunk> chunks) {
            this.audio = audio;
            this.chunks = chunks != null ? chunks : new ArrayList<>();
        }
    }

    /** 连接断开时 reject 所有 pending 的 TTS 请求，避免 Promise 永久挂起 */
    private void rejectPendingRequests(Throwable error) {
        for (Map.Entry<String, CompletableFuture<AudioWithChunks>> entry : audioCallbacks.entrySet()) {
            String key = entry.getKey();
            CompletableFuture<AudioWithChunks> cb = entry.getValue();
            audioCallbacks.remove(key);
            streams.remove(key);
            chunks.remove(key);
            if (!cb.isDone()) {
                cb.completeExceptionally(error != null ? error : new Exception("WebSocket connection closed"));
            }
        }
    }

    public EdgeTtsAudioProvider(Context context, TtsEngineOptions currentOptions) {
        this.context = context;
        this.httpClient = new OkHttpClient.Builder()
                .pingInterval(30, TimeUnit.SECONDS) // 设置心跳
                .connectTimeout(120, TimeUnit.SECONDS)
                .readTimeout(120, TimeUnit.SECONDS)
                .retryOnConnectionFailure(true)
                .build();
//        this.currentOptions = new TtsEngineOptions(EDGE_TTS_ENGINE_NAME, "Edge TTS", false);
        this.currentOptions = currentOptions;
    }

    @Override
    public void resetProviderOptions(TtsEngineOptions ttsEngineOptions) {
        this.currentOptions = ttsEngineOptions;
    }

    @Override
    public CompletableFuture<TtsAudioResult> getAudio(String finalText) {
        VoiceSettings voiceSettings;
        if (this.currentOptions != null && this.currentOptions.voiceSettings != null) {
            voiceSettings = this.currentOptions.voiceSettings;
        } else {
            voiceSettings = new VoiceSettings();
        }
        return getAudio(finalText, voiceSettings.voiceName, voiceSettings.lang);
    }

    /**
     * 用传入音色合成，不修改 currentOptions。
     */
    public CompletableFuture<TtsAudioResult> getAudio(String finalText, String requestedVoice, String requestedLang) {
        return CompletableFuture.supplyAsync(() -> {
            if (finalText == null || finalText.isEmpty()) {
                TtsAudioResult empty = new TtsAudioResult();
                empty.success = false;
                empty.description = "Text is null or empty";
                return empty;
            }
            // 转义HTML特殊字符
            String text = finalText.replace("&", "&amp;")
                    .replace("<", "&lt;")
                    .replace(">", "&gt;");

            String voiceName = requestedVoice;
            String lang = requestedLang;
            // voice/lang 默认值：为空时从 getVoices 按设备语言匹配
            if (voiceName == null || voiceName.isEmpty()) {
                List<TtsVoice> voices = getVoices();
                String deviceLang = Locale.getDefault().toLanguageTag().replace("_", "-");
                TtsVoice matched = null;
                for (TtsVoice v : voices) {
                    if (v.lang != null && v.lang.equalsIgnoreCase(deviceLang)) {
                        matched = v;
                        break;
                    }
                }
                voiceName = matched != null ? matched.name : DEFAULT_VOICE;
                lang = matched != null ? matched.lang : DEFAULT_LANG;
            }
            if (lang == null || lang.isEmpty()) {
                lang = DEFAULT_LANG;
            }

            String ssml = getSSMLTemplate(text, voiceName, lang);

            for (int attempt = 0; attempt < MAX_RETRIES; attempt++) {
                try {
                    if (disposed) {
                        TtsAudioResult disposedResult = new TtsAudioResult();
                        disposedResult.success = false;
                        disposedResult.description = "Provider disposed";
                        return disposedResult;
                    }

                    if (!awaitConnected()) {
                        TtsAudioResult result = new TtsAudioResult();
                        result.success = false;
                        result.description = "Failed to connect to WebSocket (timeout or handshake failed)";
                        if (attempt < MAX_RETRIES - 1 && !disposed) {
                            invalidateConnectionForRetry();
                            sleepBeforeRetry(attempt);
                            continue;
                        }
                        return result;
                    }

                    CompletableFuture<AudioWithChunks> audioFuture = new CompletableFuture<>();
                    String requestId = getRequestId();
                    audioCallbacks.put(requestId, audioFuture);

                    streams.put(requestId, new ByteArrayOutputStream());
                    chunks.put(requestId, new ArrayList<>());
                    if (!sendRawSSMLRequest(ssml, requestId)) {
                        cleanupRequest(requestId);
                        throw new IOException("WebSocket not ready or send failed");
                    }

                    AudioWithChunks data;
                    try {
                        data = audioFuture.get(60, TimeUnit.SECONDS);
                    } finally {
                        cleanupRequest(requestId);
                    }

                    TtsAudioResult result = new TtsAudioResult();
                    if (data != null && data.audio != null && data.audio.length > 0) {
                        result.success = true;
                        result.audio = data.audio;
                        result.chunks = data.chunks;
                    } else {
                        result.success = false;
                        result.description = "Unknown error";
                    }
                    return result;
                } catch (Exception e) {
                    Log.e(TAG, "getAudio failed (attempt " + (attempt + 1) + ")", e);
                    Throwable root = unwrapExecutionException(e);
                    if (isRecoverableConnectionError(root) && attempt < MAX_RETRIES - 1 && !disposed) {
                        invalidateConnectionForRetry();
                        sleepBeforeRetry(attempt);
                    } else {
                        TtsAudioResult result = new TtsAudioResult();
                        result.success = false;
                        result.description = root.getMessage() != null ? root.getMessage() : "Unknown error";
                        return result;
                    }
                }
            }

            TtsAudioResult result = new TtsAudioResult();
            result.success = false;
            result.description = "Unknown error";
            return result;
        });
    }

    @Override
    public List<TtsVoice> getVoices() {
        if (cachedVoices != null && !cachedVoices.isEmpty()) {
            return cachedVoices;
        }

        try {
            String secMsGec = generateSecMsGec().join();
            String finalUrl = VOICES_URL + "&Sec-MS-GEC=" + secMsGec + "&Sec-MS-GEC-Version=2-" + CHROMIUM_FULL_VERSION;

            Request request = new Request.Builder()
                    .url(finalUrl)
                    .build();

            try (Response response = httpClient.newCall(request).execute()) {
                if (response.isSuccessful() && response.body() != null) {
                    String json = response.body().string();
                    JsonArray voicesArray = GsonUtils.fromJson(json, JsonArray.class);
                    List<TtsVoice> voices = new ArrayList<>();
                    for (JsonElement element : voicesArray) {
                        JsonObject voiceObj = element.getAsJsonObject();
                        TtsVoice voice = new TtsVoice();
                        String shortName = voiceObj.get("ShortName").getAsString();
                        String friendlyName = voiceObj.has("FriendlyName") ? voiceObj.get("FriendlyName").getAsString() : "";
                        voice.name = shortName;
                        voice.lang = voiceObj.get("Locale").getAsString();
                        voice.voiceURI = "";
                        voice.isDefault = false;
                        // displayName: 取 ShortName 最后一段，去除 "Neural"
                        String[] shortNameArr = shortName.split("-");
                        String displayName = shortNameArr.length > 0
                                ? (shortNameArr[shortNameArr.length - 1].trim().replace("Neural", ""))
                                : shortName;
                        voice.displayName = displayName;
                        // localeName: 取 FriendlyName 最后一段（区域名）
                        String localeName = "";
                        if (!friendlyName.isEmpty()) {
                            String[] arr = friendlyName.split("-");
                            if (arr.length > 1) {
                                localeName = arr[arr.length - 1].trim();
                            }
                        }
                        voice.localeName = localeName.isEmpty() ? null : localeName;
                        voice.gender = voiceObj.has("Gender") ? voiceObj.get("Gender").getAsString() : null;
                        voices.add(voice);
                    }
                    cachedVoices = voices;
                    return voices;
                }
            }
        } catch (Exception e) {
            Log.e(TAG, "getVoices failed", e);
        }

        return new ArrayList<>();
    }

    @Override
    public CompletableFuture<Void> dispose() {
        return CompletableFuture.runAsync(() -> {
            WebSocket wsToClose;
            synchronized (connectMonitor) {
                disposed = true;
                connectEpoch++;
                connectInFlight = null;
                wsToClose = webSocket;
                webSocket = null;
            }
            if (wsToClose != null) {
                try {
                    wsToClose.close(1000, "Normal closure");
                } catch (Exception e) {
                    Log.e(TAG, "Error closing WebSocket", e);
                }
            }
            rejectPendingRequests(new Exception("Provider disposed"));
            streams.clear();
            audioCallbacks.clear();
            chunks.clear();
        });
    }

    private static Throwable unwrapExecutionException(Throwable e) {
        Throwable cur = e;
        while (cur instanceof ExecutionException && cur.getCause() != null) {
            cur = cur.getCause();
        }
        return cur;
    }

    private static boolean isRecoverableConnectionError(Throwable e) {
        Throwable cur = e;
        while (cur != null) {
            if (cur instanceof TimeoutException) {
                return true;
            }
            if (cur instanceof SocketTimeoutException) {
                return true;
            }
            if (cur instanceof IOException) {
                return true;
            }
            if (cur instanceof SSLException) {
                return true;
            }
            if (cur instanceof UnknownHostException) {
                return true;
            }
            String m = cur.getMessage();
            if (m != null && (m.contains("WebSocket") || m.contains("connection") || m.contains("timeout"))) {
                return true;
            }
            cur = cur.getCause();
        }
        return false;
    }

    /** 等待当前单飞连接完成；含超时，避免永不返回 */
    private boolean awaitConnected() {
        CompletableFuture<Boolean> conn;
        synchronized (connectMonitor) {
            if (disposed) {
                return false;
            }
            if (webSocket != null) {
                return true;
            }
            conn = obtainConnectFutureLocked();
        }
        try {
            Boolean ok = conn.get(CONNECT_TIMEOUT_SEC, TimeUnit.SECONDS);
            if (!Boolean.TRUE.equals(ok)) {
                return false;
            }
            synchronized (connectMonitor) {
                return webSocket != null && !disposed;
            }
        } catch (TimeoutException e) {
            Log.e(TAG, "WebSocket connect timeout", e);
            invalidateConnectionForRetry();
            return false;
        } catch (Exception e) {
            Log.e(TAG, "WebSocket connect wait failed", e);
            return false;
        }
    }

    /**
     * 必须在 connectMonitor 内调用：若已有进行中的连接则复用，否则启动新连接。
     */
    private CompletableFuture<Boolean> obtainConnectFutureLocked() {
        if (disposed) {
            return CompletableFuture.completedFuture(false);
        }
        if (webSocket != null) {
            return CompletableFuture.completedFuture(true);
        }
        if (connectInFlight != null) {
            return connectInFlight;
        }
        connectEpoch++;
        final long myEpoch = connectEpoch;
        CompletableFuture<Boolean> result = new CompletableFuture<>();
        connectInFlight = result;
        startConnectAsync(result, myEpoch, 0);
        return result;
    }

    private void safeCompleteConnect(CompletableFuture<Boolean> attempt, boolean success) {
        if (attempt.complete(success)) {
            synchronized (connectMonitor) {
                if (connectInFlight == attempt) {
                    connectInFlight = null;
                }
            }
        }
    }

    /** 重试或超时：使旧握手失效并关闭当前 socket */
    private void invalidateConnectionForRetry() {
        synchronized (connectMonitor) {
            connectEpoch++;
            connectInFlight = null;
        }
        resetWebSocketConnection("Retry or timeout");
    }

    private void resetWebSocketConnection(String reason) {
        WebSocket ws;
        synchronized (connectMonitor) {
            ws = webSocket;
            webSocket = null;
        }
        if (ws != null) {
            try {
                ws.close(1000, reason != null ? reason : "reset");
            } catch (Exception ignored) {
            }
        }
    }

    private void startConnectAsync(CompletableFuture<Boolean> result, final long myEpoch, final int endpointIndex) {
        if (endpointIndex < 0 || endpointIndex >= SYNTH_ENDPOINTS.length) {
            safeCompleteConnect(result, false);
            return;
        }
        final SynthEndpoint endpoint = SYNTH_ENDPOINTS[endpointIndex];
        generateSecMsGec().thenAccept(secMsGec -> {
            boolean aborted;
            synchronized (connectMonitor) {
                aborted = disposed || myEpoch != connectEpoch || result.isDone();
            }
            if (aborted) {
                if (!result.isDone()) {
                    safeCompleteConnect(result, false);
                }
                return;
            }
            if (secMsGec == null || secMsGec.isEmpty()) {
                Log.e(TAG, "SecMsGec empty, abort connect");
                safeCompleteConnect(result, false);
                return;
            }
            final AtomicBoolean handshakeOpened = new AtomicBoolean(false);
            final AtomicBoolean handshakeSettled = new AtomicBoolean(false);
            try {
                String finalUrl = buildSynthUrl(endpoint, secMsGec);

                String userAgent = (currentOptions != null && currentOptions.edgeTtsUserAgent != null && !currentOptions.edgeTtsUserAgent.isEmpty())
                        ? currentOptions.edgeTtsUserAgent : DEFAULT_USER_AGENT;
                Request request = new Request.Builder()
                        .addHeader("User-Agent", userAgent)
                        .url(finalUrl)
                        .build();

                final String configMessage = "X-Timestamp:" + browserDateToString() + "\r\n" +
                        "Content-Type:application/json; charset=utf-8\r\n" +
                        "Path:speech.config\r\n\r\n" +
                        "{\n" +
                        "    \"context\": {\n" +
                        "        \"synthesis\": {\n" +
                        "            \"audio\": {\n" +
                        "                \"metadataoptions\": {\n" +
                        "                    \"sentenceBoundaryEnabled\": \"true\",\n" +
                        "                    \"wordBoundaryEnabled\": \"true\"\n" +
                        "                },\n" +
                        "                \"outputFormat\": \"" + OUTPUT_FORMAT + "\"\n" +
                        "            }\n" +
                        "        }\n" +
                        "    }\n" +
                        "}\n";

                Log.d(TAG, "Connecting Edge TTS via " + endpoint.host);
                httpClient.newWebSocket(request, new WebSocketListener() {
                    @Override
                    public void onOpen(WebSocket ws, Response response) {
                        handshakeOpened.set(true);
                        Log.d(TAG, "WebSocket opened via " + endpoint.host);
                        synchronized (connectMonitor) {
                            if (disposed || myEpoch != connectEpoch) {
                                try {
                                    ws.close(1000, "stale attempt");
                                } catch (Exception ignored) {
                                }
                                safeCompleteConnect(result, false);
                                return;
                            }
                        }
                        try {
                            if (!ws.send(configMessage)) {
                                Log.e(TAG, "Failed to send speech.config");
                                safeCompleteConnect(result, false);
                                return;
                            }
                        } catch (Exception e) {
                            Log.e(TAG, "Error sending speech.config", e);
                            safeCompleteConnect(result, false);
                            return;
                        }
                        synchronized (connectMonitor) {
                            if (disposed || myEpoch != connectEpoch) {
                                try {
                                    ws.close(1000, "stale attempt");
                                } catch (Exception ignored) {
                                }
                            } else {
                                EdgeTtsAudioProvider.this.webSocket = ws;
                            }
                        }
                        if (disposed || myEpoch != connectEpoch) {
                            synchronized (connectMonitor) {
                                if (EdgeTtsAudioProvider.this.webSocket == ws) {
                                    EdgeTtsAudioProvider.this.webSocket = null;
                                }
                            }
                            safeCompleteConnect(result, false);
                        } else {
                            safeCompleteConnect(result, true);
                        }
                    }

                    @Override
                    public void onMessage(WebSocket ws, ByteString bytes) {
                        handleBinaryMessage(bytes.toByteArray());
                    }

                    @Override
                    public void onMessage(WebSocket ws, String text) {
                        handleTextMessage(text);
                    }

                    @Override
                    public void onClosing(WebSocket ws, int code, String reason) {
                        Log.d(TAG, "WebSocket closing: " + code + " " + reason);
                    }

                    @Override
                    public void onClosed(WebSocket ws, int code, String reason) {
                        Log.d(TAG, "WebSocket closed: " + code + " " + reason);
                        finishHandshake(ws, new Exception("WebSocket connection closed"));
                    }

                    @Override
                    public void onFailure(WebSocket ws, Throwable t, Response response) {
                        int code = response != null ? response.code() : -1;
                        Log.e(TAG, "WebSocket failure host=" + endpoint.host + " code=" + code, t);
                        finishHandshake(ws, t);
                    }

                    /** 握手被拒才试下一个主机；已经 onOpen 的连接不再换主机。 */
                    private void finishHandshake(WebSocket ws, Throwable error) {
                        if (!handshakeSettled.compareAndSet(false, true)) {
                            return;
                        }
                        boolean opened = handshakeOpened.get();
                        synchronized (connectMonitor) {
                            if (EdgeTtsAudioProvider.this.webSocket == ws) {
                                EdgeTtsAudioProvider.this.webSocket = null;
                            }
                        }
                        if (opened) {
                            rejectPendingRequests(error != null ? error : new Exception("WebSocket connection closed"));
                            if (!result.isDone()) {
                                safeCompleteConnect(result, false);
                            }
                            return;
                        }
                        boolean tryNext;
                        synchronized (connectMonitor) {
                            tryNext = !disposed && myEpoch == connectEpoch && !result.isDone()
                                    && endpointIndex + 1 < SYNTH_ENDPOINTS.length;
                        }
                        if (tryNext) {
                            Log.w(TAG, "Handshake refused by " + endpoint.host + ", falling back");
                            startConnectAsync(result, myEpoch, endpointIndex + 1);
                            return;
                        }
                        if (error != null) {
                            rejectPendingRequests(error);
                        }
                        if (!result.isDone()) {
                            safeCompleteConnect(result, false);
                        }
                    }
                });
            } catch (Exception e) {
                Log.e(TAG, "Connect failed", e);
                boolean tryNext;
                synchronized (connectMonitor) {
                    tryNext = !disposed && myEpoch == connectEpoch && !result.isDone()
                            && endpointIndex + 1 < SYNTH_ENDPOINTS.length;
                }
                if (tryNext) {
                    Log.w(TAG, "Connect to " + endpoint.host + " failed, falling back");
                    startConnectAsync(result, myEpoch, endpointIndex + 1);
                } else if (!result.isDone()) {
                    safeCompleteConnect(result, false);
                }
            }
        });
    }

    private String buildSynthUrl(SynthEndpoint endpoint, String secMsGec) {
        StringBuilder url = new StringBuilder(endpoint.url);
        url.append("?TrustedClientToken=").append(TRUSTED_CLIENT_TOKEN);
        url.append("&Sec-MS-GEC=").append(secMsGec);
        url.append("&Sec-MS-GEC-Version=2-").append(CHROMIUM_FULL_VERSION);
        url.append("&ConnectionId=").append(getRequestId());
        if (endpoint.subscriptionKey) {
            url.append("&Ocp-Apim-Subscription-Key=").append(TRUSTED_CLIENT_TOKEN);
        }
        return url.toString();
    }

    private void handleTextMessage(String message) {
        String requestId = extractRequestId(message);
        
        // 处理 audio.metadata 消息 (WordBoundary/SentenceBoundary)
        if (message.contains("Path:audio.metadata")) {
            if (requestId != null) {
                try {
                    TtsChunk chunk = parseMetadata(message);
                    if (chunk != null) {
                        chunks.computeIfAbsent(requestId, k -> new ArrayList<>()).add(chunk);
                    }
                } catch (Exception e) {
                    Log.e(TAG, "Error parsing metadata", e);
                }
            }
        }
        
        // 处理 turn.end 消息（原子获取 audio 与 chunks，避免竞态）
        if (message.contains("Path:turn.end")) {
            if (requestId != null) {
                CompletableFuture<AudioWithChunks> callback = audioCallbacks.remove(requestId);
                ByteArrayOutputStream audioStream = streams.remove(requestId);
                List<TtsChunk> audioChunks = chunks.remove(requestId);
                if (audioStream != null && callback != null) {
                    callback.complete(new AudioWithChunks(audioStream.toByteArray(), audioChunks));
                } else if (callback != null) {
                    callback.completeExceptionally(new Exception("No audio data"));
                }
            }
        }
    }

    private void handleBinaryMessage(byte[] buffer) {
        try {
            if (buffer.length < 2) {
                return;
            }

            ByteBuffer byteBuffer = ByteBuffer.wrap(buffer).order(ByteOrder.BIG_ENDIAN);
            short headerLength = byteBuffer.getShort();

            if (buffer.length > headerLength + 2) {
                // 解析头部
                byte[] headerBytes = new byte[headerLength];
                System.arraycopy(buffer, 2, headerBytes, 0, headerLength);
                String headerString = new String(headerBytes, StandardCharsets.UTF_8);

                if (headerString.contains("Path:audio")) {
                    String requestId = extractRequestId(headerString);
                    if (requestId != null) {
                        // 提取音频数据
                        int audioDataLength = buffer.length - headerLength - 2;
                        byte[] audioData = new byte[audioDataLength];
                        System.arraycopy(buffer, 2 + headerLength, audioData, 0, audioDataLength);

                        ByteArrayOutputStream stream = streams.get(requestId);
                        if (stream != null) {
                            try {
                                stream.write(audioData);
                            } catch (Exception e) {
                                Log.e(TAG, "Error writing audio data", e);
                            }
                        }
                    }
                }
            }
        } catch (Exception e) {
            Log.e(TAG, "Error handling binary message", e);
        }
    }

    private String extractRequestId(String message) {
        int index = message.indexOf("X-RequestId:");
        if (index >= 0) {
            int start = index + "X-RequestId:".length();
            int end = message.indexOf("\r\n", start);
            if (end > start) {
                return message.substring(start, end).trim();
            }
        }
        return null;
    }

    /** @return false 表示当前无连接或 send 未入队成功 */
    private boolean sendRawSSMLRequest(String requestSSML, String requestId) {
        String request = "X-RequestId:" + requestId + "\r\n" +
                "Content-Type:application/ssml+xml\r\n" +
                "Path:ssml\r\n\r\n" +
                requestSSML.trim();

        WebSocket ws;
        synchronized (connectMonitor) {
            if (disposed) {
                return false;
            }
            ws = webSocket;
        }
        if (ws == null) {
            return false;
        }
        try {
            return ws.send(request);
        } catch (Exception e) {
            Log.e(TAG, "sendRawSSMLRequest", e);
            return false;
        }
    }

    private String getSSMLTemplate(String input, String voice, String lang) {
        String pitch = "+0Hz";
        double rate = 1.0;
        double volume = 100.0;

        return "<speak version=\"1.0\" xmlns=\"http://www.w3.org/2001/10/synthesis\" " +
                "xmlns:mstts=\"https://www.w3.org/2001/mstts\" xml:lang=\"" + lang + "\">\n" +
                "    <voice name=\"" + voice + "\">\n" +
                "        <prosody pitch=\"" + pitch + "\" rate=\"" + rate + "\" volume=\"" + volume + "\">\n" +
                "            " + input + "\n" +
                "        </prosody>\n" +
                "    </voice>\n" +
                "</speak>";
    }

    private String getRequestId() {
        return UUID.randomUUID().toString().replace("-", "");
    }

    private void cleanupRequest(String requestId) {
        if (requestId == null || requestId.isEmpty()) {
            return;
        }
        audioCallbacks.remove(requestId);
        streams.remove(requestId);
        chunks.remove(requestId);
    }

    private void sleepBeforeRetry(int attempt) {
        long delayMs = Math.min(BASE_RETRY_DELAY_MS << attempt, MAX_RETRY_DELAY_MS);
        try {
            Thread.sleep(delayMs);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            Log.w(TAG, "Retry sleep interrupted", e);
        }
    }

    private CompletableFuture<String> generateSecMsGec() {
        return CompletableFuture.supplyAsync(() -> {
            try {
                return SecMsGec.generateNow();
            } catch (Exception e) {
                Log.e(TAG, "generateSecMsGec failed", e);
                return "";
            }
        });
    }

    /**
     * 生成浏览器格式的日期字符串
     * 格式: "Sun, 15 Mar 2026 12:00:00 GMT+0000 (Coordinated Universal Time)"
     */
    private String browserDateToString() {
        SimpleDateFormat sdf = new SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("GMT"));
        return sdf.format(new Date()) + " GMT+0000 (Coordinated Universal Time)";
    }

    /**
     * 解析 audio.metadata 消息中的 WordBoundary/SentenceBoundary 数据
     */
    private TtsChunk parseMetadata(String message) {
        try {
            // 提取 JSON 数据部分 (在 \r\n\r\n 之后)
            int jsonStart = message.indexOf("\r\n\r\n");
            if (jsonStart < 0) {
                return null;
            }
            String jsonStr = message.substring(jsonStart + 4).trim();
            
            JsonObject json = GsonUtils.fromJson(jsonStr, JsonObject.class);
            if (json == null || !json.has("Metadata")) {
                return null;
            }
            
            JsonArray metadataArray = json.getAsJsonArray("Metadata");
            for (JsonElement element : metadataArray) {
                JsonObject metaObj = element.getAsJsonObject();
                String metaType = metaObj.get("Type").getAsString();
                
                if ("WordBoundary".equals(metaType) || "SentenceBoundary".equals(metaType)) {
                    JsonObject dataObj = metaObj.getAsJsonObject("Data");
                    long offset = dataObj.get("Offset").getAsLong();
                    long duration = dataObj.get("Duration").getAsLong();
                    
                    String text = "";
                    if (dataObj.has("text") && dataObj.getAsJsonObject("text").has("Text")) {
                        text = browserUnescape(dataObj.getAsJsonObject("text").get("Text").getAsString());
                    }
                    
                    return new TtsChunk(metaType, offset, duration, text);
                }
                
                if ("SessionEnd".equals(metaType)) {
                    continue;
                }
            }
        } catch (Exception e) {
            Log.e(TAG, "parseMetadata failed", e);
        }
        return null;
    }

    /**
     * 反转义 XML 实体
     */
    private String browserUnescape(String text) {
        if (text == null) {
            return "";
        }
        return text
                .replace("&quot;", "\"")
                .replace("&apos;", "'")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&amp;", "&"); // &amp; 放最后避免重复反转义
    }
}

