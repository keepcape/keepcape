import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import { DomNotifier } from '@/notifier/DomNotifier'
import { getHostContext } from '@/hostContext'
import { TextToSpeech } from '@/services/tts/TextToSpeech'
import type { ITextToSpeech } from '@/services/tts/ITextToSpeech'
import type { TtsPlayMetadata } from '@/services/tts/ITtsPlayer'
import type { IFileVisitor } from '@/fileVisitor'
import { joinRemoteCachePath } from '@/reader/remoteCachePath'
import { TTS_CACHE_DIR } from '@/services/tts/ttsCache'
import { HarmonyEdgeTtsAudioProvider } from './tts/HarmonyEdgeTtsAudioProvider'
import { HarmonyTtsPlayer } from './tts/HarmonyTtsPlayer'

const TTS_ARTWORK_DIR = 'tts-artwork'

export const createHarmonyTts = async (fileVisitor: IFileVisitor): Promise<ITextToSpeech> => {
  const ctx = getHostContext()
  const edge = new HarmonyEdgeTtsAudioProvider(ctx.storage.kv, () => fileVisitor.getCacheDirectory())
  await edge.initialize()
  const player = new HarmonyTtsPlayer({
    persistQueue: async (utterances) => {
      const cacheDir = joinRemoteCachePath(await fileVisitor.getCacheDirectory(), TTS_CACHE_DIR).replace(/\/+$/, '')
      await fileVisitor.deleteDirectory(cacheDir).catch(() => undefined)
      const path = `${cacheDir}/texts-${getRandomId(true)?.toLowerCase()}.json`
      return fileVisitor.saveFile(
        new Blob([JSON.stringify(utterances)], { type: 'application/json' }),
        path,
        { opfs: true },
      )
    },
  })
  let previousArtwork = ''
  const originalSetMetadata = player.setMetadata
  player.setMetadata = async (meta: TtsPlayMetadata) => {
    const coverUrl = await saveCoverUrl(fileVisitor, meta.cover)
    if (coverUrl && previousArtwork && previousArtwork !== coverUrl) {
      await fileVisitor.deleteFile(previousArtwork).catch(() => undefined)
    }
    if (coverUrl) {
      previousArtwork = coverUrl
    }
    await originalSetMetadata?.({ title: meta.title, cover: coverUrl })
  }
  const notifier = new DomNotifier()
  return new TextToSpeech({
    storage: ctx.storage.kv,
    events: ctx.events,
    notifier,
    getText: (key, defaultText) => ctx.locale.getText(key, defaultText),
    audioProviders: [edge],
    players: [player],
  })
}

const saveCoverUrl = async (fileVisitor: IFileVisitor, cover?: string | ArrayBuffer) => {
  if (!cover) {
    return undefined
  }
  let blob: Blob | undefined
  if (typeof cover === 'string') {
    blob = await fetch(cover).then((res) => res.blob()).catch(() => undefined)
  } else {
    blob = new Blob([cover], { type: 'image/jpeg' })
  }
  if (!blob || blob.size === 0) {
    return undefined
  }
  const cacheDir = await fileVisitor.getCacheDirectory()
  const fileName = `cover-${getRandomId(true)?.toLowerCase() || 'tts'}.png`
  const path = joinRemoteCachePath(joinRemoteCachePath(cacheDir, TTS_ARTWORK_DIR), fileName)
  try {
    return await fileVisitor.saveFile(blob, path, { opfs: true })
  } catch {
    return undefined
  }
}
