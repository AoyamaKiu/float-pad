import { createReadStream } from 'node:fs'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { Readable } from 'node:stream'

function getElectronProtocol(): typeof import('electron').protocol {
  // Lazy require keeps pure path-resolution helpers importable in plain Node/Vitest.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const electron = require('electron') as { protocol: typeof import('electron').protocol }
  return electron.protocol
}

export const FLOATPAD_SCHEME = 'floatpad'

export interface ProtocolDirs {
  mediaDir: string
  thumbsDir: string
  presetsDir: string
  themeAssetsDir: string
}

export interface ProtocolHandlerOptions extends ProtocolDirs {
  /** Optional lookup mapping a media ID to its absolute file path (or basename inside mediaDir). */
  lookupMediaFile?: (id: string) => string | null
}

const MIME_BY_EXT: Record<string, string> = {
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif'
}

const FALLBACK_MEDIA_EXTS = ['.png', '.webp', '.jpg', '.jpeg', '.gif', '.svg', '.bmp'] as const

const ALLOWED_HOSTS = new Set(['media', 'thumb', 'preset', 'theme-asset'])

export function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase()
  return MIME_BY_EXT[ext] ?? 'application/octet-stream'
}

export function isPathInsideBase(baseDir: string, targetPath: string): boolean {
  const resolvedBase = path.resolve(baseDir)
  const resolvedTarget = path.resolve(targetPath)
  const baseWithSep = resolvedBase.endsWith(path.sep) ? resolvedBase : `${resolvedBase}${path.sep}`

  if (process.platform === 'win32') {
    return resolvedTarget.toLowerCase().startsWith(baseWithSep.toLowerCase())
  }
  return resolvedTarget.startsWith(baseWithSep)
}

function fullyDecodeSegment(raw: string): string | null {
  let current = raw
  for (let i = 0; i < 3; i++) {
    let next: string
    try {
      next = decodeURIComponent(current)
    } catch {
      return null
    }
    if (next === current) {
      break
    }
    current = next
  }
  // If another decode pass still changes the string, treat as suspicious nested encoding.
  try {
    if (decodeURIComponent(current) !== current) {
      return null
    }
  } catch {
    return null
  }
  return current
}

function hasUnsafeRawChars(value: string): boolean {
  return (
    value.includes('\\') ||
    value.includes('\0') ||
    value.includes(':') ||
    /%5c/i.test(value) ||
    /%3a/i.test(value) ||
    /%00/i.test(value)
  )
}

function extractSafeSegments(rawUrl: string): { host: string; segments: string[] } | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null

  const schemePrefix = `${FLOATPAD_SCHEME}://`
  if (!rawUrl.toLowerCase().startsWith(schemePrefix)) {
    return null
  }

  const afterScheme = rawUrl.slice(schemePrefix.length)
  // Strip query/hash before inspecting path portion.
  const withoutHash = afterScheme.split('#', 1)[0] ?? ''
  const withoutQuery = withoutHash.split('?', 1)[0] ?? ''

  const firstSlash = withoutQuery.indexOf('/')
  if (firstSlash === -1) return null

  const rawHost = withoutQuery.slice(0, firstSlash).toLowerCase()
  if (!ALLOWED_HOSTS.has(rawHost)) return null

  const rawPath = withoutQuery.slice(firstSlash)
  if (!rawPath || rawPath.startsWith('//')) return null
  if (hasUnsafeRawChars(rawPath)) return null

  const rawSegments = rawPath.slice(1).split('/')
  if (rawSegments.length === 0) return null

  const decodedSegments: string[] = []
  for (const rawSeg of rawSegments) {
    if (!rawSeg) return null
    // Block encoded slashes or dots in raw segment form.
    if (/%2f/i.test(rawSeg) || /%5c/i.test(rawSeg)) return null
    const decoded = fullyDecodeSegment(rawSeg)
    if (decoded === null || !decoded) return null
    if (decoded === '.' || decoded === '..') return null
    if (decoded.includes('/') || decoded.includes('\\') || decoded.includes(':') || decoded.includes('\0')) {
      return null
    }
    if (/^[A-Za-z]:/.test(decoded)) return null
    decodedSegments.push(decoded)
  }

  return { host: rawHost, segments: decodedSegments }
}

export interface ResolvedProtocolTarget {
  kind: 'media' | 'thumb' | 'preset' | 'theme-asset'
  baseDir: string
  targetPath: string
  idOrSubpath: string
  /** Alternate base/path for thumb -> original media fallback. */
  fallbackBaseDir?: string
  fallbackTargetPath?: string
}

/**
 * Pure, unit-testable path resolver for `floatpad://` requests.
 * Rejects path traversal (`..`, encoded traversal, backslashes, drive letters, UNC paths, null bytes).
 */
