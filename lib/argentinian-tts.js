import { synthesizeEdgeSpeech } from './voice-services.js'

export async function generateArgentinianVoice(text, outputPath) {
  return synthesizeEdgeSpeech(text, outputPath, {
    voice: 'es-AR-ElenaNeural',
    lang: 'es-AR',
    pitch: '+0%',
    rate: '+0%',
    timeout: 60000,
  })
}
