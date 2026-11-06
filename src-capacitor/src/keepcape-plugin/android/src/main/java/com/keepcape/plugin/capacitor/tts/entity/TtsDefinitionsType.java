package com.keepcape.plugin.capacitor.tts.entity;

public class TtsDefinitionsType {
    public static final String ACTION_UPDATE_METADATA = "com.keepcape.plugin.UPDATEMETADATA";
    public static final String ACTION_SET_AUDIO_SETTINGS = "com.keepcape.plugin.SETSETTINGS";
    public static final String ACTION_START_PLAY = "com.keepcape.plugin.STARTPLAY";
    public static final String ACTION_PLAY = "com.keepcape.plugin.PLAY";
    public static final String ACTION_PAUSE = "com.keepcape.plugin.PAUSE";
    public static final String ACTION_STOP = "com.keepcape.plugin.STOP";
    public static final String ACTION_PREVIOUS = "com.keepcape.plugin.PREVIOUS";
    public static final String ACTION_NEXT = "com.keepcape.plugin.NEXT";


    public static final String notify_event_name = "ttsPlayerStateChanged";
    public static final String notify_state_start = "start";
    public static final String notify_state_pause = "pause";
    public static final String notify_state_end = "end";
    public static final String notify_state_stop = "stop";
    public static final String notify_state_loading = "loading";
    public static final String notify_state_error = "error";
    public static final String notify_state_timeupdate = "timeupdate";
}
