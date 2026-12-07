import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { toPTT } from '../lib/converter.js'
import { generateArgentinianVoice } from '../lib/argentinian-tts.js'
import { acquireVoiceRequest, synthesizeEdgeSpeech } from '../lib/voice-services.js'
import { synthesizeLoquendoWav } from '../lib/loquendo-tts.js'

const MAX_TEXT_LENGTH = 1200
const LOQUENDO_COOLDOWN_MS = 2 * 60 * 1000
const loquendoCooldowns = new Map()

function acquireLoquendoCooldown(userId) {
  const key = String(userId || 'unknown').toLowerCase()
  const now = Date.now()
  const expiresAt = Number(loquendoCooldowns.get(key) || 0)
  if (expiresAt > now) return { allowed: false, remainingMs: expiresAt - now }
  const nextExpiresAt = now + LOQUENDO_COOLDOWN_MS
  loquendoCooldowns.set(key, nextExpiresAt)
  const timer = setTimeout(() => {
    if (loquendoCooldowns.get(key) === nextExpiresAt) loquendoCooldowns.delete(key)
  }, LOQUENDO_COOLDOWN_MS)
  timer.unref?.()
  return { allowed: true, remainingMs: 0 }
}

const voiceOptions = {
  vozloquendo2: {
    voice: 'es-MX-JorgeNeural',
    lang: 'es-MX',
    pitch: '-10%',
    rate: '-5%'
  },
  vozanime: {
    voice: 'es-MX-DaliaNeural',
    lang: 'es-MX',
    pitch: '+20%',
    rate: '+8%'
  }
}

const handler = async (m, { conn, text, usedPrefix, command }) => {
  const spokenText = String(text || '').trim() || String(m.quoted?.text || '').trim()
  if (!spokenText) {
    return conn.reply(
      m.chat,
      `❀ Escribe el texto que quieres convertir en audio o responde al mensaje que quieres convertir.\nEjemplo: *${usedPrefix}${command} Hola, ¿cómo estás?*`,
      m
    )
  }
  if (spokenText.length > MAX_TEXT_LENGTH) {
    return conn.reply(m.chat, `❀ El texto puede tener como máximo ${MAX_TEXT_LENGTH} caracteres.`, m)
  }

  const voice = voiceOptions[command]
  if (!['vozarg', 'vozloquendo'].includes(command) && !voice) {
    return conn.reply(m.chat, '✧ Ese comando de voz no está disponible.', m)
  }
  const voiceRequest = command === 'vozloquendo'
    ? acquireLoquendoCooldown(m.sender)
    : acquireVoiceRequest(m.sender)
  if (!voiceRequest.allowed) {
    const waitText = command === 'vozloquendo'
      ? `Esperá ${Math.ceil(voiceRequest.remainingMs / 1000)} segundos para volver a usar vozloquendo. El límite es uno cada 2 minutos por usuario.`
      : `Esperá ${Math.ceil(voiceRequest.remainingMs / 1000)} segundos para generar otro audio. El límite es uno por minuto y usuario.`
    return conn.reply(m.chat, `⏳ ${waitText}`, m)
  }

  let tempDirectory
  try {
    await m.react('🕒')
    tempDirectory = await mkdtemp(path.join(os.tmpdir(), 'joa-king-tts-'))
    if (command === 'vozloquendo') {
      const { wavBuffer } = await synthesizeLoquendoWav(spokenText)
      const audio = await toPTT(wavBuffer, 'wav')
      try {
        await conn.sendMessage(m.chat, {
          audio: audio.data,
          mimetype: 'audio/ogg; codecs=opus',
          fileName: 'vozloquendo.ogg',
          ptt: true
        }, { quoted: m })
      } finally {
        await audio.delete().catch(error => {
          console.error('[VOZLOQUENDO] No se pudo limpiar el audio convertido:', error?.message || error)
        })
      }
    } else if (command === 'vozarg') {
      const audioPath = path.join(tempDirectory, 'vozarg.mp3')
      await generateArgentinianVoice(spokenText, audioPath)
      const mp3 = await readFile(audioPath)
      if (!mp3.length) throw new Error('El servicio de voz devolvió un audio vacío.')

      const audio = await toPTT(mp3, 'mp3')
      try {
        await conn.sendMessage(m.chat, {
          audio: audio.data,
          mimetype: 'audio/ogg; codecs=opus',
          fileName: 'vozarg.ogg',
          ptt: true
        }, { quoted: m })
      } finally {
        await audio.delete().catch(error => {
          console.error('[VOZARG] No se pudo limpiar el audio convertido:', error?.message || error)
        })
      }
    } else {
      const audioPath = path.join(tempDirectory, 'voz.mp3')
      await synthesizeEdgeSpeech(spokenText, audioPath, {
        ...voice,
        timeout: 30000
      })

      const audio = await readFile(audioPath)
      if (!audio.length) throw new Error('El servicio de voz devolvió un audio vacío.')

      await conn.sendMessage(m.chat, {
        audio,
        mimetype: 'audio/mpeg',
        fileName: `${command}.mp3`
      }, { quoted: m })
    }
    await m.react('✔️')
  } catch (error) {
    await m.react('✖️')
    console.error(`[${String(command).toUpperCase()}] Error generando audio:`, error?.stack || error)
    const detail = String(error?.message || error)
    const statusCode = detail.match(/(?:HTTP\s*|server response:\s*)(\d{3})/i)?.[1]
    const failureMessage = /requiere Linux x86_64|binario compatible con esa arquitectura/i.test(detail)
      ? detail
      : /No encuentro el motor Loquendo|no est? instalado/i.test(detail)
      ? 'Loquendo no esta instalado en este servidor. Sube loquendo.tar.gz y ejecuta *npm run loquendo:install*.'
      : statusCode === '403'
      ? '⚠︎ El servicio de voz rechazó la conexión (HTTP 403). La integración está actualizada; si persiste, inténtalo más tarde.'
      : /network|ECONN|ETIMEDOUT|HTTP \d{3}|server response: \d{3}|fetch failed/i.test(detail)
      ? '⚠︎ No se pudo conectar al servicio de voz. Comprueba la conexión a Internet e inténtalo de nuevo.'
        : '⚠︎ No se pudo generar el audio. Inténtalo de nuevo más tarde.'
    return conn.reply(m.chat, failureMessage, m)
  } finally {
    if (tempDirectory) {
      await rm(tempDirectory, { recursive: true, force: true }).catch(error => {
        console.error('[TTS] No se pudo limpiar el audio temporal:', error?.message || error)
      })
    }
  }
}

handler.help = ['vozarg <texto>', 'vozloquendo <texto>', 'vozloquendo2 <texto>', 'vozanime <texto>']
handler.tags = ['tools']
handler.command = ['vozarg', 'vozloquendo', 'vozloquendo2', 'vozanime']

export default handler
