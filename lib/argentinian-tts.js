import { stat } from 'node:fs/promises'
import { EdgeTTS } from 'node-edge-tts'

export async function generateArgentinianVoice(text, outputPath) {
  const tts = new EdgeTTS({
    voice: 'es-AR-ElenaNeural',
    lang: 'es-AR',
    pitch: '+0%',
    rate: '+0%',
    outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
    timeout: 60000,
  })
  await tts.ttsPromise(String(text), outputPath)
  const audio = await stat(outputPath)
  if (!audio.isFile() || audio.size === 0) throw new Error('El servicio de voz no generó un audio válido.')
}
