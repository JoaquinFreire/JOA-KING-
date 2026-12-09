import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { rm, stat } from 'node:fs/promises'

const API_TIMEOUT_MS = 45_000
const FILE_TIMEOUT_MS = 90_000
const ANABOT_KEY = 'freeApikey'
const MAX_AUDIO_BYTES = 20 * 1024 * 1024
const MAX_VIDEO_BYTES = 100 * 1024 * 1024

function youtubeUrl(video) {
  const url = String(video?.url || '').trim()
  if (!/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(url)) {
    throw new Error('El video no tiene una URL válida de YouTube.')
  }
  return url
}

async function fetchJson(url, timeout = API_TIMEOUT_MS) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout) })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}${data?.message || data?.error ? `: ${data.message || data.error}` : ''}`)
  }
  if (!data) throw new Error('La respuesta no era JSON válido.')
  return data
}

async function fromSnowping(url, kind) {
  const endpoint = new URL('https://api.snowping.cfd/api/downloader/youtube')
  endpoint.searchParams.set('url', url)
  endpoint.searchParams.set('format', kind === 'audio' ? 'mp3' : '720')
  const response = await fetchJson(endpoint)
  const downloadUrl = response?.result?.download?.url
  if (response?.status !== 200 || !downloadUrl) throw new Error('La API no entregó enlace de descarga.')
  return { url: downloadUrl, title: response?.result?.video?.title, provider: 'snowping' }
}

async function fromAnabot(url, kind) {
  const endpoint = new URL(`https://anabot.my.id/api/download/${kind === 'audio' ? 'ytmp3' : 'ytmp4'}`)
  endpoint.searchParams.set('url', url)
  endpoint.searchParams.set('apikey', ANABOT_KEY)
  if (kind === 'video') endpoint.searchParams.set('quality', '480')

  const started = await fetchJson(endpoint)
  const taskId = started?.data?.taskId
  if (!started?.success || !taskId) throw new Error('No se pudo iniciar la tarea de descarga.')

  const deadline = Date.now() + API_TIMEOUT_MS
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2000))
    const statusUrl = new URL('https://anabot.my.id/api/download/status')
    statusUrl.searchParams.set('id', taskId)
    const status = await fetchJson(statusUrl, 20_000)

    if (status?.status === 'completed') {
      const data = status?.data
      if (!status?.success || !data?.success || !data?.urls) {
        throw new Error('La tarea terminó sin entregar un archivo.')
      }
      return { url: data.urls, title: data.metadata?.title, provider: 'anabot' }
    }
    if (status?.status === 'failed' || status?.status === 'error') {
      throw new Error('La tarea de descarga falló.')
    }
  }

  throw new Error('Tiempo agotado esperando la descarga de Anabot.')
}

async function saveRemoteFile(downloadUrl, kind, folder) {
  const maxBytes = kind === 'audio' ? MAX_AUDIO_BYTES : MAX_VIDEO_BYTES
  const extension = kind === 'audio' ? 'mp3' : 'mp4'
  const response = await fetch(downloadUrl, { signal: AbortSignal.timeout(FILE_TIMEOUT_MS) })
  if (!response.ok || !response.body) throw new Error(`El enlace devolvió HTTP ${response.status}.`)

  const contentType = String(response.headers.get('content-type') || '')
  if (/text\/|json|html|xml/i.test(contentType)) throw new Error(`El enlace no era un archivo (${contentType}).`)

  const declaredSize = Number(response.headers.get('content-length'))
  if (Number.isFinite(declaredSize) && declaredSize > maxBytes) {
    throw new Error(`El archivo supera el límite de ${Math.floor(maxBytes / 1024 / 1024)} MB.`)
  }

  let received = 0
  const sizeLimit = new Transform({
    transform(chunk, encoding, callback) {
      received += chunk.length
      if (received > maxBytes) {
        callback(new Error(`El archivo supera el límite de ${Math.floor(maxBytes / 1024 / 1024)} MB.`))
        return
      }
      callback(null, chunk)
    },
  })
  const filePath = path.join(folder, `youtube-${randomUUID()}.${extension}`)

  try {
    await pipeline(Readable.fromWeb(response.body), sizeLimit, createWriteStream(filePath))
    const file = await stat(filePath)
    if (!file.size) throw new Error('La descarga devolvió un archivo vacío.')
    return { filePath, extension, size: file.size }
  } catch (error) {
    await rm(filePath, { force: true }).catch(() => {})
    throw error
  }
}

export async function downloadFromRemoteProviders(video, kind, folder) {
  const startedAt = Date.now()
  const url = youtubeUrl(video)
  const providers = [fromSnowping, fromAnabot]
  const errors = []

  for (const provider of providers) {
    try {
      const result = await provider(url, kind)
      if (!/^https?:\/\//i.test(String(result?.url || ''))) throw new Error('La API devolvió un enlace inválido.')
      const file = await saveRemoteFile(result.url, kind, folder)
      console.log(`[PLAY] Ganó proveedor ${result.provider}.`)
      return {
        ...video,
        ...file,
        title: result.title || video.title,
        fileName: `${String(result.title || video.title || 'youtube-media').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 100)}.${file.extension}`,
        mimetype: kind === 'audio' ? 'audio/mpeg' : 'video/mp4',
        elapsedMs: Date.now() - startedAt,
        provider: result.provider,
      }
    } catch (error) {
      errors.push(`${provider.name}: ${error?.message || error}`)
      console.error(`[PLAY] Falló proveedor ${provider.name}:`, error?.message || error)
    }
  }

  throw new Error(`Fallaron los proveedores remotos: ${errors.join(' | ')}`)
}
