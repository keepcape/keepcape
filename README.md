<div align="center">
  <img src="public/logo.svg" alt="Keepcape" width="64" height="64" />
  <h1>Keepcape</h1>
  <p><strong>A reader that makes the hard parts clear.</strong></p>
  <p>When a passage stops you, stay with it.</p>
</div>

[English](README.md) | [中文](README.zh.md)

Select it. Keepcape makes it clear from the passage's context, not in general terms apart from the text. Then you read on.

<img src="docs/images/explain_light_en-us.gif" alt="Select the hard part, then keep reading." />

## When a word stops you

**Look this word up, then read on.**

The passage is clear except this one word. Select it. The sense, pronunciation, and part of speech stay with this sentence. Then you read on.

<img src="docs/images/lookup_light_en-us.png" alt="Look up a word in the context of this page" />

## When you still want to ask

**Ask further. The answer can take you back.**

When the explanation or the lookup is not enough, learn more. The reply brings more of the book with it, and a click returns you to that place in the text.

<img src="docs/images/ask_ai_light_en-us.png" alt="Learn more, with a citation you can open in the book" />

## Other features

**Translate.** Translate a selection. For ebooks, also translate the whole book, read side by side, or read the translation alone.

**Multiple windows.** Open two books on one screen. Each turns its own pages and keeps its own place, so you can compare them without switching back and forth.

**Listen.** Have it read from this line, so you can keep going when your eyes are tired.

**Sync.** Switch between phone and computer. Progress, highlights, notes, and translations pick up where you left them.

**Layout.** Horizontal or vertical, including right to left. The page follows how the book is written.

**Fonts.** Choose a Google font, or import a font file from your computer.

## Read where you already are

Web, Windows, macOS, Linux, Android, iOS, or a browser extension. The book stays with you.

EPUB, PDF, MOBI, AZW3, TXT, FB2, HTML.

## Download

- <img src="docs/images/platforms/web.svg" alt="" width="20" height="20" align="absmiddle" /> [Web](https://www.keepcape.com/download) — Try it online
- <img src="docs/images/platforms/windows.svg" alt="" width="20" height="20" align="absmiddle" /> [Windows](https://www.keepcape.com/download) — Microsoft Store, or ZIP for x64 and ARM64
- <img src="docs/images/platforms/apple.svg" alt="" width="20" height="20" align="absmiddle" /> [macOS](https://www.keepcape.com/download) — macOS App Store
- <img src="docs/images/platforms/linux.svg" alt="" width="20" height="20" align="absmiddle" /> [Linux](https://www.keepcape.com/download) — .deb, .rpm, and AppImage for x64 and ARM64
- <img src="docs/images/platforms/android.svg" alt="" width="20" height="20" align="absmiddle" /> [Android](https://www.keepcape.com/download) — Google Play, or an APK installer
- <img src="docs/images/platforms/apple.svg" alt="" width="20" height="20" align="absmiddle" /> [iOS](https://www.keepcape.com/download) — Apple App Store
- <img src="docs/images/platforms/chrome.svg" alt="" width="20" height="20" align="absmiddle" /> [Browser extension](https://www.keepcape.com/download) — Chrome Web Store and Edge Add-ons

## Develop

This repository is the reader host. The reading kernel is the separate MIT package `@foxycape/core`. Import a book and read it on this machine without an account. Sign-in, sync, translation, and questions call Keepcape’s API. This repository does not include a server you can run yourself.

Node.js 18 or newer.

```bash
npm install
npm run dev
```

`public/config/appconfig.json` and each platform’s `appconfig.production.json` are filled in and committed. `npm run dev` reads only `public/config/appconfig.json`. Packaged builds also read `appconfig.production.json` in that platform’s directory.

```bash
npm test
npm run typecheck
npm run build
npm run build:windows
npm run build:linux
npm run build:apple
```

Third-party components that are not under the AGPL are listed in [NOTICE](NOTICE).

---

Chengdu Tiefeiying Technology Co., Ltd.

Keepcape is licensed under the [GNU Affero General Public License v3.0](LICENSE).
