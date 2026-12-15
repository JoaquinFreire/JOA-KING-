import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { synthesizeEdgeSpeech } from './voice-services.js'
import { synthesizeLoquendoStickerAudio } from './loquendo-tts.js'
import { generateArgentinianVoice } from './argentinian-tts.js'
import { normalizeSoundStickerAudio, sendSoundSticker } from './sound-sticker.js'

const SPEECH_VOICES = new Set(['vozarg', 'loquendo', 'loquendo2'])

export async function sendStickerWithAudio(conn, message, text, stickerBuffer, {
  voice = 'vozarg',
  isAnimated = false,
  durationSeconds = 9,
  premium = false,
  legacyField26 = true,
} = {}) {
  if (!SPEECH_VOICES.has(voice)) throw new Error('La voz solicitada no esta disponible.')
  if (!Buffer.isBuffer(stickerBuffer) || !stickerBuffer.length) throw new Error('No se recibio un sticker valido.')

  const directory = await mkdtemp(path.join(os.tmpdir(), 'joaking-sticker-audio-'))
  try {
    let audioSource
    let extension
    if (voice === 'loquendo') {
      const result = await synthesizeLoquendoStickerAudio(text)
      audioSource = result.audioBuffer
      extension = result.ext
    } else {
      const audioPath = path.join(directory, 'voice.mp3')
      if (voice === 'vozarg') await generateArgentinianVoice(text, audioPath)
      else await synthesizeEdgeSpeech(text, audioPath, {
        voice: 'es-MX-JorgeNeural',
        lang: 'es-MX',
        pitch: '-10%',
        rate: '-5%',
        timeout: 30000,
      })
      audioSource = await readFile(audioPath)
      extension = 'mp3'
    }

    const audioBuffer = await normalizeSoundStickerAudio(audioSource, { ext: extension, durationSeconds })
    return await sendSoundSticker(conn, message.chat, stickerBuffer, audioBuffer, {
      quoted: message,
      isAnimated,
      premium,
      legacyField26,
    })
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => {})
  }
}
