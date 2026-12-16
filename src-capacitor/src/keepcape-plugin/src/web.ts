import { WebPlugin } from '@capacitor/core';

import type { KeepcapeCapacitorPlugin } from './definitions';

export class KeepcapeCapacitorWeb extends WebPlugin implements KeepcapeCapacitorPlugin {
  loginWeChat(options: { appId: string; weixinUniversalLink: string; }): Promise<{ value: string; }> {
    throw new Error('Method not implemented.');
  }
  isWXAppInstalled(): Promise<{ installed: boolean; }> {
    throw new Error('Method not implemented.');
  }
  devicePixelRatio(): Promise<{ density: number; }> {
    throw new Error('Method not implemented.');
  }
  setSystemMenuDisabled(options: { disabled: boolean; }): Promise<void> {
    throw new Error('Method not implemented.');
  }
  clearSystemBarBackdrop(): Promise<void> {
    return Promise.resolve();
  }
  setSystemStatusBarHidden(_options: { hidden: boolean }): Promise<void> {
    return Promise.resolve();
  }
  pickFiles(options: { types?: string[]; limit?: number; }): Promise<{ files: { path?: string; name?: string; }[]; }> {
    throw new Error('Method not implemented.');
  }
  weChatPay(options: { appId: string; payRequestJson: string; }): Promise<{ value: string; }> {
    throw new Error('Method not implemented.');
  }
  aliPay(orderInfo: { orderInfo: string; }): Promise<{ result: string; payResult: number; }> {
    throw new Error('Method not implemented.');
  }
  googlePay(options: { appId: string; }): Promise<{ value: string; }> {
    throw new Error('Method not implemented.');
  }
  openFile(options: { url: string; name?: string; mimeType?: string; }): Promise<{ uri: string; name: string; mimeType: string; }> {
    throw new Error('Method not implemented.');
  }
  copyFile(_options: { url: string; fileName?: string; }): Promise<{ uri: string; }> {
    throw new Error('Method not implemented.');
  }
  appendFile(_options: { source: string; destination: string; }): Promise<{ bytes: number; }> {
    throw new Error('Method not implemented.');
  }
  startServer(options: any): Promise<any> {
    throw new Error('Method not implemented.');
  }
  stopServer(): Promise<void> {
    throw new Error('Method not implemented.');
  }
  readFileChunk(options: any): Promise<any> {
    throw new Error('Method not implemented.');
  }
  isServerRunning(): Promise<{ running: boolean; }> {
    throw new Error('Method not implemented.');
  }
  ttsProviderInitialize(options: { engineName: string; cacheDir: string; ttsEngineOptions: any; }): Promise<{ available: boolean; }> {
    throw new Error('Method not implemented.');
  }
  ttsGetVoices(options: { engineName: string; }): Promise<{ voices: []; }> {
    throw new Error('Method not implemented.');
  }
  ttsSetSettings(options: { rate?: number; volume?: number; }): Promise<void> {
    throw new Error('Method not implemented.');
  }
  ttsChangeProviderOptions(options: { engineName: string; ttsEngineOptions: any; }): Promise<void> {
    throw new Error('Method not implemented.');
  }
  ttsPlayerSetMetaData(options: { title?: string; coverUrl?: string; }): Promise<void> {
    throw new Error('Method not implemented.');
  }
  ttsPlayerStartPlay(options: { filePath?: string; textId?: string; }): Promise<void> {
    throw new Error('Method not implemented.');
  }
  ttsPlayerAction(options: { action: 'pause' | 'resume' | 'stop'; }): Promise<void> {
    throw new Error('Method not implemented.');
  }
  ttsPlayerGetState(): Promise<{ speaking: boolean; paused: boolean; }> {
    throw new Error('Method not implemented.');
  }
  ttsSynthesizeClip(_options: { text: string; voiceName?: string; lang?: string }): Promise<{ audioBase64: string; mimeType: string }> {
    throw new Error('Method not implemented.');
  }
  ttsProviderDispose(options: { engineName: string; }): Promise<void> {
    throw new Error('Method not implemented.');
  }
  resetTextAudios(): Promise<void> {
    throw new Error('Method not implemented.');
  }
  ttsPlayerDispose(): Promise<void> {
    throw new Error('Method not implemented.');
  }
  ttsDispose(): Promise<void> {
    throw new Error('Method not implemented.');
  }

   showFileInNativeApp(options: { url: string; }): Promise<void> {
    throw new Error('Method not implemented.');
  }

  statUri(options: { url: string; }): Promise<{ size: number; name: string; }> {
    throw new Error('Method not implemented.');
  }

  copyImageToClipboard(_options: { data: string; mimeType?: string; }): Promise<void> {
    throw new Error('Method not implemented.');
  }

  saveImageToGallery(_options: { data: string; fileName?: string; mimeType?: string; }): Promise<{ uri: string; }> {
    throw new Error('Method not implemented.');
  }

  requestReview(): Promise<void> {
    return Promise.resolve();
  }

  openCnStoreReview(): Promise<void> {
    return Promise.reject(new Error('Store review is not available'));
  }
}
