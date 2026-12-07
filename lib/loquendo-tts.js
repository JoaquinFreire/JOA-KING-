import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const fromProject = value => path.isAbsolute(value) ? value : path.resolve(process.cwd(), value)
const LOQUENDO_BIN = fromProject(process.env.LOQUENDO_BIN || path.join('data', 'loquendo', 'bin', 'loquendo-tts'))
const LOQUENDO_DATA = fromProject(process.env.LOQUENDO_DATA || path.join('data', 'loquendo', 'LTTS7', 'data'))
const LOQUENDO_TTS_API_URL = process.env.LOQUENDO_TTS_API_URL?.trim() || 'https://tss.brayanrk.com/api/tts/loquendo'
const LOQUENDO_TTS_API_KEY = process.env.LOQUENDO_TTS_API_KEY?.trim()
export const DEFAULT_LOQUENDO_VOICE = process.env.LOQUENDO_VOICE || 'Jorge'
export const MAX_LOQUENDO_CHARS = 1200

export function isLoquendoAvailable() {
  return existsSync(LOQUENDO_BIN) && existsSync(LOQUENDO_DATA)
}

export function cleanLoquendoText(input) {
  return String(input || '')
    .replace(/[*_~`]/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}]/gu, '')
    .replace(/[\r\n]+/g, ', ')
    .replace(/\s+,/g, ',')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractAudioValue(value, depth = 0) {
  if (depth > 5 || value == null) return null
  if (Array.isArray(value) && value.length > 100 && value.every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255)) {
    return Buffer.from(value)
  }
  if (typeof value === 'string') {
    const dataUri = value.match(/^data:audio\/[\w.+-]+;base64,([\s\S]+)$/i)
    const encoded = (dataUri?.[1] || value).replace(/\s/g, '')
    if (encoded.length > 100 && /^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return Buffer.from(encoded, 'base64')
    return null
  }
  if (typeof value !== 'object') return null
  for (const key of ['audio', 'audioBase64', 'audio_base64', 'base64', 'data', 'result', 'output', 'buffer']) {
    const audio = extractAudioValue(value[key], depth + 1)
    if (audio) return audio
  }
  return null
}

async function synthesizeLoquendoApiAudio(text, format = 'wav') {
  if (!LOQUENDO_TTS_API_KEY) throw new Error('Falta configurar LOQUENDO_TTS_API_KEY en el entorno del bot.')
  const response = await fetch(LOQUENDO_TTS_API_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': LOQUENDO_TTS_API_KEY },
    body: JSON.stringify({ text, format }),
    signal: AbortSignal.timeout(45000),
  })
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 300)
    throw new Error(`El endpoint Loquendo respondio HTTP ${response.status}${detail ? `: ${detail}` : ''}`)
  }
  const contentType = response.headers.get('content-type') || ''
  let audioBuffer
  if (/json/i.test(contentType)) {
    const result = await response.json()
    audioBuffer = extractAudioValue(result)
    if (!audioBuffer) {
      const fields = result && typeof result === 'object' ? Object.keys(result).join(', ') : typeof result
      throw new Error(`El endpoint Loquendo respondio JSON sin un audio reconocible. Campos recibidos: ${fields || '(ninguno)'}`)
    }
  } else {
    audioBuffer = Buffer.from(await response.arrayBuffer())
  }
  const validContainer = format === 'ogg'
    ? audioBuffer.length >= 4 && audioBuffer.toString('ascii', 0, 4) === 'OggS'
    : audioBuffer.length >= 44 && audioBuffer.toString('ascii', 0, 4) === 'RIFF' && audioBuffer.toString('ascii', 8, 12) === 'WAVE'
  if (!validContainer) {
    throw new Error(`El endpoint Loquendo no devolvio un ${format.toUpperCase()} valido.`)
  }
  return { audioBuffer, voice: DEFAULT_LOQUENDO_VOICE, durationMs: 0, words: [] }
}

function runLoquendoProcess(args, stdinText, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    const child = spawn(LOQUENDO_BIN, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (callback, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      callback(value)
    }
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      finish(reject, new Error('Se agotó el tiempo para sintetizar la voz Loquendo.'))
    }, timeoutMs)
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk })
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk })
    child.on('error', error => finish(reject, error))
    child.on('close', code => {
      if (code !== 0) {
        const detail = stderr.trim()
        if (/Syntax error:.*quoted string|Exec format error/i.test(detail)) {
          return finish(reject, new Error(`El ejecutable Loquendo incluido requiere Linux x86_64, pero este servidor es ${process.platform}/${process.arch}. Se necesita un binario compatible con esa arquitectura.`))
        }
        return finish(reject, new Error(detail || `loquendo-tts terminó con código ${code}`))
      }
      finish(resolve, stdout.trim())
    })
    child.stdin.on('error', () => {})
    child.stdin.end(stdinText, 'utf8')
  })
}

export async function synthesizeLoquendoWav(text, { voice = DEFAULT_LOQUENDO_VOICE, smooth = false } = {}) {
  if (!LOQUENDO_TTS_API_KEY) return synthesizeLoquendoLocalWav(text, { voice, smooth })
  const spokenText = cleanLoquendoText(text)
  if (!spokenText) throw new Error('No hay texto legible para sintetizar con Loquendo.')
  if (spokenText.length > MAX_LOQUENDO_CHARS) {
    throw new Error(`El texto supera el máximo de ${MAX_LOQUENDO_CHARS} caracteres para Loquendo.`)
  }
  const { audioBuffer, ...metadata } = await synthesizeLoquendoApiAudio(spokenText, 'wav')
  return { ...metadata, wavBuffer: audioBuffer }
}

/** Returns the endpoint's native Ogg/Opus stream for sound stickers. */
export async function synthesizeLoquendoStickerAudio(text) {
  if (!LOQUENDO_TTS_API_KEY) {
    const { wavBuffer, voice } = await synthesizeLoquendoLocalWav(text)
    return { audioBuffer: wavBuffer, ext: 'wav', voice, alreadyOpus: false }
  }
  const spokenText = cleanLoquendoText(text)
  if (!spokenText) throw new Error('No hay texto legible para sintetizar con Loquendo.')
  if (spokenText.length > MAX_LOQUENDO_CHARS) {
    throw new Error(`El texto supera el maximo de ${MAX_LOQUENDO_CHARS} caracteres para Loquendo.`)
  }
  const { audioBuffer, voice } = await synthesizeLoquendoApiAudio(spokenText, 'ogg')
  if (audioBuffer.length > 128 * 1024) {
    throw new Error('El OGG/Opus del endpoint Loquendo supera los 128 KiB permitidos.')
  }
  return { audioBuffer, ext: 'ogg', voice, alreadyOpus: true }
}

export async function synthesizeLoquendoLocalWav(text, { voice = DEFAULT_LOQUENDO_VOICE, smooth = false } = {}) {
  if (!isLoquendoAvailable()) {
    throw new Error(`No encuentro el motor Loquendo. Instálalo con «npm run loquendo:install» o define LOQUENDO_BIN y LOQUENDO_DATA. Binario esperado: ${LOQUENDO_BIN}`)
  }
  if (process.platform !== 'linux' || process.arch !== 'x64') {
    throw new Error(`El ejecutable Loquendo incluido requiere Linux x86_64; este servidor es ${process.platform}/${process.arch}.`)
  }
  const spokenText = cleanLoquendoText(text)
  if (!spokenText) throw new Error('No hay texto legible para sintetizar con Loquendo.')
  if (spokenText.length > MAX_LOQUENDO_CHARS) {
    throw new Error(`El texto supera el máximo de ${MAX_LOQUENDO_CHARS} caracteres para Loquendo.`)
  }

  const tempDirectory = await mkdtemp(path.join(os.tmpdir(), `loquendo-${randomUUID()}-`))
  const outputPath = path.join(tempDirectory, 'speech.wav')
  try {
    const output = await runLoquendoProcess([
      'say', '--data', LOQUENDO_DATA, '--voice', voice, '--out', outputPath,
      smooth ? '--smooth' : '--original', '--stdin',
    ], spokenText)
    let result
    try { result = JSON.parse(output) } catch { throw new Error('El motor Loquendo devolvió una respuesta inválida.') }
    if (!result?.ok) throw new Error('El motor Loquendo no pudo generar el audio.')
    const wavBuffer = await readFile(outputPath)
    if (wavBuffer.length < 44 || wavBuffer.toString('ascii', 0, 4) !== 'RIFF' || wavBuffer.toString('ascii', 8, 12) !== 'WAVE') {
      throw new Error('El motor Loquendo no generó un archivo WAV válido.')
    }
    return {
      wavBuffer,
      voice: String(result.voice || voice),
      durationMs: Math.max(100, Number(result.durationMs) || 0),
      words: Array.isArray(result.words) ? result.words.map(word => ({
        text: String(word?.text || ''),
        startMs: Number(word?.startMs) || 0,
        endMs: Number(word?.endMs) || 0,
      })) : [],
    }
  } finally {
    await rm(tempDirectory, { recursive: true, force: true }).catch(() => {})
  }
}
