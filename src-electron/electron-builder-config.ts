import { createReadStream, createWriteStream } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { Configuration, type AfterPackContext, type BuildResult } from 'app-builder-lib'
import readerPkg from '../package.json'

const crc32Table = Uint32Array.from({ length: 256 }, (_, index) => {
    let crc = index
    for (let bit = 0; bit < 8; bit += 1) {
        const next = (crc & 1) === 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1
        crc = next
    }
    return crc >>> 0
})

const updateCrc32 = (crc: number, chunk: Buffer): number => {
    let next = crc
    for (let index = 0; index < chunk.length; index += 1) {
        next = crc32Table[(next ^ chunk[index]!) & 0xff]! ^ (next >>> 8)
    }
    return next >>> 0
}

const hashFileCrc32 = async (filePath: string): Promise<number> => {
    let crc = 0xffffffff
    await new Promise<void>((resolve, reject) => {
        const input = createReadStream(filePath)
        input.on('data', (chunk: Buffer) => {
            crc = updateCrc32(crc, chunk)
        })
        input.on('error', reject)
        input.on('end', () => {
            resolve()
        })
    })
    return (crc ^ 0xffffffff) >>> 0
}

const dosDateTime = (date: Date): { time: number; day: number } => ({
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    day: ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
})

/** 不压缩，只把安装包套进 zip。自动更新仍使用原来的 exe。 */
const writeStoredZip = async (sourcePath: string, zipPath: string): Promise<void> => {
    const nameBytes = Buffer.from(path.basename(sourcePath))
    if (nameBytes.length > 0xffff) {
        throw new Error(`Installer name is too long to zip: ${sourcePath}`)
    }
    const { size } = await fs.stat(sourcePath)
    if (!Number.isSafeInteger(size) || size > 0xffffffff) {
        throw new Error(`Installer is too large to zip: ${sourcePath}`)
    }
    const crc = await hashFileCrc32(sourcePath)
    const stamp = dosDateTime(new Date())
    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4)
    localHeader.writeUInt16LE(0, 8)
    localHeader.writeUInt16LE(stamp.time, 10)
    localHeader.writeUInt16LE(stamp.day, 12)
    localHeader.writeUInt32LE(crc, 14)
    localHeader.writeUInt32LE(size, 18)
    localHeader.writeUInt32LE(size, 22)
    localHeader.writeUInt16LE(nameBytes.length, 26)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE(20, 4)
    centralHeader.writeUInt16LE(20, 6)
    centralHeader.writeUInt16LE(stamp.time, 12)
    centralHeader.writeUInt16LE(stamp.day, 14)
    centralHeader.writeUInt32LE(crc, 16)
    centralHeader.writeUInt32LE(size, 20)
    centralHeader.writeUInt32LE(size, 24)
    centralHeader.writeUInt16LE(nameBytes.length, 28)

    const endRecord = Buffer.alloc(22)
    endRecord.writeUInt32LE(0x06054b50, 0)
    endRecord.writeUInt16LE(1, 8)
    endRecord.writeUInt16LE(1, 10)
    endRecord.writeUInt32LE(46 + nameBytes.length, 12)
    endRecord.writeUInt32LE(30 + nameBytes.length + size, 16)

    await new Promise<void>((resolve, reject) => {
        const output = createWriteStream(zipPath)
        const fail = (error: Error) => {
            output.destroy()
            reject(error)
        }
        output.on('error', fail)
        output.write(localHeader)
        output.write(nameBytes)
        const input = createReadStream(sourcePath)
        input.on('error', fail)
        input.on('end', () => {
            output.write(centralHeader)
            output.write(nameBytes)
            output.end(endRecord, () => {
                resolve()
            })
        })
        input.pipe(output, { end: false })
    })
}

const zipNsisInstallers = async (result: BuildResult): Promise<string[]> => {
    const installers = result.artifactPaths.filter((artifactPath) => artifactPath.toLowerCase().endsWith('.exe'))
    const zipPaths: string[] = []
    for (const installerPath of installers) {
        const zipPath = installerPath.replace(/\.exe$/i, '.zip')
        await fs.rm(zipPath, { force: true })
        await writeStoredZip(installerPath, zipPath)
        zipPaths.push(zipPath)
    }
    return zipPaths
}

const webGpuCompilerFiles = new Set([
    'dxcompiler.dll',
    'dxil.dll',
    'libdxcompiler.so',
    'libdxil.so',
    'libdxcompiler.dylib',
    'libdxil.dylib',
])

const pruneDirectory = async (dir: string): Promise<void> => {
    let entries
    try {
        entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
        return
    }
    await Promise.all(entries.map(async (entry) => {
        const fullPath = path.join(dir, entry.name)
        if (entry.isDirectory()) {
            await pruneDirectory(fullPath)
            return
        }
        if (webGpuCompilerFiles.has(entry.name.toLowerCase())) {
            await fs.rm(fullPath, { force: true })
        }
    }))
}

const pruneElectronRuntime = async (context: AfterPackContext) => {
    await pruneDirectory(context.appOutDir)
}

