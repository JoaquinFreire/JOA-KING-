import { spawn } from 'node:child_process'
import path from 'node:path'

const MODEL_NAMES = new Set(['tiny', 'base', 'small', 'medium', 'large', 'large-v2', 'large-v3'])
const MODEL_CACHE = path.resolve(process.env.WHISPER_CACHE_DIR || 'tmp/whisper-models')
let recognizerPromise

export const resolveWhisperModel = (configured = process.env.WHISPER_MODEL || 'small') => {
  const model = String(configured).trim()
  if (!model) return 'onnx-community/whisper-small'
  if (model.includes('/')) return model
  if (!MODEL_NAMES.has(model)) throw new Error(`Modelo Whisper no reconocido: ${model}`)
  return `onnx-community/whisper-${model}`
}

const getRecognizer = async () => {
  if (!recognizerPromise) {
    recognizerPromise = (async () => {
      const { env, pipeline } = await import('@huggingface/transformers')
      env.cacheDir = MODEL_CACHE
      return pipeline('automatic-speech-recognition', resolveWhisperModel(), {
        device: 'cpu',
        dtype: 'q4',
      })
    })().catch((error) => {
      recognizerPromise = null
      throw error
    })
  }
  return recognizerPromise
}

export const decodeAudio = (audio, { timeoutMs = 120000, maxBytes = 150 * 1024 * 1024 } = {}) =>
  new Promise((resolve, reject) => {
    if (!Buffer.isBuffer(audio) || audio.length === 0) {
      reject(new Error('El audio está vacío o no tiene un formato binario válido.'))
      return
    }
    if (audio.length > maxBytes) {
      reject(new Error('El audio supera el tamaño máximo permitido para transcripción.'))
      return
    }

    const executable = process.env.FFMPEG_PATH || (process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg')
    const child = spawn(executable, [
      '-hide_banner', '-loglevel', 'error',
      '-i', 'pipe:0',
      '-vn', '-ac', '1', '-ar', '16000',
      '-f', 'f32le', '-acodec', 'pcm_f32le', 'pipe:1',
    ], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    const chunks = []
    let outputBytes = 0
    let stderr = ''
    let settled = false
    const finish = (error, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (error) reject(error)
      else resolve(value)
    }
    const timer = setTimeout(() => {
      child.kill()
      finish(new Error('La conversión de audio superó el tiempo límite.'))
    }, timeoutMs)

    child.stdout.on('data', (chunk) => {
      outputBytes += chunk.length
      if (outputBytes > maxBytes * 8) {
        child.kill()
        finish(new Error('El audio decodificado supera el tamaño máximo permitido.'))
        return
      }
      chunks.push(chunk)
    })
    child.stderr.on('data', (chunk) => {
      stderr = `${stderr}${chunk.toString('utf8')}`.slice(-2000)
    })
    child.once('error', (error) => {
      finish(new Error(`No se pudo ejecutar FFmpeg para transcribir: ${error.message}`))
    })
    child.once('close', (code) => {
      if (settled) return
      const buffer = Buffer.concat(chunks)
      if (code !== 0 || !buffer.length || buffer.length % Float32Array.BYTES_PER_ELEMENT !== 0) {
        finish(new Error(stderr.trim() || `FFmpeg no pudo decodificar el audio (código ${code}).`))
        return
      }
      const aligned = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
      finish(null, new Float32Array(aligned))
    })
    child.stdin.on('error', (error) => {
      if (error.code !== 'EPIPE') finish(error)
    })
    child.stdin.end(audio)
  })

export async function transcribeAudio(audio) {
  const [recognizer, samples] = await Promise.all([getRecognizer(), decodeAudio(audio)])
  const result = await recognizer(samples, {
    language: 'spanish',
    task: 'transcribe',
    chunk_length_s: 30,
    stride_length_s: 5,
  })
  return String(result?.text || '').trim()
}

export async function warmUpTranscription() {
  await getRecognizer()
}
