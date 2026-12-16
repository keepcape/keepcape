package com.keepcape.plugin.capacitor.tts;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Binder;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.support.v4.media.session.MediaSessionCompat;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.media3.common.C;
import androidx.media3.common.ForwardingPlayer;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.session.MediaSession;

import com.keepcape.plugin.capacitor.tts.entity.TtsDefinitionsType;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

@UnstableApi
public class TtsAudioPlayerService extends Service {
    private static final String TAG = "AudioPlayerService";
    private static final String CHANNEL_ID = "tts_player_channel";
    private static final int NOTIFICATION_ID = 1001;
    private static final int POSITION_UPDATE_INTERVAL_MS = 300; // 1 second
    private static final long MAIN_THREAD_TASK_TIMEOUT_MS = 10_000L;
    private static final int COVER_MAX_PX = 512;

    private static final Object LOCK = new Object();

    private NotificationManager notificationManager;

    private MediaSession mediaSession;
    private ExoPlayer exoPlayer;
    private TtsSessionPlayer sessionPlayer;
    private boolean pendingStartAfterPrepare;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;

    private final IBinder binder = new LocalBinder();
    /**
     * ExoPlayer 必须在创建它的应用主线程上访问，Binder/线程池回调需 post 到主线程。
     */
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private Runnable positionRunnable;
    /**
     * 每次停止进度轮询时递增，用于丢弃切歌/换源后仍排队或延迟执行的 Runnable
     */
    private int positionSession = 0;

    private static volatile boolean isRunning = false;
    private volatile TtsPlaybackCallbacks playbackCallbacks;
    private volatile boolean serviceInitialized = false;
    private float currentRate = 1.0f;
    private float currentVolume = 1.0f;
    private String currentTitle = "TextToSpeech";
    private String currentText = "";
    private String currentCoverUrl;
    private Bitmap coverBitmap;
    private final OkHttpClient coverHttpClient = new OkHttpClient.Builder()
            .connectTimeout(60, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .build();
    /**
     * 当前播放条目 URI，用于 replaceMediaItem 时写回 MediaItem.mediaMetadata（下拉媒体控制器读此项）
     */
    private Uri currentPlayingMediaUri;
    /**
     * 仅在 exoPlayer 真正开始播放后拉起前台媒体通知，避免应用启动仅绑定服务就出现通知栏
     */
    private volatile boolean mediaForegroundNotificationShown = false;
    /**
     * 与 {@link ExoPlayer#isPlaying()} 一致，由 {@link Player.Listener#onIsPlayingChanged(boolean)} 在主线程更新；
     * 供 Binder/后台线程安全读取，避免跨线程访问 ExoPlayer。
     */
    private volatile boolean playbackIsPlaying;
    /**
     * 停止或退出后不再切下一条，也不再让播放失败把服务重新绑起来。
     */
    private volatile boolean playbackShutdown;
    private TtsMediaButtonReceiver mediaButtonReceiver;
    private boolean mediaButtonReceiverRegistered;

    public class LocalBinder extends Binder {
        TtsAudioPlayerService getService() {
            return TtsAudioPlayerService.this;
        }
    }

    @SuppressLint("InvalidWakeLockTag")
    @Override
    public void onCreate() {
        super.onCreate();
        Log.d(TAG, "Service onCreate");
        synchronized (LOCK) {
            if (isRunning) {
                Log.i(TAG, "Service already running, stopping duplicate instance");
                stopSelf();
                return;
            }
            isRunning = true;
        }

        // 初始化音频管理器
        audioManager = (AudioManager) getSystemService(AUDIO_SERVICE);

        initializeExoPlayer();
        initializeMediaSession();

        // 创建唤醒锁，保持 CPU 运行
        PowerManager powerManager = (PowerManager) getSystemService(POWER_SERVICE);
        wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, TAG);
        wakeLock.setReferenceCounted(false);

        // 创建通知渠道
        createNotificationChannel();

        //注册广播接收器
//        registerSystemReceivers();

        // 不在此 startForeground：等 prepare 完成且 playOnMainThread 真正开始播放再显示媒体通知
        serviceInitialized = true;
    }

    public void attachCallbacks(TtsPlaybackCallbacks callbacks) {
        playbackCallbacks = callbacks;
    }

    public void detachCallbacks() {
        playbackCallbacks = null;
    }

    public boolean isServiceReady() {
        return serviceInitialized && exoPlayer != null && mediaSession != null;
    }

    public void updateMetadata(String title, String coverUrl) {
        if (title != null) {
            currentTitle = title;
        }
        currentCoverUrl = coverUrl;
        loadCoverImage();
    }

