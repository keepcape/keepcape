import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import { DomNotifier } from '@/notifier/DomNotifier'
import { getHostContext } from '@/hostContext'
import { TextToSpeech } from '@/services/tts/TextToSpeech'
import type { ITextToSpeech } from '@/services/tts/ITextToSpeech'
import type { TtsPlayMetadata } from '@/services/tts/ITtsPlayer'
import { NativeEdgeTtsAudioProvider } from './tts/NativeEdgeTtsAudioProvider'
import { NativeTtsPlayer } from './tts/NativeTtsPlayer'
import { NativeFileVisitor } from './NativeFileVisitor'
import { joinRemoteCachePath } from '@/reader/remoteCachePath'
import { TTS_CACHE_DIR } from '@/services/tts/ttsCache'

const TTS_ARTWORK_DIR = 'tts-artwork'
const TTS_ARTWORK_FILE = 'cover.png'

export const createNativeTts = async (fileVisitor: NativeFileVisitor): Promise<ITextToSpeech> => {
  const ctx = getHostContext()
  const edge = new NativeEdgeTtsAudioProvider(ctx.storage.kv, () => fileVisitor.getCacheDirectory())
  await edge.initialize()
  const player = new NativeTtsPlayer({
    persistQueue: async (utterances) => {
      const cacheDir = `${joinRemoteCachePath(await fileVisitor.getCacheDirectory(), TTS_CACHE_DIR)}/`
      await fileVisitor.deleteDirectory(cacheDir).catch(() => undefined)
      const path = `${cacheDir}texts-${getRandomId(true)?.toLowerCase()}.json`
      return fileVisitor.saveTtsFile(
        new Blob([JSON.stringify(utterances)], { type: 'application/json' }),
        path,
      )
    },
  })
  const originalSetMetadata = player.setMetadata
  player.setMetadata = async (meta: TtsPlayMetadata) => {
    const coverUrl = await saveCoverUrl(fileVisitor, meta.cover)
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

const saveCoverUrl = async (fileVisitor: NativeFileVisitor, cover?: string | ArrayBuffer) => {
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
  const path = joinRemoteCachePath(joinRemoteCachePath(cacheDir, TTS_ARTWORK_DIR), TTS_ARTWORK_FILE)
  try {
    return await fileVisitor.saveTtsFile(blob, path)
  } catch {
    return undefined
  }
}