export function resolveFloatPadRequestPath(
  rawUrl: string,
  dirs: ProtocolDirs,
  lookupMediaFile?: (id: string) => string | null
): ResolvedProtocolTarget | null {
  const parsed = extractSafeSegments(rawUrl)
  if (!parsed) return null

  const { host, segments } = parsed

  if (host === 'media') {
    if (segments.length !== 1) return null
    const id = segments[0]
    const baseDir = path.resolve(dirs.mediaDir)
    const lookedUp = lookupMediaFile?.(id) ?? null
    if (lookedUp) {
      const candidate = path.isAbsolute(lookedUp) ? path.resolve(lookedUp) : path.resolve(baseDir, lookedUp)
      if (!isPathInsideBase(baseDir, candidate)) return null
      return { kind: 'media', baseDir, targetPath: candidate, idOrSubpath: id }
    }
    const candidate = path.resolve(baseDir, id)
    if (!isPathInsideBase(baseDir, candidate)) return null
    return { kind: 'media', baseDir, targetPath: candidate, idOrSubpath: id }
  }

  if (host === 'thumb') {
    if (segments.length !== 1) return null
    const id = segments[0]
    const thumbsBase = path.resolve(dirs.thumbsDir)
    const thumbFileName = id.toLowerCase().endsWith('.png') ? id : `${id}.png`
    const thumbPath = path.resolve(thumbsBase, thumbFileName)
    if (!isPathInsideBase(thumbsBase, thumbPath)) return null

    const mediaBase = path.resolve(dirs.mediaDir)
    const rawId = id.toLowerCase().endsWith('.png') ? id.slice(0, -4) : id
    const lookedUp = lookupMediaFile?.(rawId) ?? null
    let fallbackTargetPath: string | undefined
    if (lookedUp) {
      const candidate = path.isAbsolute(lookedUp)
        ? path.resolve(lookedUp)
        : path.resolve(mediaBase, lookedUp)
      if (isPathInsideBase(mediaBase, candidate)) {
        fallbackTargetPath = candidate
      }
    } else {
      const candidate = path.resolve(mediaBase, rawId)
      if (isPathInsideBase(mediaBase, candidate)) {
        fallbackTargetPath = candidate
      }
    }

    return {
      kind: 'thumb',
      baseDir: thumbsBase,
      targetPath: thumbPath,
      idOrSubpath: rawId,
      fallbackBaseDir: mediaBase,
      fallbackTargetPath
    }
  }

  if (host === 'preset') {
    const baseDir = path.resolve(dirs.presetsDir)
    const targetPath = path.resolve(baseDir, ...segments)
    if (!isPathInsideBase(baseDir, targetPath)) return null
    return {
      kind: 'preset',
      baseDir,
      targetPath,
      idOrSubpath: segments.join('/')
    }
  }

  if (host === 'theme-asset') {
    const baseDir = path.resolve(dirs.themeAssetsDir)
    const targetPath = path.resolve(baseDir, ...segments)
    if (!isPathInsideBase(baseDir, targetPath)) return null
    return {
      kind: 'theme-asset',
      baseDir,
      targetPath,
      idOrSubpath: segments.join('/')
    }
  }

  return null
}

async function resolveExistingFile(baseDir: string, candidatePath: string): Promise<string | null> {
  if (!isPathInsideBase(baseDir, candidatePath)) return null
  try {
    const [realBase, realTarget] = await Promise.all([
      fs.realpath(baseDir),
      fs.realpath(candidatePath)
    ])
    if (!isPathInsideBase(realBase, realTarget)) return null
    const stat = await fs.stat(realTarget)
    if (!stat.isFile()) return null
    return realTarget
  } catch {
    return null
  }
}

async function findMediaFileWithFallback(
  mediaDir: string,
  targetPath: string,
  id: string
): Promise<string | null> {
  const direct = await resolveExistingFile(mediaDir, targetPath)
  if (direct) return direct

  if (path.extname(id)) {
    return null
  }

  for (const ext of FALLBACK_MEDIA_EXTS) {
    const candidate = path.resolve(mediaDir, `${id}${ext}`)
    const hit = await resolveExistingFile(mediaDir, candidate)
    if (hit) return hit
  }
  return null
}

function buildStreamResponse(filePath: string, fileSize: number, method: string, cacheControl: string): Response {
  const headers = new Headers({
    'Content-Type': getMimeType(filePath),
    'Content-Length': String(fileSize),
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff'
  })

  if (method.toUpperCase() === 'HEAD') {
    return new Response(null, { status: 200, headers })
  }

  const nodeStream = createReadStream(filePath)
  const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>
  return new Response(webStream, { status: 200, headers })
}

/**
 * Must be called BEFORE `app.whenReady()`.
 */
export function registerFloatPadSchemes(): void {
  const protocol = getElectronProtocol()
  protocol.registerSchemesAsPrivileged([
    {
      scheme: FLOATPAD_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        corsEnabled: true
      }
    }
  ])
}

/**
 * Registers zero-Base64 streaming handler for `floatpad://`. Call inside `app.whenReady()`.
 */
export function handleFloatPadProtocol(options: ProtocolHandlerOptions): void {
  const protocol = getElectronProtocol()
  protocol.handle(FLOATPAD_SCHEME, async (request) => {
    const resolved = resolveFloatPadRequestPath(request.url, options, options.lookupMediaFile)
    if (!resolved) {
      return new Response('Forbidden', { status: 403 })
    }

    let filePath: string | null = null
    let cacheControl = 'public, max-age=31536000, immutable'

    if (resolved.kind === 'media') {
      filePath = await findMediaFileWithFallback(resolved.baseDir, resolved.targetPath, resolved.idOrSubpath)
    } else if (resolved.kind === 'thumb') {
      filePath = await resolveExistingFile(resolved.baseDir, resolved.targetPath)
      if (!filePath && resolved.fallbackBaseDir && resolved.fallbackTargetPath) {
        filePath = await findMediaFileWithFallback(
          resolved.fallbackBaseDir,
          resolved.fallbackTargetPath,
          resolved.idOrSubpath
        )
      }
    } else if (resolved.kind === 'preset') {
      cacheControl = 'public, max-age=3600'
      filePath = await resolveExistingFile(resolved.baseDir, resolved.targetPath)
    } else {
      cacheControl = 'public, max-age=86400'
      filePath = await resolveExistingFile(resolved.baseDir, resolved.targetPath)
    }

    if (!filePath) {
      return new Response('Not Found', { status: 404 })
    }

    try {
      const stat = await fs.stat(filePath)
      return buildStreamResponse(filePath, stat.size, request.method, cacheControl)
    } catch {
      return new Response('Internal Server Error', { status: 500 })
    }
  })
}
