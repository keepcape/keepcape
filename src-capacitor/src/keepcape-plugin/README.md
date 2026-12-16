# keepcape-plugin

keepcape local plugin

## Install

```bash
npm install keepcape-plugin
npx cap sync
```

## API

<docgen-index>

* [`loginWeChat(...)`](#loginwechat)
* [`isWXAppInstalled()`](#iswxappinstalled)
* [`devicePixelRatio()`](#devicepixelratio)
* [`setSystemMenuDisabled(...)`](#setsystemmenudisabled)
* [`clearSystemBarBackdrop()`](#clearsystembarbackdrop)
* [`setSystemStatusBarHidden(...)`](#setsystemstatusbarhidden)
* [`pickFiles(...)`](#pickfiles)
* [`weChatPay(...)`](#wechatpay)
* [`aliPay(...)`](#alipay)
* [`googlePay(...)`](#googlepay)
* [`openFile(...)`](#openfile)
* [`copyFile(...)`](#copyfile)
* [`appendFile(...)`](#appendfile)
* [`showFileInNativeApp(...)`](#showfileinnativeapp)
* [`statUri(...)`](#staturi)
* [`copyImageToClipboard(...)`](#copyimagetoclipboard)
* [`saveImageToGallery(...)`](#saveimagetogallery)
* [`requestReview()`](#requestreview)
* [`openCnStoreReview()`](#opencnstorereview)
* [`startServer(...)`](#startserver)
* [`stopServer()`](#stopserver)
* [`readFileChunk(...)`](#readfilechunk)
* [`isServerRunning()`](#isserverrunning)
* [`ttsProviderInitialize(...)`](#ttsproviderinitialize)
* [`ttsGetVoices(...)`](#ttsgetvoices)
* [`ttsSetSettings(...)`](#ttssetsettings)
* [`ttsChangeProviderOptions(...)`](#ttschangeprovideroptions)
* [`ttsPlayerSetMetaData(...)`](#ttsplayersetmetadata)
* [`ttsPlayerStartPlay(...)`](#ttsplayerstartplay)
* [`ttsPlayerAction(...)`](#ttsplayeraction)
* [`ttsPlayerGetState()`](#ttsplayergetstate)
* [`ttsSynthesizeClip(...)`](#ttssynthesizeclip)
* [`ttsProviderDispose(...)`](#ttsproviderdispose)
* [`resetTextAudios()`](#resettextaudios)
* [`ttsPlayerDispose()`](#ttsplayerdispose)
* [`ttsDispose()`](#ttsdispose)
* [`addListener('ttsPlayerStateChanged', ...)`](#addlistenerttsplayerstatechanged-)
* [`addListener('openFile', ...)`](#addlisteneropenfile-)
* [Interfaces](#interfaces)

</docgen-index>

<docgen-api>
<!--Update the source file JSDoc comments and rerun docgen to update the docs below-->

### loginWeChat(...)

```typescript
loginWeChat(options: { appId: string; weixinUniversalLink: string; }) => Promise<{ value: string; }>
```

| Param         | Type                                                         |
| ------------- | ------------------------------------------------------------ |
| **`options`** | <code>{ appId: string; weixinUniversalLink: string; }</code> |

**Returns:** <code>Promise&lt;{ value: string; }&gt;</code>

--------------------


### isWXAppInstalled()

```typescript
isWXAppInstalled() => Promise<{ installed: boolean; }>
```

**Returns:** <code>Promise&lt;{ installed: boolean; }&gt;</code>

--------------------


### devicePixelRatio()

```typescript
devicePixelRatio() => Promise<{ density: number; }>
```

**Returns:** <code>Promise&lt;{ density: number; }&gt;</code>

--------------------


### setSystemMenuDisabled(...)

```typescript
setSystemMenuDisabled(options: { disabled: boolean; }) => Promise<void>
```

| Param         | Type                                |
| ------------- | ----------------------------------- |
| **`options`** | <code>{ disabled: boolean; }</code> |

--------------------


### clearSystemBarBackdrop()

```typescript
clearSystemBarBackdrop() => Promise<void>
```

Drop the native black/white backdrop Safe Area paints behind the system bars.

--------------------


### setSystemStatusBarHidden(...)

```typescript
setSystemStatusBarHidden(options: { hidden: boolean; }) => Promise<void>
```

Hide the status bar drawing and keep the top safe-area slot.

| Param         | Type                              |
| ------------- | --------------------------------- |
| **`options`** | <code>{ hidden: boolean; }</code> |

--------------------


### pickFiles(...)

```typescript
pickFiles(options: { types?: string[]; limit?: number; }) => Promise<{ files: { path?: string; name?: string; }[]; }>
```

| Param         | Type                                               |
| ------------- | -------------------------------------------------- |
| **`options`** | <code>{ types?: string[]; limit?: number; }</code> |

**Returns:** <code>Promise&lt;{ files: { path?: string; name?: string; }[]; }&gt;</code>

--------------------


### weChatPay(...)

```typescript
weChatPay(options: { appId: string; payRequestJson: string; }) => Promise<{ value: string; }>
```

| Param         | Type                                                    |
| ------------- | ------------------------------------------------------- |
| **`options`** | <code>{ appId: string; payRequestJson: string; }</code> |

**Returns:** <code>Promise&lt;{ value: string; }&gt;</code>

--------------------


### aliPay(...)

```typescript
aliPay(orderInfo: { orderInfo: string; }) => Promise<{ result: string; payResult: number; }>
```

| Param           | Type                                |
| --------------- | ----------------------------------- |
| **`orderInfo`** | <code>{ orderInfo: string; }</code> |

**Returns:** <code>Promise&lt;{ result: string; payResult: number; }&gt;</code>

--------------------


### googlePay(...)

```typescript
googlePay(options: { appId: string; }) => Promise<{ value: string; }>
```

| Param         | Type                            |
| ------------- | ------------------------------- |
| **`options`** | <code>{ appId: string; }</code> |

**Returns:** <code>Promise&lt;{ value: string; }&gt;</code>

--------------------


### openFile(...)

```typescript
openFile(options: { url: string; name?: string; mimeType?: string; }) => Promise<{ uri: string; name: string; mimeType: string; }>
```

| Param         | Type                                                            |
| ------------- | --------------------------------------------------------------- |
| **`options`** | <code>{ url: string; name?: string; mimeType?: string; }</code> |

**Returns:** <code>Promise&lt;{ uri: string; name: string; mimeType: string; }&gt;</code>

--------------------


### copyFile(...)

```typescript
copyFile(options: { url: string; fileName?: string; }) => Promise<{ uri: string; }>
```

Stream a local file into app storage. Bytes stay on the native side.

| Param         | Type                                             |
| ------------- | ------------------------------------------------ |
| **`options`** | <code>{ url: string; fileName?: string; }</code> |

**Returns:** <code>Promise&lt;{ uri: string; }&gt;</code>

--------------------


### appendFile(...)

```typescript
appendFile(options: { source: string; destination: string; }) => Promise<{ bytes: number; }>
```

Append one local file onto another in 1MB buffers. Bytes stay on the native side.

| Param         | Type                                                  |
| ------------- | ----------------------------------------------------- |
| **`options`** | <code>{ source: string; destination: string; }</code> |

**Returns:** <code>Promise&lt;{ bytes: number; }&gt;</code>

--------------------


### showFileInNativeApp(...)

```typescript
showFileInNativeApp(options: { url: string; }) => Promise<void>
```

| Param         | Type                          |
| ------------- | ----------------------------- |
| **`options`** | <code>{ url: string; }</code> |

--------------------


### statUri(...)

```typescript
statUri(options: { url: string; }) => Promise<{ size: number; name: string; }>
```

| Param         | Type                          |
| ------------- | ----------------------------- |
| **`options`** | <code>{ url: string; }</code> |

**Returns:** <code>Promise&lt;{ size: number; name: string; }&gt;</code>

--------------------


### copyImageToClipboard(...)

```typescript
copyImageToClipboard(options: { data: string; mimeType?: string; }) => Promise<void>
```

| Param         | Type                                              |
| ------------- | ------------------------------------------------- |
| **`options`** | <code>{ data: string; mimeType?: string; }</code> |

--------------------


### saveImageToGallery(...)

```typescript
saveImageToGallery(options: { data: string; fileName?: string; mimeType?: string; }) => Promise<{ uri: string; }>
```

| Param         | Type                                                                 |
| ------------- | -------------------------------------------------------------------- |
| **`options`** | <code>{ data: string; fileName?: string; mimeType?: string; }</code> |

**Returns:** <code>Promise&lt;{ uri: string; }&gt;</code>

--------------------


### requestReview()

```typescript
requestReview() => Promise<void>
```

--------------------


### openCnStoreReview()

```typescript
openCnStoreReview() => Promise<void>
```

Opens the OEM store review page for the shared mainland Android package.

--------------------


### startServer(...)

```typescript
startServer(options: any) => Promise<any>
```

| Param         | Type             |
| ------------- | ---------------- |
| **`options`** | <code>any</code> |

**Returns:** <code>Promise&lt;any&gt;</code>

--------------------


### stopServer()

```typescript
stopServer() => Promise<void>
```

--------------------


### readFileChunk(...)

```typescript
readFileChunk(options: any) => Promise<any>
```

| Param         | Type             |
| ------------- | ---------------- |
| **`options`** | <code>any</code> |

**Returns:** <code>Promise&lt;any&gt;</code>

--------------------


### isServerRunning()

```typescript
isServerRunning() => Promise<{ running: boolean; }>
```

**Returns:** <code>Promise&lt;{ running: boolean; }&gt;</code>

--------------------


### ttsProviderInitialize(...)

```typescript
ttsProviderInitialize(options: { engineName: string; cacheDir: string; ttsEngineOptions: any; }) => Promise<{ available: boolean; }>
```

| Param         | Type                                                                          |
| ------------- | ----------------------------------------------------------------------------- |
| **`options`** | <code>{ engineName: string; cacheDir: string; ttsEngineOptions: any; }</code> |

**Returns:** <code>Promise&lt;{ available: boolean; }&gt;</code>

--------------------


### ttsGetVoices(...)

```typescript
ttsGetVoices(options: { engineName: string; }) => Promise<{ voices: []; }>
```

| Param         | Type                                 |
| ------------- | ------------------------------------ |
| **`options`** | <code>{ engineName: string; }</code> |

**Returns:** <code>Promise&lt;{ voices: []; }&gt;</code>

--------------------


### ttsSetSettings(...)

```typescript
ttsSetSettings(options: { rate?: number; volume?: number; }) => Promise<void>
```

| Param         | Type                                             |
| ------------- | ------------------------------------------------ |
| **`options`** | <code>{ rate?: number; volume?: number; }</code> |

--------------------


### ttsChangeProviderOptions(...)

```typescript
ttsChangeProviderOptions(options: { engineName: string; ttsEngineOptions: any; }) => Promise<void>
```

| Param         | Type                                                        |
| ------------- | ----------------------------------------------------------- |
| **`options`** | <code>{ engineName: string; ttsEngineOptions: any; }</code> |

--------------------


### ttsPlayerSetMetaData(...)

```typescript
ttsPlayerSetMetaData(options: { title?: string; coverUrl?: string; }) => Promise<void>
```

| Param         | Type                                                |
| ------------- | --------------------------------------------------- |
| **`options`** | <code>{ title?: string; coverUrl?: string; }</code> |

--------------------


### ttsPlayerStartPlay(...)

```typescript
ttsPlayerStartPlay(options: { filePath?: string; textId?: string; }) => Promise<void>
```

| Param         | Type                                                 |
| ------------- | ---------------------------------------------------- |
| **`options`** | <code>{ filePath?: string; textId?: string; }</code> |

--------------------


### ttsPlayerAction(...)

```typescript
ttsPlayerAction(options: { action: "pause" | "resume" | "stop"; }) => Promise<void>
```

| Param         | Type                                                    |
| ------------- | ------------------------------------------------------- |
| **`options`** | <code>{ action: 'pause' \| 'resume' \| 'stop'; }</code> |

--------------------


### ttsPlayerGetState()

```typescript
ttsPlayerGetState() => Promise<{ speaking: boolean; paused: boolean; }>
```

**Returns:** <code>Promise&lt;{ speaking: boolean; paused: boolean; }&gt;</code>

--------------------


### ttsSynthesizeClip(...)

```typescript
ttsSynthesizeClip(options: { text: string; voiceName?: string; lang?: string; }) => Promise<{ audioBase64: string; mimeType: string; }>
```

按指定音色合成一段 mp3，不播放，也不改全书朗读队列和音色。

| Param         | Type                                                              |
| ------------- | ----------------------------------------------------------------- |
| **`options`** | <code>{ text: string; voiceName?: string; lang?: string; }</code> |

**Returns:** <code>Promise&lt;{ audioBase64: string; mimeType: string; }&gt;</code>

--------------------


### ttsProviderDispose(...)

```typescript
ttsProviderDispose(options: { engineName: string; }) => Promise<void>
```

| Param         | Type                                 |
| ------------- | ------------------------------------ |
| **`options`** | <code>{ engineName: string; }</code> |

--------------------


### resetTextAudios()

```typescript
resetTextAudios() => Promise<void>
```

--------------------


### ttsPlayerDispose()

```typescript
ttsPlayerDispose() => Promise<void>
```

--------------------


### ttsDispose()

```typescript
ttsDispose() => Promise<void>
```

--------------------


### addListener('ttsPlayerStateChanged', ...)

```typescript
addListener(eventName: "ttsPlayerStateChanged", listenerFunc: (state: { state: "start" | "pause" | "end" | "stop" | "loading" | "timeupdate" | "error"; utterance: any; currentTime?: number | undefined; }) => void) => Promise<PluginListenerHandle>
```

| Param              | Type                                                                                                                                                             |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`eventName`**    | <code>'ttsPlayerStateChanged'</code>                                                                                                                             |
| **`listenerFunc`** | <code>(state: { state: 'error' \| 'pause' \| 'stop' \| 'start' \| 'end' \| 'loading' \| 'timeupdate'; utterance: any; currentTime?: number; }) =&gt; void</code> |

**Returns:** <code>Promise&lt;<a href="#pluginlistenerhandle">PluginListenerHandle</a>&gt;</code>

--------------------


### addListener('openFile', ...)

```typescript
addListener(eventName: "openFile", listenerFunc: (state: { uri: string; name: string; mimeType: string; }) => void) => Promise<PluginListenerHandle>
```

| Param              | Type                                                                              |
| ------------------ | --------------------------------------------------------------------------------- |
| **`eventName`**    | <code>'openFile'</code>                                                           |
| **`listenerFunc`** | <code>(state: { uri: string; name: string; mimeType: string; }) =&gt; void</code> |

**Returns:** <code>Promise&lt;<a href="#pluginlistenerhandle">PluginListenerHandle</a>&gt;</code>

--------------------


### Interfaces


#### PluginListenerHandle

| Prop         | Type                                      |
| ------------ | ----------------------------------------- |
| **`remove`** | <code>() =&gt; Promise&lt;void&gt;</code> |

</docgen-api>
