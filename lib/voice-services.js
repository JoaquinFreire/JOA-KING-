import { stat } from 'node:fs/promises'
import { EdgeTTS } from 'node-edge-tts'

export const VOICE_COOLDOWN_MS = 60 * 1000

const voiceRequests = new Map()

export function acquireVoiceRequest(userId, now = Date.now()) {
  const key = String(userId || 'unknown')
  const expiresAt = Number(voiceRequests.get(key) || 0)
  if (expiresAt > now) return { allowed: false, remainingMs: expiresAt - now }

  const nextExpiresAt = now + VOICE_COOLDOWN_MS
  voiceRequests.set(key, nextExpiresAt)
  const timer = setTimeout(() => {
    if (voiceRequests.get(key) === nextExpiresAt) voiceRequests.delete(key)
  }, VOICE_COOLDOWN_MS)
  timer.unref?.()
  return { allowed: true, remainingMs: 0 }
}

export async function synthesizeEdgeSpeech(text, outputPath, options = {}) {
  const tts = new EdgeTTS({
    ...options,
    outputFormat: options.outputFormat || 'audio-24khz-48kbitrate-mono-mp3',
    timeout: options.timeout ?? 30000,
  })
  await tts.ttsPromise(String(text), outputPath)
  const output = await stat(outputPath)
  if (!output.isFile() || output.size === 0) {
    throw new Error('El servicio de voz no generó un audio válido.')
  }
  return output
}
