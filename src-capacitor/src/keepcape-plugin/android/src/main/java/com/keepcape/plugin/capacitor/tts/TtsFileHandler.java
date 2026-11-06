package com.keepcape.plugin.capacitor.tts;

import android.content.Context;
import android.util.Log;

import com.google.gson.reflect.TypeToken;
import com.keepcape.plugin.capacitor.tts.entity.TtsAudioResult;
import com.keepcape.plugin.capacitor.tts.entity.TtsEngineOptions;
import com.keepcape.plugin.capacitor.tts.entity.TtsVoice;
import com.keepcape.plugin.capacitor.tts.entity.Utterance;
import com.keepcape.plugin.capacitor.utils.GsonUtils;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

public class TtsFileHandler implements ITtsFileHandler {
    private static final String TAG = "TtsFileHandler";
    private static final int MAX_CONCURRENT_CACHE = 3; // 预加载文件数
    private static final long AUDIO_GENERATION_TIMEOUT_SECONDS = 180; // 音频生成超时时间
    private static final long CACHE_STALL_TIMEOUT_MS = 12000L; // 缓存任务无进展超时
//    private static final String FILE_EXTENSION = ".webm";
    private static final String FILE_EXTENSION = ".mp3";
    private ExecutorService executorService = Executors.newCachedThreadPool();
    private Context context;
    private ITtsAudioProvider audioProvider;
    private String cacheDir;
    private String textsFilePath;
    private List<Utterance> utterances = new ArrayList<>();
    private final Object utteranceLock = new Object();
    private final Object cachingLock = new Object();
    private final ConcurrentHashMap<String, String> loadedIndexFilePath = new ConcurrentHashMap<>();
    private volatile boolean isProcessing = false;
    private volatile boolean isStopCaching = false;
    private final IAudioLoadListener audioLoadListener;
    private volatile int currentStartIndex = 0;
    private final AtomicBoolean isCacheTaskRunning = new AtomicBoolean(false);
    private final AtomicBoolean hasPendingCacheRequest = new AtomicBoolean(false);
    private volatile Future<?> cacheTaskFuture;
    private volatile long lastCacheProgressAtMs = 0L;

    public TtsFileHandler(Context context, IAudioLoadListener audioLoadListener) {
        this.context = context;
        this.audioLoadListener = audioLoadListener;
    }

    @Override
    public void reset(String engineName, String cacheDir, TtsEngineOptions ttsEngineOptions) {
        this.cacheDir = cacheDir;

        // 确保缓存目录以分隔符结尾
        if (cacheDir != null && !cacheDir.isEmpty() && !cacheDir.endsWith(File.separator)) {
            this.cacheDir = cacheDir + File.separator;
        }

        // 暂时只有edge引擎
//        if(this.audioProvider == null || !Objects.equals(this.audioProvider.getName(), engineName)){
//
//        }else{
//
//        }
        if (this.audioProvider == null) {
            this.audioProvider = new EdgeTtsAudioProvider(this.context, ttsEngineOptions);
        }
    }

    @Override
    public void resetProviderOptions(String engineName, TtsEngineOptions ttsEngineOptions) {
        //暂时只有edge
//        if(this.audioProvider == null || !Objects.equals(this.audioProvider.getName(), engineName)){
//
//        }else{
//
//        }
        if (this.audioProvider != null) {
            this.audioProvider.resetProviderOptions(ttsEngineOptions);
        } else {
            Log.w(TAG, "Cannot reset provider options: audioProvider");
        }
    }

    @Override
    public Utterance getUtterance(String textsFilePath, String textId) {
        if (textsFilePath == null || textsFilePath.isEmpty()) {
            Log.w(TAG, "getUtterance: textsFilePath is null or empty");
            return null;
        }

        ensureTextsFilePath(textsFilePath);

        synchronized (utteranceLock) {
            if (utterances.isEmpty()) {
                Log.w(TAG, "getUtterance: utterances list is empty");
                return null;
            }

            Utterance item = null;
            // 线性搜索匹配的textId
            for (int i = 0; i < utterances.size(); i++) {
                Utterance utterance = utterances.get(i);
                if (utterance != null && Objects.equals(utterance.textId, textId)) {
                    item = utterance;
                    item.index = i;
                    break;
                }
            }

            // 如果没找到，返回第一个
            if (item == null) {
                item = utterances.get(0);
                if (item != null) {
                    item.index = 0;
                }
            }
            return item;
        }
    }

