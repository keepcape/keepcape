import { createReadStream, cpSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { extname, join, relative, resolve, sep } from 'node:path'
import type { Connect, Plugin, ResolvedConfig } from 'vite'

const WORKER_RELATIVE = 'legacy/build/pdf.worker.min.mjs'
const WORKER_PUBLIC_NAME = 'pdf.worker.min.mjs'

const MIME_BY_EXT: Record<string, string> = {
  '.mjs': 'text/javascript',
  '.js': 'text/javascript',
  '.bcmap': 'application/octet-stream',
  '.pfb': 'application/x-font-type1',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.txt': 'text/plain',
  '.wasm': 'application/wasm',
  '.icc': 'application/vnd.iccprofile',
}

type CopyPdfjsAssetsOptions = {
  corePdfjsDir: string
}

const resolvePdfjsFile = (corePdfjsDir: string, requestPath: string) => {
  const relativePath = requestPath === WORKER_PUBLIC_NAME ? WORKER_RELATIVE : requestPath
  const file = resolve(corePdfjsDir, relativePath)
  const fromRoot = relative(corePdfjsDir, file)
  if (!fromRoot || fromRoot.startsWith(`..${sep}`) || fromRoot === '..') {
    return undefined
  }
  if (!existsSync(file) || !statSync(file).isFile()) {
    return undefined
  }
  return file
}

const copyPdfjsAssets = (corePdfjsDir: string, outDir: string) => {
  if (!existsSync(corePdfjsDir)) {
    throw new Error(`pdfjs not found at ${corePdfjsDir}`)
  }

  const workerFrom = join(corePdfjsDir, WORKER_RELATIVE)
  if (!existsSync(workerFrom)) {
    throw new Error(`pdf.js worker not found at ${workerFrom}`)
  }

  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  cpSync(join(corePdfjsDir, 'cmaps'), join(outDir, 'cmaps'), { recursive: true })
  cpSync(join(corePdfjsDir, 'standard_fonts'), join(outDir, 'standard_fonts'), {
    recursive: true,
  })
  cpSync(join(corePdfjsDir, 'wasm'), join(outDir, 'wasm'), { recursive: true })
  cpSync(join(corePdfjsDir, 'iccs'), join(outDir, 'iccs'), { recursive: true })
  cpSync(workerFrom, join(outDir, WORKER_PUBLIC_NAME))
}

const createPdfjsDevMiddleware = (corePdfjsDir: string, base: string): Connect.NextHandleFunction => {
  const prefix = `${base.replace(/\/$/, '')}/pdfjs/`

  return (req, res, next) => {
    const requestUrl = req.url?.split('?')[0]
    if (!requestUrl?.startsWith(prefix)) {
      next()
      return
    }

    const requestPath = decodeURIComponent(requestUrl.slice(prefix.length))
    const file = resolvePdfjsFile(corePdfjsDir, requestPath)
    if (!file) {
      next()
      return
    }

    res.setHeader('Content-Type', MIME_BY_EXT[extname(file).toLowerCase()] ?? 'application/octet-stream')
    createReadStream(file).pipe(res)
  }
}

/**
 * Serve / copy pdf.js runtime assets (cmaps, standard_fonts, wasm, iccs, worker).
 * Dev: middleware from core source, no public/ copy.
 * Build: copy into dist/pdfjs after the bundle is written.
 */
export const copyPdfjsAssetsPlugin = (options: CopyPdfjsAssetsOptions): Plugin => {
  const { corePdfjsDir } = options
  let distPdfjsDir = ''

  return {
    name: 'copy-pdfjs-assets',
    configResolved: (config: ResolvedConfig) => {
      distPdfjsDir = resolve(config.root, config.build.outDir, 'pdfjs')
    },
    configureServer: (server) => {
      server.middlewares.use(createPdfjsDevMiddleware(corePdfjsDir, server.config.base))
    },
    writeBundle: () => {
      copyPdfjsAssets(corePdfjsDir, distPdfjsDir)
    },
  }
}
