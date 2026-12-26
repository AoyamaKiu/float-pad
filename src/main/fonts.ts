import { execFile } from 'node:child_process'

const FONT_REG_KEYS = [
  'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts',
  'HKCU\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts'
] as const

const REG_QUERY_TIMEOUT_MS = 2500
const REG_QUERY_MAX_BUFFER = 4 * 1024 * 1024
const REG_VALUE_LINE_RE = /^\s+(.+?)\s+REG_[A-Z_]+\s+/
const FONT_SUFFIX_RE =
  /(?:\s*\((?:TrueType|OpenType|All\s+res|TrueType\s+Collection|TTC|OTF|TTF|FON|WGL\d*|Variable)\))+$/i

let cachedFonts: string[] | null = null
let inflightQuery: Promise<string[]> | null = null

function decodeRegOutput(output: Buffer | string): string {
  if (typeof output === 'string') return output
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(output)
  } catch {
    try {
      return new TextDecoder('gbk').decode(output)
    } catch {
      return output.toString('utf-8')
    }
  }
}

export function parseRegFontOutput(stdout: string): string[] {
  const names: string[] = []
  const lines = stdout.split(/\r?\n/)

  for (const line of lines) {
    const match = REG_VALUE_LINE_RE.exec(line)
    if (!match) continue

    const rawName = match[1].replace(FONT_SUFFIX_RE, '').trim()
    if (!rawName) continue

    const parts = rawName.split('&')
    for (const part of parts) {
      const cleaned = part.replace(FONT_SUFFIX_RE, '').trim()
      if (!cleaned || cleaned.startsWith('@') || cleaned.includes('\uFFFD')) {
        continue
      }
      names.push(cleaned)
    }
  }

  return names
}

function queryRegFontsKey(keyPath: string): Promise<string[]> {
  return new Promise((resolve) => {
    execFile(
      'reg.exe',
      ['query', keyPath],
      {
        timeout: REG_QUERY_TIMEOUT_MS,
        windowsHide: true,
        maxBuffer: REG_QUERY_MAX_BUFFER,
        encoding: 'buffer'
      },
      (error, stdout) => {
        if (error || !stdout) {
          resolve([])
          return
        }
        resolve(parseRegFontOutput(decodeRegOutput(stdout)))
      }
    )
  })
}

export function dedupeAndSortFonts(fonts: string[]): string[] {
  const seen = new Set<string>()
  const unique: string[] = []

  for (const font of fonts) {
    const trimmed = font.trim()
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(trimmed)
  }

  return unique.sort((a, b) => a.localeCompare(b, 'zh-CN', { sensitivity: 'base' }))
}

export async function listSystemFonts(): Promise<string[]> {
  if (process.platform !== 'win32') {
    return []
  }
  if (cachedFonts !== null) {
    return cachedFonts
  }
  if (inflightQuery !== null) {
    return inflightQuery
  }

  inflightQuery = Promise.all(FONT_REG_KEYS.map((key) => queryRegFontsKey(key)))
    .then((lists) => {
      const merged = dedupeAndSortFonts(lists.flat())
      if (merged.length > 0) {
        cachedFonts = merged
      }
      return merged
    })
    .catch(() => [])
    .finally(() => {
      inflightQuery = null
    })

  return inflightQuery
}
