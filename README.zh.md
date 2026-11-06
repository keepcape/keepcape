<div align="center">
  <img src="public/logo.svg" alt="Keepcape" width="64" height="64" />
  <h1>Keepcape</h1>
  <p><strong>把难懂的地方讲明白的阅读器。</strong></p>
  <p>读到不懂的地方，先停在这一段。</p>
</div>

[English](README.md) | [中文](README.zh.md)

选中它。Keepcape按这一段的上下文讲明白，不离开原文泛泛而谈。弄懂了，再往下读。

<img src="docs/images/explain_light_en-us.gif" alt="卡住的地方，选中就能接着读。" />

## 一个词拦住时

**先查这个词，再往下读**

整段里就这一个词不认得。选中它，释义、读音和词性都按当前这句话来。看懂了，接着读。

<img src="docs/images/lookup_light_en-us.png" alt="按这一页的语境查词" />

## 还想再问时

**接着问，答案能回到原文**

解释或查完还不够，就深入了解。回答里会带上更多参考，点一下就回到原文对应的位置。

<img src="docs/images/ask_ai_light_en-us.png" alt="深入了解后，回答里的引用可以回到原文" />

## 其他功能

**翻译。** 选中即译；电子书还可以全文翻译、对照或只看译文。

**多窗口。** 一屏里同时打开两本。各自翻页、各自进度，对照时不用来回切换。

**朗读。** 从这一行读下去，眼睛累了也能接着听。

**多端同步。** 换手机或电脑，进度、划线、笔记和译文原样接上。

**多种排版。** 横排、竖排，也支持从右到左。按这本书的书写方向来排。

**字体。** 选用 Google 字体，或导入本机的字体文件。

## 在你已经在的地方读

网页、Windows、macOS、Linux、Android、iOS，或浏览器插件。书跟着你。

EPUB、PDF、MOBI、AZW3、TXT、FB2、HTML。

## 下载

- <img src="docs/images/platforms/web.svg" alt="" width="20" height="20" align="absmiddle" /> [网页版](https://www.keepcape.com/download) — 在线体验
- <img src="docs/images/platforms/windows.svg" alt="" width="20" height="20" align="absmiddle" /> [Windows](https://www.keepcape.com/download) — 微软应用商店，以及 x64 / ARM64 的下载 ZIP
- <img src="docs/images/platforms/apple.svg" alt="" width="20" height="20" align="absmiddle" /> [macOS](https://www.keepcape.com/download) — macOS App Store
- <img src="docs/images/platforms/linux.svg" alt="" width="20" height="20" align="absmiddle" /> [Linux](https://www.keepcape.com/download) — x64 / ARM64 的 .deb、.rpm、AppImage
- <img src="docs/images/platforms/android.svg" alt="" width="20" height="20" align="absmiddle" /> [Android](https://www.keepcape.com/download) — Google Play，以及 APK安装包
- <img src="docs/images/platforms/apple.svg" alt="" width="20" height="20" align="absmiddle" /> [iOS](https://www.keepcape.com/download) — Apple App Store
- <img src="docs/images/platforms/chrome.svg" alt="" width="20" height="20" align="absmiddle" /> [浏览器插件](https://www.keepcape.com/download) — Chrome 网上应用店、Edge 加载项

## 开发

这个仓库是阅读器宿主。阅读内核是单独的 MIT 包 `@foxycape/core`。导入一本书就能在本机阅读，不必登录。登录、同步、翻译和提问会请求 Keepcape 的接口。本仓库不包含可以自己运行的服务端。

需要 Node.js 18 或更新版本。

```bash
npm install
npm run dev
```

`public/config/appconfig.json` 和各端的 `appconfig.production.json` 已经填好并纳入仓库。`npm run dev` 只读 `public/config/appconfig.json`。各端正式打包还会读取对应目录里的 `appconfig.production.json`。

```bash
npm test
npm run typecheck
npm run build
npm run build:windows
npm run build:linux
npm run build:apple
```

不在 AGPL 范围内的第三方组件见 [NOTICE](NOTICE)。

---

成都铁飞鹰科技有限公司

Keepcape 采用 [GNU Affero 通用公共许可证 v3.0](LICENSE)。
