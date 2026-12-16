import { PluginListenerHandle } from "@capacitor/core/types/definitions";

export interface KeepcapeCapacitorPlugin {
  loginWeChat(options: { appId: string, weixinUniversalLink: string }): Promise<{ value: string }>;
  isWXAppInstalled(): Promise<{ installed: boolean }>;
  devicePixelRatio(): Promise<{ density: number }>;
  setSystemMenuDisabled(options: { disabled: boolean }): Promise<void>;
  /** Drop the native black/white backdrop Safe Area paints behind the system bars. */
  clearSystemBarBackdrop(): Promise<void>;
  /** Hide the status bar drawing and keep the top safe-area slot. */
  setSystemStatusBarHidden(options: { hidden: boolean }): Promise<void>;
  pickFiles(options: { types?: string[], limit?: number; }): Promise<{ files: { path?: string, name?: string }[] }>;
  weChatPay(options: { appId: string, payRequestJson: string }): Promise<{ value: string }>;
  aliPay(orderInfo: { orderInfo: string; }): Promise<{ result: string; payResult: number; }>;
  googlePay(options: { appId: string }): Promise<{ value: string }>;
  openFile(options: { url: string, name?: string, mimeType?: string }): Promise<{ uri: string, name: string, mimeType: string }>;
  /** Stream a local file into app storage. Bytes stay on the native side. */
  copyFile(options: { url: string; fileName?: string }): Promise<{ uri: string }>;
  /** Append one local file onto another in 1MB buffers. Bytes stay on the native side. */
  appendFile(options: { source: string; destination: string }): Promise<{ bytes: number }>;
  showFileInNativeApp(options: { url: string }): Promise<void>;
  statUri(options: { url: string }): Promise<{ size: number; name: string }>;
  copyImageToClipboard(options: { data: string; mimeType?: string }): Promise<void>;
  saveImageToGallery(options: { data: string; fileName?: string; mimeType?: string }): Promise<{ uri: string }>;
  requestReview(): Promise<void>;
  /** Opens the OEM store review page for the shared mainland Android package. */
  openCnStoreReview(): Promise<void>;

  startServer(options: any): Promise<any>;
  stopServer(): Promise<void>;
  readFileChunk(options: any): Promise<any>;
  isServerRunning(): Promise<{ running: boolean; }>;

  // NativeTts methods
  ttsProviderInitialize(options: { engineName: string, cacheDir: string, ttsEngineOptions: any }): Promise<{ available: boolean; }>;
  ttsGetVoices(options: { engineName: string }): Promise<{ voices: []; }>;
  ttsSetSettings(options: { rate?: number; volume?: number }): Promise<void>;
  ttsChangeProviderOptions(options: { engineName: string, ttsEngineOptions: any }): Promise<void>;
  ttsPlayerSetMetaData(options: { title?: string, coverUrl?: string }): Promise<void>;
  ttsPlayerStartPlay(options: { filePath?: string, textId?: string }): Promise<void>;
  ttsPlayerAction(options: { action: "pause" | "resume" | "stop" }): Promise<void>;
  ttsPlayerGetState(): Promise<{ speaking: boolean; paused: boolean }>;
  /** 按指定音色合成一段 mp3，不播放，也不改全书朗读队列和音色。 */
  ttsSynthesizeClip(options: { text: string; voiceName?: string; lang?: string }): Promise<{ audioBase64: string; mimeType: string }>;
  ttsProviderDispose(options: { engineName: string }): Promise<void>;
  resetTextAudios(): Promise<void>;
  ttsPlayerDispose(): Promise<void>;
  ttsDispose(): Promise<void>;
  addListener(eventName: "ttsPlayerStateChanged", listenerFunc: (state: { state: "start" | "pause" | "end" | "stop" | "loading" | "timeupdate" | "error", utterance: any, currentTime?: number }) => void): Promise<PluginListenerHandle>;
  addListener(eventName: "openFile", listenerFunc: (state: { uri: string, name: string, mimeType: string }) => void): Promise<PluginListenerHandle>;
}