    public void setCurrentText(String text) {
        currentText = text != null ? text : "";
        mainHandler.post(() -> {
            syncPlaylistMetadata();
            refreshMediaForegroundNotificationIfShown();
        });
    }

    public void setPlaybackSpeed(float rate) {
        currentRate = rate;
        runOnMainThread(() -> {
            if (exoPlayer != null) {
                resetMediaPlayerSetting();
            }
        });
    }

    public void setVolume(float volume) {
        currentVolume = volume;
        runOnMainThread(() -> {
            if (exoPlayer != null) {
                resetMediaPlayerSetting();
            }
        });
    }

    private void runOnMainThread(Runnable action) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            action.run();
        } else {
            mainHandler.post(action);
        }
    }

    /**
     * 从任意线程阻塞等待主线程执行完毕（带超时），用于必须在主线程完成的 ExoPlayer 操作。
     */
    private void runBlockingOnMainThread(Runnable action) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            action.run();
            return;
        }
        CountDownLatch latch = new CountDownLatch(1);
        mainHandler.post(() -> {
            try {
                action.run();
            } finally {
                latch.countDown();
            }
        });
        try {
            if (!latch.await(MAIN_THREAD_TASK_TIMEOUT_MS, TimeUnit.MILLISECONDS)) {
                Log.e(TAG, "Timeout waiting for main thread task");
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            Log.w(TAG, "Interrupted waiting for main thread task", e);
        }
    }

    /**
     * 将系统「下一项 / 上一项 / 停止」映射到 TTS 队列与暂停语义，供 Media3 会话转发给耳机、车载等控制器。
     * MediaSession 对上一曲/下一曲常调用 {@link Player#seekToPrevious()} / {@link Player#seekToNext()}，
     * 单条 Exo 列表时委托给 Exo 只会重播当前条或无效；须与 {@code seekTo*MediaItem} 一并重写并转到应用层队列。
     */
    private final class TtsSessionPlayer extends ForwardingPlayer {
        TtsSessionPlayer(Player delegate) {
            super(delegate);
        }

        /**
         * 单条 MediaItem 时 ExoPlayer 默认不暴露「下一曲」，系统通知会据此隐藏按钮；
         * TTS 队列在应用层切歌，需始终声明上一首/下一首可用。
         */
        @Override
        public Player.Commands getAvailableCommands() {
            return super.getAvailableCommands()
                    .buildUpon()
                    .add(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
                    .add(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
                    .build();
        }

        @Override
        public void seekToNext() {
            playNext();
        }

        @Override
        public void seekToNextMediaItem() {
            playNext();
        }

        @Override
        public void seekToPrevious() {
            playPrevious();
        }

        @Override
        public void seekToPreviousMediaItem() {
            playPrevious();
        }

        @Override
        public void stop() {
            pause();
        }
    }

    private void initializeMediaSession() {
        if (exoPlayer == null) {
            Log.e(TAG, "Cannot create MediaSession without ExoPlayer");
            return;
        }
        sessionPlayer = new TtsSessionPlayer(exoPlayer);
        mediaSession = new MediaSession.Builder(this, sessionPlayer)
                .setId(TAG)
                .build();
        syncPlaylistMetadata();
    }

    private void createNotificationChannel() {
        if (notificationManager != null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "player",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("tts player");
            channel.setShowBadge(false);
            channel.setSound(null, null);
            channel.setVibrationPattern(null);

            notificationManager = getSystemService(NotificationManager.class);
            if (notificationManager != null) {
                notificationManager.createNotificationChannel(channel);
            }
        } else {
            notificationManager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        }
    }


    /**
     * 通知用大图；仅用于 {@link NotificationCompat.Builder#setLargeIcon(android.graphics.Bitmap)}，
     * 与 ExoPlayer/MediaSession 元数据分离，需配合 setLargeIcon 才能在通知栏显示封面。
     */
    private Bitmap getBitmapForNotificationLargeIcon() {
        if (coverBitmap == null || coverBitmap.isRecycled()) {
            return null;
        }
        final int maxPx = COVER_MAX_PX;
        int w = coverBitmap.getWidth();
        int h = coverBitmap.getHeight();
        if (w <= 0 || h <= 0) {
            return null;
        }
        if (w <= maxPx && h <= maxPx) {
            return coverBitmap;
        }
        float scale = Math.min((float) maxPx / w, (float) maxPx / h);
        int nw = Math.max(1, Math.round(w * scale));
        int nh = Math.max(1, Math.round(h * scale));
        return Bitmap.createScaledBitmap(coverBitmap, nw, nh, true);
    }

    private Notification createNotification() {
//        Intent intent = new Intent(this, MainActivity.class);
//        PendingIntent pendingIntent = PendingIntent.getActivity(
//                this, 0, intent,
//                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
//        );

        // 三个按钮仍用各自的 action。不带组件名，只由播放期间动态注册的 Receiver 接收。
        boolean isPlaying = isPlaying();
        int playPauseIcon = isPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play;
        String playPauseAction = isPlaying ? TtsDefinitionsType.ACTION_PAUSE : TtsDefinitionsType.ACTION_PLAY;
        PendingIntent playPausePendingIntent = TtsMediaButtonReceiver.buildTransportActionPendingIntent(
                this, playPauseAction, 302);
        PendingIntent previousIntent = TtsMediaButtonReceiver.buildTransportActionPendingIntent(
                this, TtsDefinitionsType.ACTION_PREVIOUS, 301);
        PendingIntent nextIntent = TtsMediaButtonReceiver.buildTransportActionPendingIntent(
                this, TtsDefinitionsType.ACTION_NEXT, 303);

//        PendingIntent stopPendingIntent = TtsMediaButtonReceiver.buildMediaButtonPendingIntent(this, TtsMediaButtonReceiver.MEDIA_ACTION_STOP);

        String playPauseContentDescription = isPlaying ? "PAUSE" : "PLAY";

        // 创建点击通知跳转到应用的 Intent
        Intent launchIntent = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent contentIntent = null;
        if (launchIntent != null) {
            launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            contentIntent = PendingIntent.getActivity(
                    this, 0, launchIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
        }

        MediaSessionCompat.Token legacyToken = null;
        if (mediaSession != null) {
            legacyToken = MediaSessionCompat.Token.fromToken(mediaSession.getPlatformToken());
        }

        androidx.media.app.NotificationCompat.MediaStyle mediaStyle =
                new androidx.media.app.NotificationCompat.MediaStyle()
                        .setShowActionsInCompactView(0, 1, 2);
        if (legacyToken != null) {
            mediaStyle.setMediaSession(legacyToken);
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setContentTitle(currentTitle)
                .setContentText(currentText)
                .setContentIntent(contentIntent)
                .setOngoing(true)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOnlyAlertOnce(true)
                .setStyle(mediaStyle)
                .addAction(android.R.drawable.ic_media_previous, "Previous", previousIntent)
                .addAction(playPauseIcon, playPauseContentDescription, playPausePendingIntent)
                .addAction(android.R.drawable.ic_media_next, "Next", nextIntent)
//                .addAction(android.R.drawable.ic_menu_close_clear_cancel, "STOP", stopPendingIntent)
//                .addAction(android.R.drawable.ic_media_stop, "停止",
//                        PendingIntent.getBroadcast(this, 0,
//                                new Intent("STOP"),
//                                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setCategory(NotificationCompat.CATEGORY_TRANSPORT);

        Bitmap largeIcon = getBitmapForNotificationLargeIcon();
        if (largeIcon != null) {
            builder.setLargeIcon(largeIcon);
        }

        return builder.build();
    }

    private void showMediaForegroundNotification() {
        registerMediaButtonReceiver();
        mediaForegroundNotificationShown = true;
        startForeground(NOTIFICATION_ID, createNotification());
    }

    private void refreshMediaForegroundNotificationIfShown() {
        if (!mediaForegroundNotificationShown) {
            return;
        }
        startForeground(NOTIFICATION_ID, createNotification());
    }

    private void requestAudioFocus() {
        int result;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            AudioAttributes audioAttributes = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build();

            audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(audioAttributes)
                    .setAcceptsDelayedFocusGain(true)
                    .setOnAudioFocusChangeListener(focusChangeListener)
                    .build();

            result = audioManager.requestAudioFocus(audioFocusRequest);
        } else {
            result = audioManager.requestAudioFocus(
                    focusChangeListener,
                    AudioManager.STREAM_MUSIC,
                    AudioManager.AUDIOFOCUS_GAIN
            );
        }

        if (result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
            Log.d(TAG, "Audio focus granted");
        } else {
            Log.w(TAG, "Audio focus request failed with result: " + result);
        }
    }

    private void abandonAudioFocus() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
            }
        } else {
            audioManager.abandonAudioFocus(focusChangeListener);
        }
    }

    private boolean wasPlayingBeforeFocusLoss = false;
    private AudioManager.OnAudioFocusChangeListener focusChangeListener =
            new AudioManager.OnAudioFocusChangeListener() {
                @Override
                public void onAudioFocusChange(int focusChange) {
                    runOnMainThread(() -> {
                        switch (focusChange) {
                            case AudioManager.AUDIOFOCUS_GAIN:
                                // 重新获得焦点，恢复播放和音量
                                if (exoPlayer != null) {
                                    resetMediaPlayerSetting();
                                    if (wasPlayingBeforeFocusLoss && !isPlaying()) {
                                        playOnMainThread();
                                    }
                                }
                                wasPlayingBeforeFocusLoss = false;
                                break;
                            case AudioManager.AUDIOFOCUS_LOSS:
                                // 永久失去焦点，停止播放
                                if (exoPlayer != null && isPlaying()) {
                                    wasPlayingBeforeFocusLoss = true;
                                    pauseOnMainThread();
                                }
                                abandonAudioFocus();
                                break;
                            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT:
                                // 暂时失去焦点，暂停播放
                                if (exoPlayer != null && isPlaying()) {
                                    wasPlayingBeforeFocusLoss = true;
                                    pauseOnMainThread();
                                }
                                break;
                            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
                                // 可以降低音量继续播放
                                if (exoPlayer != null && isPlaying()) {
                                    try {
                                        exoPlayer.setVolume(0.3f);
                                    } catch (Exception e) {
                                        Log.e(TAG, "Error setting volume for ducking", e);
                                    }
                                }
                                break;
                        }
                    });
                }
            };

    private void initializeExoPlayer() {
        if (exoPlayer != null) {
            return;
        }

        exoPlayer = new ExoPlayer.Builder(this)
                .build();
        // 默认 true 时 prepare 完成即可能进入 playing，startPlayback→playOnMainThread 里
        // if (!isPlaying()) 会跳过 startPositionUpdates，导致切歌/重置后无进度监听
        exoPlayer.setPlayWhenReady(false);
        exoPlayer.setAudioAttributes(
                new androidx.media3.common.AudioAttributes.Builder()
                        .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                        .setUsage(C.USAGE_MEDIA)
                        .build(),
                false
        );
        exoPlayer.addListener(new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int playbackState) {
                if (playbackState == Player.STATE_READY && pendingStartAfterPrepare) {
                    pendingStartAfterPrepare = false;
                    Log.d(TAG, "ExoPlayer ready");
                    startPlayback();
                } else if (playbackState == Player.STATE_ENDED) {
                    Log.d(TAG, "ExoPlayer completed");
                    playNextInternal(true);
                }
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                Log.d(TAG, "ExoPlayer isPlaying：" + isPlaying);
                playbackIsPlaying = isPlaying;
                refreshWakeLockForPlayback(playbackIsPlaying);
                if (playbackIsPlaying) {
                    startPositionUpdates();
                } else {
                    stopPositionUpdates();
                }

                TtsPlaybackCallbacks cb = playbackCallbacks;
                if (cb != null) {
                    cb.onNotifyState(playbackIsPlaying ? TtsDefinitionsType.notify_state_start : TtsDefinitionsType.notify_state_pause);
                }
            }

            @Override
            public void onPlayerError(PlaybackException error) {
                Log.e(TAG, "ExoPlayer error", error);
                pendingStartAfterPrepare = false;
                playNextInternal(true);
            }
        });
        playbackIsPlaying = exoPlayer.isPlaying();
    }

    public void playUrl(String url) {
        if (url == null || url.isEmpty()) {
            Log.w(TAG, "playUrl: URL is null or empty");
            return;
        }
        Log.d(TAG, "playUrl: " + url);
        runOnMainThread(() -> playUrlOnMainThread(url));
    }

    private void playUrlOnMainThread(String url) {
        try {
            initializeExoPlayer();
            if (exoPlayer == null) {
                Log.e(TAG, "ExoPlayer initialization failed");
                return;
            }

            // 换源前先停进度通知，避免旧 Runnable 与新区间 timeupdate 交错
//            stopPositionUpdates();

            String fileUrl = getFileUrl(url);

            pendingStartAfterPrepare = true;
            exoPlayer.stop();
            exoPlayer.clearMediaItems();
            currentPlayingMediaUri = Uri.parse(fileUrl);
            MediaItem item = new MediaItem.Builder()
                    .setUri(currentPlayingMediaUri)
                    .setMediaMetadata(buildMediaMetadataForSession())
                    .build();
            exoPlayer.setMediaItem(item);
            exoPlayer.setPlayWhenReady(false);
            exoPlayer.prepare();
            requestAudioFocus();
        } catch (IllegalStateException e) {
            Log.e(TAG, "ExoPlayer in illegal state", e);
            pendingStartAfterPrepare = false;
            releaseResources();
        } catch (Exception e) {
            Log.e(TAG, "Unexpected error in playUrl", e);
            pendingStartAfterPrepare = false;
            releaseResources();
        }
    }

    @NonNull
    private static String getFileUrl(String url) {
        String fileUrl = url;
        if (!url.startsWith("http://") && !url.startsWith("https://")) {
            // For local files, use file:// scheme explicitly
            if (url.startsWith("file://")) {
                fileUrl = url;
            } else if (url.startsWith("/")) {
                // Absolute path, convert to file:// URI
                fileUrl = "file://" + url;
            } else {
                // Relative path, treat as raw path
                fileUrl = "file://" + new File(url).getAbsolutePath();
            }
        }
        return fileUrl;
    }

    private void resetMediaPlayerSetting() {
        if (exoPlayer == null) {
            return;
        }
        try {
            exoPlayer.setVolume(currentVolume);
            exoPlayer.setPlaybackSpeed(currentRate);
        } catch (Exception e) {
            Log.e(TAG, "Error resetting media player settings", e);
        }
    }

    void play() {
        runOnMainThread(this::playOnMainThread);
    }

    private void playOnMainThread() {
        if (exoPlayer == null) {
            return;
        }

        resetMediaPlayerSetting();
        requestAudioFocus();

        if (!exoPlayer.isPlaying()) {
            try {
                exoPlayer.play();

//                startPositionUpdates();
            } catch (IllegalStateException e) {
                Log.e(TAG, "Error starting ExoPlayer", e);
                releaseResources();
            }
        }
        syncPlaylistMetadata();
        showMediaForegroundNotification();
        refreshWakeLockForPlayback(true);
    }

    void pause() {
        runOnMainThread(this::pauseOnMainThread);
    }

    boolean isPlaying() {
        return exoPlayer != null && playbackIsPlaying;
    }


    private void pauseOnMainThread() {
        pendingStartAfterPrepare = false;
        if (exoPlayer != null && exoPlayer.isPlaying()) {
            try {
                exoPlayer.pause();
                syncPlaylistMetadata();
                refreshMediaForegroundNotificationIfShown();
                stopPositionUpdates();
            } catch (IllegalStateException e) {
                Log.e(TAG, "Error pausing ExoPlayer", e);
            }
        }
    }

    private void stopCurrentPlaybackForTrackChange() {
        stopPositionUpdates();
        pendingStartAfterPrepare = false;
        if (exoPlayer != null) {
            try {
                exoPlayer.stop();
                exoPlayer.clearMediaItems();
            } catch (IllegalStateException e) {
                Log.e(TAG, "Error stopping ExoPlayer for track change", e);
            }
        }
        syncPlaylistMetadata();
        refreshMediaForegroundNotificationIfShown();
    }

    void playNext() {
        runOnMainThread(() -> playNextInternal(false));
    }

    /**
     * 仅在主线程调用（例如 ExoPlayer 回调），避免与 {@link #playNext()} 重复 post。
     */
    private void playNextInternal(boolean notifyEnd) {
        if (playbackShutdown) {
            return;
        }
        stopCurrentPlaybackForTrackChange();
        TtsPlaybackCallbacks cb = playbackCallbacks;
        if (cb != null) {
            if (notifyEnd) {
                cb.onNotifyState(TtsDefinitionsType.notify_state_end);
            }
            cb.requestPlayNextFromPlayer();
        }
        refreshWakeLockForPlayback(true);
    }

    void playPrevious() {
        runOnMainThread(this::playPreviousOnMainThread);
    }

    private void playPreviousOnMainThread() {
        if (playbackShutdown) {
            return;
        }
        stopCurrentPlaybackForTrackChange();
        TtsPlaybackCallbacks cb = playbackCallbacks;
        if (cb != null) {
            cb.requestPlayPreviousFromPlayer();
        }
        refreshWakeLockForPlayback(true);
    }

    void stopPlaying() {
        runBlockingOnMainThread(this::stopPlayingOnMainThread);
    }

    private void stopPlayingOnMainThread() {
        if (exoPlayer != null) {
            try {
                if (exoPlayer.isPlaying()) {
                    exoPlayer.stop();
                }
                currentPlayingMediaUri = null;
                syncPlaylistMetadata();
                stopPositionUpdates();
                abandonAudioFocus();
            } catch (IllegalStateException e) {
                Log.e(TAG, "Error stopping ExoPlayer", e);
            }
        }
    }

    /**
     * 在主线程完成 {@link #stopOnMainThread}（含 ExoPlayer 释放与 {@link Player.Listener#onIsPlayingChanged(boolean)}）后再返回。
     * 供 {@link TextToSpeech#stop()} 在 {@code notify(stop)} 之前调用，避免 JS 先收到 stop 再收到 pause 导致 paused 被错误置 true。
     */
    public void stopAndAwaitMainThread() {
        runBlockingOnMainThread(this::stopOnMainThread);
    }

    private void stopOnMainThread() {
        try {
            stopPlayingOnMainThread();
            stopSelf();
        } catch (IllegalStateException e) {
            Log.e(TAG, "Error stopping ExoPlayer", e);
        }
    }

    private void seekTo(long position) {
        if (exoPlayer != null) {
            exoPlayer.seekTo(position);
            syncPlaylistMetadata();
            refreshMediaForegroundNotificationIfShown();
        }
    }

    private void startPlayback() {
        play();
    }

    /**
     * 构建当前会话元数据。下拉媒体控制器、锁屏等读的是「当前 MediaItem」上的 {@link MediaMetadata}，
     * 仅 {@link ExoPlayer#setPlaylistMetadata} 往往不足以显示封面。
     */
    private MediaMetadata buildMediaMetadataForSession() {
        MediaMetadata.Builder builder = new MediaMetadata.Builder();
        if (currentTitle != null) {
            builder.setTitle(currentTitle);
        }
        if (currentText != null) {
            builder.setArtist(currentText);
        }
        if (coverBitmap != null && !coverBitmap.isRecycled()) {
            try {
                ByteArrayOutputStream os = new ByteArrayOutputStream();
                coverBitmap.compress(Bitmap.CompressFormat.PNG, 90, os);
                builder.setArtworkData(os.toByteArray(), MediaMetadata.PICTURE_TYPE_FRONT_COVER);
            } catch (Exception e) {
                Log.e(TAG, "buildMediaMetadataForSession artwork from bitmap failed", e);
            }
        } else if (currentCoverUrl != null && !currentCoverUrl.isEmpty()) {
            try {
                String u = currentCoverUrl;
                if (!u.startsWith("file://") && !u.startsWith("http://") && !u.startsWith("https://")) {
                    u = "file://" + u;
                }
                builder.setArtworkUri(Uri.parse(u));
            } catch (Exception e) {
                Log.e(TAG, "buildMediaMetadataForSession artwork uri failed", e);
            }
        }
        return builder.build();
    }

    /**
     * 将标题、正文、封面同步到 Media3；播放进度由 ExoPlayer 自动发布。
     */
    private void syncPlaylistMetadata() {
        if (exoPlayer == null) {
            return;
        }
        try {
            MediaMetadata meta = buildMediaMetadataForSession();
            exoPlayer.setPlaylistMetadata(meta);
            if (exoPlayer.getMediaItemCount() > 0 && currentPlayingMediaUri != null) {
                MediaItem newItem = new MediaItem.Builder()
                        .setUri(currentPlayingMediaUri)
                        .setMediaMetadata(meta)
                        .build();
                exoPlayer.replaceMediaItem(0, newItem);
            }
        } catch (Exception e) {
            Log.e(TAG, "syncPlaylistMetadata failed", e);
        }
    }

    private void startPositionUpdates() {
        stopPositionUpdates();
        final int mySession = positionSession;
        positionRunnable = new Runnable() {
            @Override
            public void run() {
                if (mySession != positionSession) {
                    return;
                }
                if (isPlaying()) {
                    try {
                        long currentPosition = exoPlayer.getCurrentPosition();
                        long duration = exoPlayer.getDuration();
                        if (duration == C.TIME_UNSET || duration < 0) {
                            duration = 0;
                        }

                        TtsPlaybackCallbacks cb = playbackCallbacks;
                        if (cb != null) {
                            cb.onNotifyTimeUpdate(currentPosition);
                        }

                        if (mySession == positionSession) {
                            mainHandler.postDelayed(this, POSITION_UPDATE_INTERVAL_MS);
                        }
                    } catch (Exception e) {
                        Log.e(TAG, "Error updating playback position", e);
                    }
                }
            }
        };
        mainHandler.post(positionRunnable);
    }

    private void stopPositionUpdates() {
        positionSession++;
        if (positionRunnable != null) {
            mainHandler.removeCallbacks(positionRunnable);
            positionRunnable = null;
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // 空 Intent 是系统在进程被杀后的重启。立刻拆掉，避免退出后被判定为自启动。
        if (intent == null) {
            TextToSpeech existing = TextToSpeech.peekInstance();
            if (existing != null) {
                existing.shutdown();
            }
            if (!playbackShutdown) {
                shutdownPlayback();
            }
            return START_NOT_STICKY;
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        TextToSpeech existing = TextToSpeech.peekInstance();
        if (existing != null) {
            existing.shutdown();
        }
        if (!playbackShutdown) {
            shutdownPlayback();
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return binder;
    }

    private void acquireWifiLock() {
        try {
            if (wifiLock == null) {
                WifiManager wifiManager;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    // API 29+ 需要使用 getSystemService(Context.WIFI_SERVICE)
                    wifiManager = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                } else {
                    // API < 29 可以使用 getSystemService(Context.WIFI_SERVICE)
                    wifiManager = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                }
                if (wifiManager != null) {
                    wifiLock = wifiManager.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, TAG);
                    if (wifiLock != null) {
                        wifiLock.setReferenceCounted(false);
                    }
                }
            }
            if (wifiLock != null && !wifiLock.isHeld()) {
                wifiLock.acquire();
                Log.d(TAG, "WifiLock acquired");
            }
        } catch (Exception e) {
            Log.e(TAG, "Error acquiring WifiLock", e);
        }
    }

    private void releaseWifiLock() {
        try {
            if (wifiLock != null && wifiLock.isHeld()) {
                wifiLock.release();
                wifiLock = null;
                Log.d(TAG, "WifiLock released");
            }
        } catch (Exception e) {
            Log.e(TAG, "Error releasing WifiLock", e);
            wifiLock = null;
        }
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
                Log.d(TAG, "WakeLock released");
            }
        } catch (Exception e) {
            Log.e(TAG, "Error releasing WakeLock", e);
        }
    }

    /**
     * 播放会话期间一直持有。暂停、停止和 {@link #onDestroy()} 会释放。
     * 不使用 {@link PowerManager.WakeLock#acquire(long)}：到点释放后进度轮询一旦中断就无法再续上。
     */
    @SuppressLint("WakelockTimeout")
    private void acquireWakeLockForPlayback() {
        wakeLock.acquire();
    }

    private void refreshWakeLockForPlayback(boolean shouldHold) {
        if (wakeLock == null) {
            return;
        }
        try {
            if (shouldHold) {
                if (!wakeLock.isHeld()) {
                    acquireWakeLockForPlayback();
                }
                acquireWifiLock();
            } else {
                releaseWakeLock();
                releaseWifiLock();
            }
        } catch (Exception e) {
            Log.e(TAG, "Error refreshing WakeLock, shouldHold=" + shouldHold, e);
        }
    }

    private void releaseResources() {
        abandonAudioFocus();
        if (playbackShutdown) {
            return;
        }
        TtsPlaybackCallbacks cb = playbackCallbacks;
        if (cb != null) {
            cb.requestPlayNextFromPlayer();
        }
    }

    /**
     * 停止或退出：先停播并释放会话、锁和通知，再 {@link #stopSelf()}。
     * 调用方须在此之后再 unbind，否则前台服务会留在进程里。
     */
    public void shutdownPlayback() {
        runBlockingOnMainThread(this::shutdownOnMainThread);
    }

    private void shutdownOnMainThread() {
        if (playbackShutdown) {
            return;
        }
        playbackShutdown = true;
        pendingStartAfterPrepare = false;
        unregisterMediaButtonReceiver();
        stopPlayingOnMainThread();
        releaseMediaSession();
        releaseWakeLock();
        releaseWifiLock();
        mediaForegroundNotificationShown = false;
        try {
            stopForeground(true);
        } catch (Exception e) {
            Log.e(TAG, "shutdown stopForeground failed", e);
        }
        if (notificationManager != null) {
            notificationManager.cancel(NOTIFICATION_ID);
        }
        stopSelf();
    }

    private void releaseMediaSession() {
        if (mediaSession == null) {
            return;
        }
        try {
            mediaSession.release();
        } catch (Exception e) {
            Log.e(TAG, "Error releasing MediaSession", e);
        }
        mediaSession = null;
        sessionPlayer = null;
    }

    private void registerMediaButtonReceiver() {
        if (mediaButtonReceiverRegistered || playbackShutdown) {
            return;
        }
        if (mediaButtonReceiver == null) {
            mediaButtonReceiver = new TtsMediaButtonReceiver();
        }
        IntentFilter filter = new IntentFilter();
        filter.addAction(TtsDefinitionsType.ACTION_PLAY);
        filter.addAction(TtsDefinitionsType.ACTION_PAUSE);
        filter.addAction(TtsDefinitionsType.ACTION_STOP);
        filter.addAction(TtsDefinitionsType.ACTION_PREVIOUS);
        filter.addAction(TtsDefinitionsType.ACTION_NEXT);
        ContextCompat.registerReceiver(this, mediaButtonReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
        mediaButtonReceiverRegistered = true;
    }

    private void unregisterMediaButtonReceiver() {
        if (!mediaButtonReceiverRegistered) {
            return;
        }
        mediaButtonReceiverRegistered = false;
        try {
            unregisterReceiver(mediaButtonReceiver);
        } catch (Exception e) {
            Log.e(TAG, "unregister media button receiver failed", e);
        }
    }

    @Override
    public void onDestroy() {
        Log.d(TAG, "onDestroy");
        super.onDestroy();

        detachCallbacks();
        serviceInitialized = false;
        playbackShutdown = true;
        unregisterMediaButtonReceiver();

        // 停止位置更新
        stopPositionUpdates();

        releaseMediaSession();

        if (exoPlayer != null) {
            playbackIsPlaying = false;
            try {
                exoPlayer.release();
                exoPlayer = null;
            } catch (Exception e) {
                Log.e(TAG, "Error releasing ExoPlayer", e);
            }
        }

        // 回收封面位图
        if (coverBitmap != null && !coverBitmap.isRecycled()) {
            coverBitmap.recycle();
            coverBitmap = null;
        }

        // 释放音频焦点
        abandonAudioFocus();

        // 释放唤醒锁
        releaseWakeLock();
        wakeLock = null;

        //释放WifiLock
        releaseWifiLock();

        mediaForegroundNotificationShown = false;
        try {
            stopForeground(true);
        } catch (Exception e) {
            Log.e(TAG, "onDestroy stopForeground failed", e);
        }
        if (notificationManager != null) {
            notificationManager.cancel(NOTIFICATION_ID);
        }

        synchronized (LOCK) {
            isRunning = false;
        }
    }

    private void loadCoverImage() {
        if (currentCoverUrl == null || currentCoverUrl.isEmpty()) {
            coverBitmap = null;
            return;
        }

        if (coverBitmap != null && !coverBitmap.isRecycled()) {
            coverBitmap.recycle();
            coverBitmap = null;
        }

        final String coverUrl = currentCoverUrl;
        new Thread(() -> {
            try {
                if (coverUrl.startsWith("http://") || coverUrl.startsWith("https://")) {
                    coverBitmap = downloadSampledBitmap(coverUrl);
                } else {
                    coverBitmap = decodeSampledFile(coverUrl, COVER_MAX_PX);
                }
                mainHandler.post(() -> {
                    syncPlaylistMetadata();
                    refreshMediaForegroundNotificationIfShown();
                });
            } catch (Exception e) {
                Log.e(TAG, "Error loading cover image: " + coverUrl, e);
                coverBitmap = null;
            }
        }).start();
    }

    private Bitmap downloadSampledBitmap(String coverUrl) throws IOException {
        Request request = new Request.Builder().url(coverUrl).build();
        try (Response response = coverHttpClient.newCall(request).execute()) {
            if (!response.isSuccessful()) {
                throw new IOException("Cover request failed: " + response.code());
            }
            ResponseBody body = response.body();
            if (body == null) {
                throw new IOException("Cover response has no body");
            }
            byte[] bytes = body.bytes();
            return decodeSampledBitmap(bytes, COVER_MAX_PX);
        }
    }

    private static Bitmap decodeSampledBitmap(byte[] data, int maxPx) {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(data, 0, data.length, bounds);
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inSampleSize = calculateInSampleSize(bounds.outWidth, bounds.outHeight, maxPx);
        return BitmapFactory.decodeByteArray(data, 0, data.length, options);
    }

    private static Bitmap decodeSampledFile(String path, int maxPx) {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(path, bounds);
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inSampleSize = calculateInSampleSize(bounds.outWidth, bounds.outHeight, maxPx);
        return BitmapFactory.decodeFile(path, options);
    }

    private static int calculateInSampleSize(int width, int height, int maxPx) {
        int inSampleSize = 1;
        if (width <= 0 || height <= 0) {
            return inSampleSize;
        }
        while (width / inSampleSize > maxPx || height / inSampleSize > maxPx) {
            inSampleSize *= 2;
        }
        return inSampleSize;
    }
}