const config: Configuration = {
    extraMetadata: {
        version: readerPkg.version,
    },
    asar: true,
    productName: 'Keepcape',//不能有空格，否则linux会找不到图标
    appId: 'com.keepcape.reader',
    directories: {
        output: 'out'
    },
    asarUnpack: "**\\*.{node,dll}",
    files: [
        ".vite/**/*",
        "package.json",
        "!**/*.map",
        "!**/.history/**",
        // Vite 构建期的原生绑定不属于应用运行时。若被打进包，x64 与 arm64 会带上同一份 Mach-O，universal 合并会失败。
        "!node_modules/@rolldown/**",
        "!node_modules/rolldown/**",
        "!node_modules/@tailwindcss/**",
        "!node_modules/lightningcss/**",
        "!node_modules/lightningcss-*/**",
    ],
    afterPack: pruneElectronRuntime,
    afterAllArtifactBuild: zipNsisInstallers,
    electronLanguages: ["en-US", "zh-CN", "zh-TW", "ja", "ko"],
    mac: {
        icon: "./icons/icon.icns",
        target: [
            "mas"
        ],
        artifactName: '${productName}-${version}-${arch}.${ext}',
        extendInfo: {
            ElectronTeamID: 'TU745539V7',
            ITSAppUsesNonExemptEncryption: 'NO',
            LSMultipleInstancesProhibited: true,
        },
        asarUnpack: [
            '**/*.node',
        ],
        fileAssociations: [
            {
                ext: "epub",
                mimeType: "application/epub+zip",
                role: "Viewer"
            },
            {
                ext: "pdf",
                mimeType: "application/pdf",
                role: "Viewer"
            },
            {
                ext: "fb2",
                mimeType: "application/x-fictionbook+xml",
                role: "Viewer"
            },
            {
                ext: "mobi",
                mimeType: "application/x-mobipocket-ebook",
                role: "Viewer"
            },
            {
                ext: "azw3",
                mimeType: "application/vnd.amazon.ebook",
                role: "Viewer"
            }
        ],
        notarize: true
    },
    mas: {
        notarize: false,
        hardenedRuntime: false,
        gatekeeperAssess: false,
        entitlements: 'macos/entitlements.mas.plist',
        entitlementsInherit: 'macos/entitlements.mas.child.plist',
        entitlementsLoginHelper: 'macos/entitlements.mas.loginhelper.plist',
        provisioningProfile: '../../keys/macos/keepcape_macos_distribution.provisionprofile',
    },
    masDev: {
        notarize: false,
        hardenedRuntime: false,
        gatekeeperAssess: false,
        entitlements: 'macos/entitlements.mas.plist',
        entitlementsInherit: 'macos/entitlements.mas.child.plist',
        entitlementsLoginHelper: 'macos/entitlements.mas.loginhelper.plist',
        provisioningProfile: '../../keys/macos/keepcape_macos_development.provisionprofile',
    },
    dmg: {
        sign: true,
    },
    win: {
        target: ['appx','nsis'],
        icon: "./icons/icon.ico",
        fileAssociations: [
            {
                ext: "epub",
                name: "Keepcape.epub",
                mimeType: "application/epub+zip"
            },
            {
                ext: "pdf",
                name: "Keepcape.pdf",
                mimeType: "application/pdf"
            },
            {
                ext: "fb2",
                name: "Keepcape.fb2",
                mimeType: "application/x-fictionbook+xml"
            },
            {
                ext: "mobi",
                name: "Keepcape.mobi",
                mimeType: "application/x-mobipocket-ebook"
            },
            {
                ext: "azw3",
                name: "Keepcape.azw3",
                mimeType: "application/vnd.amazon.ebook"
            }
        ],
        artifactName: '${productName}-${version}-${arch}.${ext}',
    },
    appx: {
        identityName: "3E5275F4.Keepcape",
        publisher: "CN=D80A48F8-B6CC-4888-B854-15E57F32316A",
        backgroundColor: 'transparent',
        displayName: 'Keepcape',
        publisherDisplayName: '成都铁飞鹰科技有限公司',
        applicationId: 'keepcapereader',
        showNameOnTiles: true,
        setBuildNumber: true,
        languages: [
            "en-us",
            "ar-sa",
            "de-de",
            "es-es",
            "fr-fr",
            "hi-in",
            "id-id",
            "it-it",
            "ja-jp",
            "ko-kr",
            "nl-nl",
            "pl-pl",
            "pt-br",
            "pt-pt",
            "ru-ru",
            "th-th",
            "tr-tr",
            "uk-ua",
            "vi-vn",
            "zh-cn",
            "zh-tw",
        ],
    },
    nsis: {
        oneClick: false,
        createDesktopShortcut: 'always',
        allowToChangeInstallationDirectory: true,
    },
    linux: {
        target: ['deb','rpm','appImage'],
        icon: "./icons/linux",
        category: 'Utility',   
        syncDesktopName:true,
        fileAssociations: [
            {
                ext: "epub",
                mimeType: "application/epub+zip"
            },
            {
                ext: "pdf",
                mimeType: "application/pdf"
            },
            {
                ext: "fb2",
                mimeType: "application/x-fictionbook+xml"
            },
            {
                ext: "mobi",
                mimeType: "application/x-mobipocket-ebook"
            },
            {
                ext: "azw3",
                mimeType: "application/vnd.amazon.ebook"
            }
        ],
        artifactName: '${productName}-${version}-${arch}.${ext}'
    },
    deb: {

    },
    rpm:{
        
    },

    appImage: {
    },
    publish: [
        {
            provider: 'generic',
            url: 'https://cdn.tiefeiying.com/keepcape/auto-updates'
        }
    ],
    electronDownload: {
        mirrorOptions: {
            mirror: "https://npmmirror.com/mirrors/electron/",
        },
    },
}
export default config;
