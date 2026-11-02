import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const MAX_AUDIO_BYTES = 25 * 1024 * 1024

const voices = {
  vozfemenina: { pitch: 1.18, speed: 1 },
  vozmasculina: { pitch: 0.88, speed: 1 },
  vozniño: { pitch: 1.36, speed: 1 },
  vozanciano: { pitch: 0.82, speed: 0.92 }
}

const audioExtensions = {
  'audio/ogg': 'ogg',
  'audio/opus': 'opus',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/aac': 'aac',
  'audio/webm': 'webm'
}

const getAudioSource = (m) => {
  if (m.mtype === 'audioMessage') return m
  if (m.quoted?.mtype === 'audioMessage') return m.quoted
  return null
}

const convertAudio = async (audio, extension, voice) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'joaking-voice-'))
  const inputPath = path.join(directory, `input.${extension}`)
  const outputPath = path.join(directory, 'output.ogg')

  try {
    await writeFile(inputPath, audio)
    const tempo = Number((voice.speed / voice.pitch).toFixed(5))
    await new Promise((resolve, reject) => {
      const process = spawn('ffmpeg', [
        '-hide_banner',
        '-loglevel', 'error',
        '-y',
        '-i', inputPath,
        '-vn',
        '-af', `aresample=48000,asetrate=48000*${voice.pitch},aresample=48000,atempo=${tempo}`,
        '-c:a', 'libopus',
        '-b:a', '64k',
        '-vbr', 'on',
        outputPath
      ], { windowsHide: true })
      let stderr = ''
      process.stderr.on('data', chunk => {
        if (stderr.length < 2000) stderr += chunk.toString()
      })
      process.once('error', error => {
        if (error.code === 'ENOENT') reject(new Error('FFmpeg no está instalado o no está disponible en PATH.'))
        else reject(error)
      })
      process.once('close', (code, signal) => {
        if (code === 0) return resolve()
        reject(new Error(`FFmpeg terminó con código ${code ?? signal ?? 'desconocido'}: ${stderr.trim()}`))
      })
    })
    return await readFile(outputPath)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

const handler = async (m, { conn, usedPrefix = '%', command }) => {
  const voice = voices[command]
  if (!voice) return

  const source = getAudioSource(m)
  if (!source) {
    return conn.reply(m.chat, `Responde a una nota de voz con *${usedPrefix}${command}* o envía un audio con ese comando en el texto.`, m)
  }

  const mimeType = String(source.mimetype || source.msg?.mimetype || '').split(';', 1)[0].toLowerCase()
  const extension = audioExtensions[mimeType]
  if (!extension) {
    return conn.reply(m.chat, 'El formato de audio no es compatible. Envía una nota de voz o un archivo MP3, OGG, WAV, M4A, AAC o WEBM.', m)
  }

  try {
    await m.react('🕒')
    const audio = await source.download()
    if (!Buffer.isBuffer(audio) || audio.length === 0) throw new Error('No se pudo descargar el audio de WhatsApp.')
    if (audio.length > MAX_AUDIO_BYTES) throw new Error('El audio supera el límite de 25 MB.')

    const convertedAudio = await convertAudio(audio, extension, voice)
    if (!convertedAudio.length) throw new Error('FFmpeg devolvió un audio vacío.')

    await conn.sendMessage(m.chat, {
      audio: convertedAudio,
      mimetype: 'audio/ogg; codecs=opus',
      fileName: `${command}.ogg`,
      ptt: true
    }, { quoted: m })
    await m.react('✔️')
  } catch (error) {
    await m.react('✖️')
    console.error(`[VOICE-CHANGER] Error en ${command}:`, error?.stack || error)
    const message = String(error?.message || error)
    const reply = /No se pudo descargar|supera el límite|audio vacío|FFmpeg no está instalado/i.test(message)
      ? message
        : 'No se pudo aplicar el efecto al audio. Prueba con otro archivo.'
    return conn.reply(m.chat, reply, m)
  }
}

handler.help = [
  'vozfemenina (responde a un audio)',
  'vozmasculina (responde a un audio)',
  'vozniño (responde a un audio)',
  'vozanciano (responde a un audio)'
]
handler.tags = ['tools']
handler.command = Object.keys(voices)

export default handler