    @Override
    public Utterance getUtteranceByIndex(long index) {
        synchronized (utteranceLock) {
            if (utterances.isEmpty()) {
                Log.w(TAG, "getUtteranceByIndex: utterances list is empty");
                return null;
            }

            Utterance item = null;
            long thisIndex = index;

            // 处理边界情况：负数索引或超出范围返回 null
            if (index < 0) {
                return null;
            } else if (index >= utterances.size()) {
                return null;
            }

            if (thisIndex < utterances.size()) {
                item = utterances.get((int) thisIndex);
                if (item != null) {
                    item.index = thisIndex;
                }
            }
            return item;
        }
    }

    @Override
    public List<TtsVoice> getVoices() {
        if (this.audioProvider != null) {
            return this.audioProvider.getVoices();
        }
        Log.w(TAG, "getVoices: audioProvider is null");
        return Collections.emptyList();
    }

    @Override
    public byte[] synthesizeClip(String text, String voiceName, String lang) {
        if (!(audioProvider instanceof EdgeTtsAudioProvider)) {
            Log.e(TAG, "synthesizeClip: audioProvider is not ready");
            return null;
        }
        if (text == null || text.isEmpty()) {
            return null;
        }
        try {
            TtsAudioResult result = ((EdgeTtsAudioProvider) audioProvider)
                    .getAudio(text, voiceName, lang)
                    .get(AUDIO_GENERATION_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            if (result != null && result.success && result.audio != null && result.audio.length > 0) {
                return result.audio;
            }
            Log.w(TAG, "synthesizeClip failed: " + (result != null ? result.description : "null"));
        } catch (Exception e) {
            Log.e(TAG, "synthesizeClip failed", e);
        }
        return null;
    }

    @Override
    public void removeFile(String filePath) {
        if (filePath == null || filePath.isEmpty()) {
            Log.w(TAG, "removeFile: filePath is null or empty");
            return;
        }

        executorService.execute(() -> {
            try {
                File file = new File(filePath);
                if (file.exists()) {
                    boolean deleted = file.delete();
                    if (deleted) {
                        Log.d(TAG, "File deleted: " + filePath);
                    } else {
                        Log.w(TAG, "Failed to delete file: " + filePath);
                    }
                } else {
                    Log.d(TAG, "File does not exist: " + filePath);
                }
            } catch (Exception e) {
                Log.e(TAG, "Error removing file: " + filePath, e);
            }
        });
    }

    @Override
    public void resetTextAudios() {
        Future<?> taskToCancel;
        synchronized (cachingLock) {
            isStopCaching = true;
            isProcessing = false;
            hasPendingCacheRequest.set(false);
            taskToCancel = cacheTaskFuture;
            cacheTaskFuture = null;
        }
        if (taskToCancel != null) {
            taskToCancel.cancel(true);
        }
        if (!loadedIndexFilePath.isEmpty()) {
            try {
                int deletedCount = 0;
                for (Map.Entry<String, String> entry : loadedIndexFilePath.entrySet()) {
                    String filePath = entry.getValue();
                    if (filePath != null) {
                        File file = new File(filePath);
                        if (file.exists() && file.delete()) {
                            deletedCount++;
                        }
                    }
                }
                loadedIndexFilePath.clear();
                Log.d(TAG, "resetTextAudios: deleted " + deletedCount + " audio files");
            } catch (Exception e) {
                Log.e(TAG, "Error resetting text audios", e);
            }
        }
    }

    @Override
    public void dispose() {
        Log.d(TAG, "dispose: starting cleanup");

        // 停止缓存操作
        Future<?> taskToCancel;
        synchronized (cachingLock) {
            isStopCaching = true;
            isProcessing = false;
            hasPendingCacheRequest.set(false);
            taskToCancel = cacheTaskFuture;
            cacheTaskFuture = null;
        }
        if (taskToCancel != null) {
            taskToCancel.cancel(true);
        }

        // 清理缓存
        clearCacheAudio();

        // 清理资源
        synchronized (utteranceLock) {
            utterances.clear();
        }
        loadedIndexFilePath.clear();
        Log.d(TAG, "dispose: cleanup completed");
    }

    private void ensureTextsFilePath(String textsFilePath) {
        if (textsFilePath == null || textsFilePath.isEmpty()) {
            Log.w(TAG, "ensureTextsFilePath: textsFilePath is null or empty");
            return;
        }

        // 如果文件路径相同且已有数据，则不需要重新加载
        if (Objects.equals(textsFilePath, this.textsFilePath) && !this.utterances.isEmpty()) {
            return;
        }

        // 如果文件路径发生变化，清理旧的缓存
        if (this.textsFilePath != null && !Objects.equals(textsFilePath, this.textsFilePath)) {
            Log.d(TAG, "Texts file path changed from " + this.textsFilePath + " to " + textsFilePath);
            // 清理旧的文本文件（如果需要）
            File oldFile = new File(this.textsFilePath);
            if (oldFile.exists() && oldFile.isFile()) {
                boolean deleted = oldFile.delete();
                if (deleted) {
                    Log.d(TAG, "Deleted old texts file: " + this.textsFilePath);
                }
            }
        }

        this.textsFilePath = textsFilePath;
        clearCacheAudio();

        // 加载新的utterances
        loadUtterancesFromFile(textsFilePath);
    }

    private void clearCacheAudio() {
        synchronized (utteranceLock) {
            this.utterances.clear();
        }
        // 直接调用 resetTextAudios，避免通过 executorService 执行导致潜在的竞态条件
        resetTextAudios();
    }

    /**
     * 从JSON文件加载utterances列表
     */
    private void loadUtterancesFromFile(String jsonFilePath) {
        File jsonFile = new File(jsonFilePath);
        if (!jsonFile.exists() || !jsonFile.isFile()) {
            Log.e(TAG, "JSON file does not exist or is not a file: " + jsonFilePath);
            return;
        }

        // 使用 try-with-resources 自动关闭文件流
        try (FileInputStream fis = new FileInputStream(jsonFile)) {
            long fileLength = jsonFile.length();
            if (fileLength <= 0) {
                Log.w(TAG, "JSON file is empty: " + jsonFilePath);
                return;
            }

            if (fileLength > Integer.MAX_VALUE) {
                Log.e(TAG, "JSON file is too large: " + fileLength);
                return;
            }

            byte[] buffer = new byte[(int) fileLength];
            int bytesRead = fis.read(buffer);
            if (bytesRead != fileLength) {
                Log.w(TAG, "Expected to read " + fileLength + " bytes, but read " + bytesRead);
            }

            String jsonString = new String(buffer, 0, bytesRead, StandardCharsets.UTF_8);
            if (jsonString.isEmpty()) {
                Log.w(TAG, "JSON string is empty after reading file");
                return;
            }

            List<Utterance> utterances = GsonUtils.fromJson(jsonString, new TypeToken<List<Utterance>>() {
            }.getType());

            if (utterances != null && !utterances.isEmpty()) {
                synchronized (utteranceLock) {
                    this.utterances = Collections.synchronizedList(utterances);
                    // 标记最后一个utterance
                    Utterance lastUtterance = this.utterances.get(this.utterances.size() - 1);
                    if (lastUtterance != null) {
                        lastUtterance.isLast = true;
                    }
                }
                Log.d(TAG, "Loaded " + utterances.size() + " utterances from file: " + jsonFilePath);
            } else {
                Log.w(TAG, "No utterances loaded from file: " + jsonFilePath);
            }
        } catch (IOException e) {
            Log.e(TAG, "IO error loading utterances from file: " + jsonFilePath, e);
        } catch (Exception e) {
            Log.e(TAG, "Error loading utterances from file: " + jsonFilePath, e);
        }
    }

    /**
     * 开始异步缓存音频
     */
    @Override
    public void startCachingAudio(long index) {
        int utterancesSize;
        synchronized (utteranceLock) {
            if (utterances.isEmpty()) {
                return;
            }
            utterancesSize = utterances.size();
            if (index < 0 || index >= utterancesSize) {
                Log.w(TAG, "startCachingAudio: invalid index " + index + ", utterances size: " + utterancesSize);
                return;
            }
        }

        if (loadedIndexFilePath.size() >= utterancesSize) {
            Log.d(TAG, "startCachingAudio: all audio files already loaded");
            return;
        }

        currentStartIndex = (int) index;
        hasPendingCacheRequest.set(true);
        lastCacheProgressAtMs = System.currentTimeMillis();
        synchronized (cachingLock) {
            isStopCaching = false;
        }

        if (!isCacheTaskRunning.compareAndSet(false, true)) {
            long now = System.currentTimeMillis();
            long stallMs = now - lastCacheProgressAtMs;
            if (stallMs > CACHE_STALL_TIMEOUT_MS) {
                Log.w(TAG, "startCachingAudio: detect stalled cache task, stallMs=" + stallMs
                        + ", restart from index=" + currentStartIndex);
                Future<?> staleTask = cacheTaskFuture;
                synchronized (cachingLock) {
                    isStopCaching = true;
                    isProcessing = false;
                    cacheTaskFuture = null;
                }
                if (staleTask != null) {
                    staleTask.cancel(true);
                }
                isCacheTaskRunning.set(false);
                synchronized (cachingLock) {
                    isStopCaching = false;
                }
                cacheTaskFuture = executorService.submit(this::runCachingTask);
                isCacheTaskRunning.set(true);
                return;
            }
            Log.d(TAG, "startCachingAudio: reuse running cache task, update start index to " + index);
            return;
        }

        Log.d(TAG, "startCachingAudio: create cache task, start index " + index);
        cacheTaskFuture = executorService.submit(this::runCachingTask);
    }

    private void runCachingTask() {
        try {
            while (true) {
                synchronized (cachingLock) {
                    if (isStopCaching) {
                        break;
                    }
                    isProcessing = true;
                }

                hasPendingCacheRequest.set(false);
                runCachingLoop();

                if (isStopCaching) {
                    break;
                }

                if (!hasPendingCacheRequest.get()) {
                    break;
                }

                if (!hasRemainingCacheAudio()) {
                    break;
                }

                Log.d(TAG, "runCachingTask: pending request detected, continue next round");
            }
        } catch (Exception e) {
            Log.e(TAG, "Error in runCachingTask", e);
        } finally {
            synchronized (cachingLock) {
                isProcessing = false;
                cacheTaskFuture = null;
            }
            isCacheTaskRunning.set(false);
            Log.d(TAG, "runCachingTask: stopped");

            if (!isStopCaching && hasPendingCacheRequest.get() && hasRemainingCacheAudio()) {
                Log.d(TAG, "runCachingTask: restart for pending request");
                startCachingAudio(currentStartIndex);
            }
        }
    }

    private void runCachingLoop() {
        int startIndex = this.currentStartIndex;
        int cacheIndex = startIndex;
        int maxCacheIndex = cacheIndex + MAX_CONCURRENT_CACHE;
        Log.d(TAG, "runCachingLoop startIndex=" + startIndex + ", maxCacheIndex=" + maxCacheIndex);

        while (!isStopCaching) {
            if (startIndex != currentStartIndex) {
                startIndex = this.currentStartIndex;
                cacheIndex = startIndex;
                maxCacheIndex = cacheIndex + MAX_CONCURRENT_CACHE;
            }

            Log.d(TAG, "startCachingAudio：isProcessing - cacheIndex：" + cacheIndex);
            Utterance tempUtterance = null;

            synchronized (utteranceLock) {
                int currentSize = utterances.size();
                if (cacheIndex < 0 || cacheIndex >= currentSize || cacheIndex >= maxCacheIndex) {
                    break;
                }

                Utterance utterance = utterances.get(cacheIndex);
                if (utterance == null) {
                    cacheIndex++;
                    continue;
                }
                tempUtterance = utterance.deepCopy();
                tempUtterance.audioUrl = getAudioFilePath(utterance.textId);
            }

            if (tempUtterance.audioUrl == null) {
                Log.w(TAG, "startCachingAudio: audioUrl is null for textId: " + tempUtterance.textId);
                cacheIndex++;
                continue;
            }

            File audioFile = new File(tempUtterance.audioUrl);
            String indexKey = String.valueOf(cacheIndex);
            boolean needsGeneration = loadedIndexFilePath.get(indexKey) == null || !audioFile.exists();
            Log.d(TAG, "runCachingLoop target index=" + cacheIndex
                    + ", textId=" + tempUtterance.textId
                    + ", needsGeneration=" + needsGeneration
                    + ", fileExists=" + audioFile.exists()
                    + ", fileLength=" + (audioFile.exists() ? audioFile.length() : 0));

            String audioUrl = tempUtterance.audioUrl;
            if (needsGeneration && tempUtterance.text != null && !tempUtterance.text.isEmpty()) {
                tempUtterance.index = cacheIndex;
                tempUtterance.audioUrl = null;
                generateAndSaveAudio(tempUtterance, audioUrl);

                File generatedFile = new File(audioUrl);
                boolean hasValidGeneratedAudio = tempUtterance.audioUrl != null
                        && generatedFile.exists()
                        && generatedFile.length() > 0;
                if (hasValidGeneratedAudio) {
                    synchronized (utteranceLock) {
                        if (cacheIndex < utterances.size()) {
                            Utterance original = utterances.get(cacheIndex);
                            if (original != null) {
                                original.audioUrl = audioUrl;
                                original.chunks = tempUtterance.chunks;
                            }
                        }
                    }
                } else {
                    Log.w(TAG, "startCachingAudio: generated audio invalid, skip write back, cacheIndex="
                            + cacheIndex + ", textId=" + tempUtterance.textId + ", audioUrl=" + audioUrl
                            + ", exists=" + generatedFile.exists() + ", length="
                            + (generatedFile.exists() ? generatedFile.length() : 0));
                }
            } else if (audioFile.exists()) {
                synchronized (utteranceLock) {
                    if (cacheIndex < utterances.size()) {
                        Utterance original = utterances.get(cacheIndex);
                        if (original != null) {
                            original.audioUrl = audioUrl;
                        }
                    }
                }
                loadedIndexFilePath.put(indexKey, audioUrl);
                Log.d(TAG, "runCachingLoop reuse cached file index=" + cacheIndex
                        + ", textId=" + tempUtterance.textId
                        + ", audioUrl=" + audioUrl);
            }
            lastCacheProgressAtMs = System.currentTimeMillis();
            Log.d(TAG, "runCachingLoop progress index=" + cacheIndex
                    + ", textId=" + tempUtterance.textId
                    + ", loadedSize=" + loadedIndexFilePath.size());
            cacheIndex++;
        }
        Log.d(TAG, "runCachingLoop exit startIndex=" + startIndex + ", currentStartIndex=" + currentStartIndex
                + ", isStopCaching=" + isStopCaching + ", loadedSize=" + loadedIndexFilePath.size());
    }

    private boolean hasRemainingCacheAudio() {
        synchronized (utteranceLock) {
            return !utterances.isEmpty() && loadedIndexFilePath.size() < utterances.size();
        }
    }

    private void generateAndSaveAudio(Utterance utterance, String audioUrl) {
        if (utterance == null || audioUrl == null || audioUrl.isEmpty()) {
            Log.e(TAG, "generateAndSaveAudio: utterance or audioUrl is null");
            return;
        }
        long startMs = System.currentTimeMillis();
        Log.d(TAG, "generateAndSaveAudio start textId=" + utterance.textId
                + ", index=" + utterance.index
                + ", audioUrl=" + audioUrl);

        if (audioProvider == null) {
            String errorMsg = "AudioProvider is null";
            Log.e(TAG, errorMsg);
            this.loadFail(utterance, errorMsg);
            return;
        }

        try {
            // 再次检查文件是否已存在（可能在队列等待期间已被其他线程生成）
            File audioFile = new File(audioUrl);
            if (audioFile.exists()) {
                Log.d(TAG, "Audio file already exists for textId: " + utterance.textId);
                utterance.audioUrl = audioUrl;
                loadedIndexFilePath.put(String.valueOf(utterance.index), utterance.audioUrl);
                return;
            }

            // 检查文本是否为空
            if (utterance.text == null || utterance.text.isEmpty()) {
                String errorMsg = "Utterance text is null or empty for textId: " + utterance.textId;
                Log.w(TAG, errorMsg);
                this.loadFail(utterance, errorMsg);
                return;
            }

            // 使用ITtsAudioProvider获取音频
            CompletableFuture<TtsAudioResult> audioFuture = audioProvider.getAudio(utterance.text);
            if (audioFuture == null) {
                String errorMsg = "AudioProvider.getAudio returned null";
                Log.e(TAG, errorMsg);
                this.loadFail(utterance, errorMsg);
                return;
            }

            TtsAudioResult result = audioFuture.get(AUDIO_GENERATION_TIMEOUT_SECONDS, TimeUnit.SECONDS);

            if (result != null && result.success && result.audio != null && result.audio.length > 0) {
                // 保存音频文件
                if (saveAudioFile(audioUrl, result.audio)) {
                    utterance.audioUrl = audioUrl;
                    utterance.chunks = result.chunks;
                    this.loadSuccess(utterance);
                    Log.d(TAG, "Audio cached successfully for textId: " + utterance.textId + ", size: " + result.audio.length);
                    Log.d(TAG, "generateAndSaveAudio success textId=" + utterance.textId
                            + ", index=" + utterance.index
                            + ", elapsedMs=" + (System.currentTimeMillis() - startMs));
                } else {
                    String errorMsg = "Failed to save audio file for textId: " + utterance.textId;
                    utterance.audioUrl = null;
                    utterance.chunks = null;
                    this.loadFail(utterance, errorMsg);
                }
            } else {
                String errorMsg = "Failed to generate audio for textId: " + utterance.textId;
                if (result != null) {
                    errorMsg += ", success: " + result.success;
                }
                utterance.audioUrl = null;
                utterance.chunks = null;
                this.loadFail(utterance, errorMsg);
                Log.e(TAG, errorMsg);
            }
        } catch (java.util.concurrent.TimeoutException e) {
            String errorMsg = "Timeout generating audio for textId: " + utterance.textId;
            Log.e(TAG, errorMsg, e);
            Log.w(TAG, "generateAndSaveAudio timeout elapsedMs=" + (System.currentTimeMillis() - startMs)
                    + ", textId=" + utterance.textId + ", index=" + utterance.index);
            utterance.audioUrl = null;
            this.loadFail(utterance, errorMsg);
        } catch (Exception e) {
            String errorMsg = e.getMessage() != null ? e.getMessage() : "Unknown error";
            Log.e(TAG, "Error generating audio for textId: " + utterance.textId, e);
            Log.w(TAG, "generateAndSaveAudio error elapsedMs=" + (System.currentTimeMillis() - startMs)
                    + ", textId=" + utterance.textId + ", index=" + utterance.index);
            utterance.audioUrl = null;
            this.loadFail(utterance, errorMsg);
        }
    }

    /**
     * 保存音频文件到指定路径
     *
     * @return 是否保存成功
     */
    private boolean saveAudioFile(String filePath, byte[] audioData) {
        if (filePath == null || filePath.isEmpty()) {
            Log.e(TAG, "saveAudioFile: filePath is null or empty");
            return false;
        }

        if (audioData == null || audioData.length == 0) {
            Log.e(TAG, "saveAudioFile: audioData is null or empty");
            return false;
        }

        // 使用 try-with-resources 自动关闭文件流
        try {
            File audioFile = new File(filePath);
            File parentDir = audioFile.getParentFile();
            if (parentDir != null && !parentDir.exists()) {
                boolean created = parentDir.mkdirs();
                if (!created && !parentDir.exists()) {
                    Log.e(TAG, "Failed to create parent directory: " + parentDir.getAbsolutePath());
                    return false;
                }
            }

            try (FileOutputStream fos = new FileOutputStream(audioFile)) {
                fos.write(audioData);
                fos.flush();
            }

            // 验证文件是否成功创建
            if (audioFile.exists() && audioFile.length() > 0) {
                Log.d(TAG, "Audio file saved successfully: " + filePath + ", size: " + audioFile.length());
                return true;
            } else {
                Log.e(TAG, "Audio file was not created or is empty: " + filePath);
                return false;
            }
        } catch (IOException e) {
            Log.e(TAG, "Error saving audio file: " + filePath, e);
            return false;
        } catch (Exception e) {
            Log.e(TAG, "Unexpected error saving audio file: " + filePath, e);
            return false;
        }
    }

    /**
     * 获取音频文件路径
     */
    private String getAudioFilePath(String textId) {
        if (textId == null || textId.isEmpty()) {
            return null;
        }

        if (cacheDir == null || cacheDir.isEmpty()) {
            Log.w(TAG, "getAudioFilePath: cacheDir is null or empty");
            return null;
        }

        // 清理textId中的非法字符，避免文件路径问题
        String safeTextId = textId.toLowerCase().replaceAll("[^a-z0-9_-]", "_");
        return cacheDir + safeTextId + FILE_EXTENSION;
    }

    private void loadSuccess(Utterance utterance) {
        if (utterance == null) {
            Log.w(TAG, "loadSuccess: utterance is null");
            return;
        }

        if (utterance.audioUrl != null) {
            loadedIndexFilePath.put(String.valueOf(utterance.index), utterance.audioUrl);
            Log.d(TAG, "loadSuccess textId=" + utterance.textId
                    + ", index=" + utterance.index
                    + ", audioUrl=" + utterance.audioUrl
                    + ", loadedSize=" + loadedIndexFilePath.size());

            // 更新原始列表中的 utterance
            synchronized (utteranceLock) {
                int idx = (int) utterance.index;
                if (idx >= 0 && idx < utterances.size()) {
                    Utterance original = utterances.get(idx);
                    if (original != null) {
                        original.audioUrl = utterance.audioUrl;
                        original.chunks = utterance.chunks;
                    }
                }
            }
        }

        if (audioLoadListener != null) {
            try {
                this.audioLoadListener.onAudioLoadedSuccess(utterance);
            } catch (Exception e) {
                Log.e(TAG, "Error in audioLoadListener.onAudioLoadedSuccess", e);
            }
        }
    }

    private void loadFail(Utterance utterance, String errorMsg) {
        if (utterance == null) {
            Log.w(TAG, "loadFail: utterance is null");
            return;
        }
        Log.w(TAG, "loadFail textId=" + utterance.textId
                + ", index=" + utterance.index
                + ", errorMsg=" + (errorMsg != null ? errorMsg : "Unknown error"));

        if (audioLoadListener != null) {
            try {
                this.audioLoadListener.onAudioLoadedFail(utterance, errorMsg != null ? errorMsg : "Unknown error");
            } catch (Exception e) {
                Log.e(TAG, "Error in audioLoadListener.onAudioLoadedFail", e);
            }
        }
    }

}
