## Version
The `version` field in package.json must be three numbers, for example `1.3.0`.
electron-builder's `appx.setBuildNumber` appends the fourth segment required by the store.

## Development
Install the Vue/Vite dependencies in `reader/` first, then install the Electron dependencies in this directory:

```
cd ../
npm install
cd src-electron
npm install
npm run dev
```

## Packaging
1. **Dependencies** If packaging fails, try installing all dependencies with `npm install`.

2. **Cache** A "no such file or directory" error may mean the Electron package cache is corrupted. Clear the cache folder, then package again. See https://github.com/electron-userland/electron-builder/issues/8687

    - macOS: `~/Library/Caches/electron`
    - Windows: `%LOCALAPPDATA%\electron\cache` or `%LOCALAPPDATA%\electron-builder\cache`
    - Linux: `~/.cache/electron` or `~/.cache/electron-builder`

3. **File format** Do not format the macOS permissions XML on Windows or Linux. Incorrect line endings will cause packaging to fail.

## Other notes
Debug Node.js with the `dev:debug` command.
