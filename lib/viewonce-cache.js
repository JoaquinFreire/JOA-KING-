import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { getViewOnceMediaFromMessage, getViewOnceMediaFromOwnMessage, downloadQuotedMedia } from './viewonce.js'

const RAM_TTL_MS = 5 * 60 * 1000
const DISK_TTL_MS = 24 * 60 * 60 * 1000
const MAX_MEDIA_BYTES = 25 * 1024 * 1024
const MAX_DISK_BYTES = 256 * 1024 * 1024
const MAX_RAM_ENTRIES = 500
const CACHE_DIR = path.join(process.cwd(), '.runtime', 'viewonce-cache')
const ramCache = new Map()
const pending = new Map()

const cacheKey = (chat, id) => `${chat}|${id}`
const filePathFor = (key) => path.join(CACHE_DIR, `${crypto.createHash('sha256').update(key).digest('hex')}.bin`)

const rememberRam = (key, entry) => {
  ramCache.delete(key)
  ramCache.set(key, { ...entry, expiresAt: Date.now() + RAM_TTL_MS })
  while (ramCache.size > MAX_RAM_ENTRIES) ramCache.delete(ramCache.keys().next().value)
}

async function pruneDiskCache() {
  const names = await fs.readdir(CACHE_DIR).catch(() => [])
  const entries = []
  let total = 0
  for (const name of names) {
    if (!name.endsWith('.bin')) continue
    const file = path.join(CACHE_DIR, name)
    try {
      const stat = await fs.stat(file)
      if (Date.now() - stat.mtimeMs > DISK_TTL_MS) {
        await fs.unlink(file).catch(() => {})
        continue
      }
      entries.push({ file, mtime: stat.mtimeMs, size: stat.size })
      total += stat.size
    } catch {}
  }
  entries.sort((a, b) => a.mtime - b.mtime)
  for (const entry of entries) {
    if (total <= MAX_DISK_BYTES) break
    await fs.unlink(entry.file).catch(() => {})
    total -= entry.size
  }
}

/** Download and cache view-once media as soon as its upsert arrives, like GhostSaver's vivoCache. */
export async function prepareViewOnceMessage(conn, message) {
  const chat = message?.key?.remoteJid || message?.chat
  const id = message?.key?.id
  const media = getViewOnceMediaFromMessage(message) || getViewOnceMediaFromOwnMessage(message)
  if (!chat || !id || !media) return null
  // Some Android companion updates arrive with a mediaKey but without URL or
  // directPath. downloadQuotedMedia asks the linked phone to refresh the
  // message first; downloadMediaMessage fails before making that request.
  const mediaKey = media.media?.mediaKey
  const hasMediaKey = typeof mediaKey === 'string'
    ? mediaKey.trim().length > 0
    : Boolean(mediaKey && (mediaKey.byteLength ?? mediaKey.length ?? 1) > 0)
  if (!media.media?.url && !media.media?.directPath && !hasMediaKey) return null
  const key = cacheKey(chat, id)
  const current = ramCache.get(key)
  if (current?.buffer?.length && current.expiresAt > Date.now()) return current.buffer
  if (pending.has(key)) return pending.get(key)

  const task = Promise.resolve().then(async () => {
    try {
      const buffer = await downloadQuotedMedia(conn, message, media)
      const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || [])
      if (!bytes.length || bytes.length > MAX_MEDIA_BYTES) return null

      const entry = { buffer: bytes, media, message }
      rememberRam(key, entry)
      console.log(`[VIEW-ONCE-CACHE] Medio precargado (${bytes.length} bytes).`)
      await fs.mkdir(CACHE_DIR, { recursive: true, mode: 0o700 })
      const destination = filePathFor(key)
      const temporary = `${destination}.${process.pid}.tmp`
      await fs.writeFile(temporary, bytes, { mode: 0o600 })
      await fs.rename(temporary, destination)
      await pruneDiskCache()
      return bytes
    } catch (error) {
      console.warn(`[VIEW-ONCE-CACHE] No se pudo precargar el medio ${id}; vv volverá a intentar recuperarlo:`, error?.message || error)
      return null
    } finally {
      pending.delete(key)
    }
  })
  pending.set(key, task)
  return task
}

export async function getCachedViewOnceEntry(chat, id) {
  if (!chat || !id) return null
  const key = cacheKey(chat, id)
  const entry = ramCache.get(key)
  if (entry?.expiresAt > Date.now() && entry.buffer?.length) return entry
  if (entry) ramCache.delete(key)

  const target = filePathFor(key)
  try {
    const stat = await fs.stat(target)
    if (!stat.size || stat.size > MAX_MEDIA_BYTES || Date.now() - stat.mtimeMs > DISK_TTL_MS) {
      await fs.unlink(target).catch(() => {})
      return null
    }
    const buffer = await fs.readFile(target)
    if (!buffer.length) return null
    rememberRam(key, { buffer })
    return { buffer }
  } catch {
    return null
  }
}

export async function getCachedViewOnceBuffer(chat, id) {
  return (await getCachedViewOnceEntry(chat, id))?.buffer || null
}
