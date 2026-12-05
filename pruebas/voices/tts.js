import { fileURLToPath } from 'node:url'
import { generateArgentinianVoice } from '../../lib/argentinian-tts.js'

const text = process.argv.slice(2).join(' ').trim()
if (!text) {
  console.error('Uso: node pruebas/voices/tts.js "Hola mundo"')
  process.exitCode = 1
} else {
  const output = fileURLToPath(new URL('../../tmp/voz-arg.mp3', import.meta.url))
  try {
    await generateArgentinianVoice(text, output)
    console.log(`Voz generada correctamente: ${output}`)
  } catch (error) {
    console.error(`No se pudo generar la voz: ${error.message}`)
    process.exitCode = 1
  }
}
