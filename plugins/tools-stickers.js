import { getStickerMetadata, parseStickerFraming, sticker, addExif } from '../lib/sticker.js'
import { clearMarkedSoundStickerAudio, extractSoundStickerAudio, getMarkedSoundStickerAudio, getSoundStickerMediaDuration, isAnimatedStickerWebP, markSoundStickerAudio, normalizeSoundStickerAudio, sendSoundSticker, DEFAULT_SOUND_STICKER_DURATION_SECONDS, MAX_SOUND_STICKER_DURATION_SECONDS } from '../lib/sound-sticker.js'
import { synthesizeEdgeSpeech } from '../lib/voice-services.js'
import { synthesizeLoquendoStickerAudio } from '../lib/loquendo-tts.js'
import { generateArgentinianVoice } from '../lib/argentinian-tts.js'
import { fileTypeFromBuffer } from 'file-type'
import axios from 'axios'
import fetch from 'node-fetch'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms))
const soundStickerCooldowns = new Map()
const SOUND_STICKER_COOLDOWNS = { sa2: 3 * 60 * 1000, sa3: 2 * 60 * 1000, sa: 2 * 60 * 1000 }
const MAX_BRAT_AUDIO_TEXT_LENGTH = 120
const BRAT_AUDIO_COOLDOWN_MS = 2 * 60 * 1000
const bratAudioCooldowns = new Map()
const BRAT_AUDIO_VOICES = {
abrat: 'vozarg', abratv: 'vozarg',
lbrat: 'loquendo', lbratv: 'loquendo',
l2brat: 'loquendo2', l2bratv: 'loquendo2',
}
const fetchSticker = async (text, attempt = 1) => {
try {
const response = await axios.get(`https://skyzxu-brat.hf.space/brat`, { params: { text }, responseType: 'arraybuffer' })
return response.data
} catch (error) {
if (error.response?.status === 429 && attempt <= 3) {
const retryAfter = error.response.headers['retry-after'] || 5
await delay(retryAfter * 1000)
return fetchSticker(text, attempt + 1)
}
throw error
}}
const fetchStickerVideo = async (text) => {
const response = await axios.get(`https://skyzxu-brat.hf.space/brat-animated`, { params: { text }, responseType: 'arraybuffer' })
if (!response.data) throw new Error('Error al obtener el video de la API.')
return response.data
}
const fetchJson = (url, options) =>
new Promise((resolve, reject) => { fetch(url, options).then(res => res.json()).then(json => resolve(json)).catch(err => reject(err)) })
const reserveBratAudioCooldown = (sender, isOwner) => {
if (isOwner) return { allowed: true, remainingMs: 0 }
const key = String(sender || 'unknown').toLowerCase()
const now = Date.now()
const expiresAt = Number(bratAudioCooldowns.get(key) || 0)
if (expiresAt > now) return { allowed: false, remainingMs: expiresAt - now }
const nextExpiresAt = now + BRAT_AUDIO_COOLDOWN_MS
bratAudioCooldowns.set(key, nextExpiresAt)
const timer = setTimeout(() => {
if (bratAudioCooldowns.get(key) === nextExpiresAt) bratAudioCooldowns.delete(key)
}, BRAT_AUDIO_COOLDOWN_MS)
timer.unref?.()
return { allowed: true, remainingMs: 0 }
}
const sendBratWithAudio = async (conn, m, text, stickerBuffer, isAnimated, voice) => {
const directory = await mkdtemp(path.join(os.tmpdir(), 'joaking-brat-audio-'))
try {
let audioSource
let extension
if (voice === 'loquendo') {
const loquendoAudio = await synthesizeLoquendoStickerAudio(text)
audioSource = loquendoAudio.audioBuffer
extension = loquendoAudio.ext
if (loquendoAudio.alreadyOpus) {
const duration = await getSoundStickerMediaDuration(audioSource).catch(() => Infinity)
if (duration <= MAX_SOUND_STICKER_DURATION_SECONDS) {
await sendSoundSticker(conn, m.chat, stickerBuffer, audioSource, {
quoted: m, isAnimated, premium: false, legacyField26: true,
})
return
}
}
} else {
const audioPath = path.join(directory, 'voice.mp3')
if (voice === 'vozarg') await generateArgentinianVoice(text, audioPath)
else await synthesizeEdgeSpeech(text, audioPath, {
voice: 'es-MX-JorgeNeural', lang: 'es-MX', pitch: '-10%', rate: '-5%', timeout: 30000,
})
audioSource = await readFile(audioPath)
extension = 'mp3'
}
const audioBuffer = await normalizeSoundStickerAudio(audioSource, {
ext: extension,
durationSeconds: MAX_SOUND_STICKER_DURATION_SECONDS,
})
await sendSoundSticker(conn, m.chat, stickerBuffer, audioBuffer, {
quoted: m, isAnimated, premium: false, legacyField26: true,
})
} finally {
await rm(directory, { recursive: true, force: true }).catch(() => {})
}
}
const handler = async (m, { conn, text, args, command, usedPrefix, isOwner = false, isROwner = false }) => {
try {
const { packname: texto1, author: texto2 } = await getStickerMetadata(m, conn)
switch (command) {
case 'brat': case 'abrat': case 'lbrat': case 'l2brat': {
const audioVoice = BRAT_AUDIO_VOICES[command]
const withAudio = Boolean(audioVoice)
text = m.quoted?.text || text
const { text: stickerText, framing } = parseStickerFraming(text)
text = stickerText
if (!text) return conn.sendMessage(m.chat, { text: 'â€ Por favor, responde a un mensaje o ingresa un texto para crear el Sticker.' }, { quoted: m })
if (withAudio && text.length > MAX_BRAT_AUDIO_TEXT_LENGTH) {
return conn.reply(m.chat, `El texto para *${command}* no puede superar ${MAX_BRAT_AUDIO_TEXT_LENGTH} caracteres para que el audio quepa en el sticker.`, m)
}
if (withAudio) {
const voiceRequest = reserveBratAudioCooldown(m.sender, isOwner || isROwner)
if (!voiceRequest.allowed) {
return conn.reply(m.chat, `⏳ Esperá ${Math.ceil(voiceRequest.remainingMs / 1000)} segundos para generar otro sticker con audio. El límite es uno cada 2 minutos por usuario.`, m)
}
}
await m.react('ðŸ•’')
const buffer = await fetchSticker(text)
const stiker = await sticker(buffer, false, texto1, texto2, [''], framing)
if (!stiker) throw new Error('ê•¥ No se pudo generar el sticker.')
if (withAudio) await sendBratWithAudio(conn, m, text, stiker, false, audioVoice)
else await conn.sendFile(m.chat, stiker, 'sticker.webp', '', m)
await m.react('âœ”ï¸')
break
}
case 'bratv': case 'abratv': case 'lbratv': case 'l2bratv': {
const audioVoice = BRAT_AUDIO_VOICES[command]
const withAudio = Boolean(audioVoice)
text = m.quoted?.text || text
const { text: stickerText, framing } = parseStickerFraming(text)
text = stickerText
if (!text) return conn.sendMessage(m.chat, { text: 'â€ Por favor, responde a un mensaje o ingresa un texto para crear el Sticker.' }, { quoted: m })
if (withAudio && text.length > MAX_BRAT_AUDIO_TEXT_LENGTH) {
return conn.reply(m.chat, `El texto para *${command}* no puede superar ${MAX_BRAT_AUDIO_TEXT_LENGTH} caracteres para que el audio quepa en el sticker.`, m)
}
if (withAudio) {
const voiceRequest = reserveBratAudioCooldown(m.sender, isOwner || isROwner)
if (!voiceRequest.allowed) {
return conn.reply(m.chat, `⏳ Esperá ${Math.ceil(voiceRequest.remainingMs / 1000)} segundos para generar otro sticker con audio. El límite es uno cada 2 minutos por usuario.`, m)
}
}
await m.react('ðŸ•’')
const videoBuffer = await fetchStickerVideo(text)
const stickerBuffer = await sticker(videoBuffer, null, texto1, texto2, [''], framing)
if (!stickerBuffer) throw new Error('No se pudo generar el sticker animado.')
if (withAudio) {
if (!isAnimatedStickerWebP(stickerBuffer)) throw new Error('La API no devolvió un sticker animado.')
await sendBratWithAudio(conn, m, text, stickerBuffer, true, audioVoice)
} else await conn.sendMessage(m.chat, { sticker: stickerBuffer }, { quoted: m })
await m.react('âœ”ï¸')
break
}
case 'audiosticker': {
if (/^(borrar|limpiar|clear)$/i.test(String(text || '').trim())) {
const cleared = clearMarkedSoundStickerAudio(m.chat, m.sender)
return conn.reply(m.chat, cleared ? 'Listo, borre el audio marcado.' : 'No tenias ningun audio marcado.', m)
}
const quoted = m.quoted
if (!quoted || !['audioMessage', 'videoMessage'].includes(quoted.mtype)) {
 return conn.reply(m.chat, 'Responde a un audio (o video) con *' + usedPrefix + 'audiosticker*. Despues usa *' + usedPrefix + 'sa audio*, *' + usedPrefix + 'sa3 audio* o *' + usedPrefix + 'sa2 audio* sobre un video, imagen o sticker. Dura 5 minutos y se usa una vez.', m)
}
await m.react('\u23F3')
const source = await quoted.download()
if (!Buffer.isBuffer(source) || !source.length) throw new Error('No pude descargar el audio citado.')
let audioBuffer
if (quoted.mtype === 'videoMessage') {
audioBuffer = await extractSoundStickerAudio(source, { durationSeconds: MAX_SOUND_STICKER_DURATION_SECONDS })
if (!audioBuffer) throw new Error('El video citado no tiene una pista de audio.')
} else {
const type = await fileTypeFromBuffer(source)
audioBuffer = await normalizeSoundStickerAudio(source, { ext: type?.ext || 'ogg', durationSeconds: MAX_SOUND_STICKER_DURATION_SECONDS })
}
const expiresAt = markSoundStickerAudio(m.chat, m.sender, audioBuffer)
await m.react('\u2705')
return conn.reply(m.chat, 'Audio marcado por 5 minutos. Usa *' + usedPrefix + 'sa audio*, *' + usedPrefix + 'sa3 audio* o *' + usedPrefix + 'sa2 audio* sobre un video, imagen o sticker; se consume al enviarlo. Vence ' + new Date(expiresAt).toLocaleTimeString('es-AR') + '.', m)
}
case 's2': case 'sa2': case 'sa3': case 'sa': case 'sticker2': {
const quoted = m.quoted
const useMarkedAudio = /\baudio\b/i.test(String(text || '') + ' ' + (args || []).join(' '))
const soundStickerType = command === 'sa3' || command === 'sa' ? command : command === 'sa2' ? 'sa2' : null
const { framing } = parseStickerFraming(text)
if (!global.support?.ffmpeg || !global.support?.ffprobe) {
return conn.reply(m.chat, 'FFmpeg y FFprobe tienen que estar disponibles en el servidor para crear este sticker.', m)
}
const validTypes = useMarkedAudio ? ['videoMessage', 'imageMessage', 'stickerMessage'] : ['videoMessage']
if (!quoted || !validTypes.includes(quoted.mtype)) {
return conn.reply(m.chat, useMarkedAudio
? 'Responde a un video, imagen o sticker con *' + usedPrefix + command + ' audio*. Primero marca una pista respondiendo a un audio con *' + usedPrefix + 'audiosticker*.'
: 'Responde a un video con *' + usedPrefix + command + '* para usar su propio audio. Para aplicar un audio marcado a un video, imagen o sticker, agrega *audio* al comando.', m)
}
const markedAudio = useMarkedAudio ? getMarkedSoundStickerAudio(m.chat, m.sender) : null
if (useMarkedAudio && !markedAudio) {
return conn.reply(m.chat, 'No hay un audio marcado vigente. Usa *' + usedPrefix + 'audiosticker* y despues *' + usedPrefix + command + ' audio*.', m)
}
const cooldownKey = soundStickerType ? `${m.chat}:${m.sender}:${soundStickerType}` : null
const cooldownMs = soundStickerType ? SOUND_STICKER_COOLDOWNS[soundStickerType] : 0
const cooldownExpiresAt = cooldownKey ? Number(soundStickerCooldowns.get(cooldownKey) || 0) : 0
if (cooldownExpiresAt > Date.now()) {
const remaining = Math.ceil((cooldownExpiresAt - Date.now()) / 1000)
return conn.reply(m.chat, `⏳ Esperá ${Math.ceil(remaining / 60)} min antes de volver a crear un ${soundStickerType.toUpperCase()}.`, m)
}
await m.react('\u23F3')
const sourceBuffer = await quoted.download()
if (!Buffer.isBuffer(sourceBuffer) || !sourceBuffer.length) throw new Error('No pude descargar el contenido citado.')
let stickerBuffer
let audioBuffer = markedAudio
if (quoted.mtype === 'videoMessage') {
const videoDuration = Math.min(await getSoundStickerMediaDuration(sourceBuffer), MAX_SOUND_STICKER_DURATION_SECONDS)
const audioDuration = soundStickerType === 'sa' ? videoDuration : Math.min(videoDuration, DEFAULT_SOUND_STICKER_DURATION_SECONDS)
const [sourceAudio, convertedSticker] = await Promise.all([
useMarkedAudio ? normalizeSoundStickerAudio(markedAudio, { durationSeconds: audioDuration }) : extractSoundStickerAudio(sourceBuffer, { durationSeconds: audioDuration }),
sticker(sourceBuffer, null, texto1, texto2, [''], { duration: videoDuration, fps: 15, quality: 55, maxSize: 500 * 1024, ...framing })
])
audioBuffer = sourceAudio
stickerBuffer = convertedSticker
} else if (quoted.mtype === 'stickerMessage') {
stickerBuffer = sourceBuffer
if (useMarkedAudio) audioBuffer = await normalizeSoundStickerAudio(markedAudio, { durationSeconds: soundStickerType === 'sa' ? MAX_SOUND_STICKER_DURATION_SECONDS : DEFAULT_SOUND_STICKER_DURATION_SECONDS })
const isAnimated = isAnimatedStickerWebP(stickerBuffer)
if (framing.square) {
try {
const cropped = await sticker(sourceBuffer, null, texto1, texto2, [''], { duration: MAX_SOUND_STICKER_DURATION_SECONDS, fps: 15, quality: 55, maxSize: 500 * 1024, ...framing })
if (Buffer.isBuffer(cropped) && cropped.length && (!isAnimated || isAnimatedStickerWebP(cropped))) stickerBuffer = cropped
} catch {}
}
} else {
stickerBuffer = await sticker(sourceBuffer, null, texto1, texto2, [''], { quality: 55, maxSize: 500 * 1024, ...framing })
if (useMarkedAudio) audioBuffer = await normalizeSoundStickerAudio(markedAudio, { durationSeconds: soundStickerType === 'sa' ? MAX_SOUND_STICKER_DURATION_SECONDS : DEFAULT_SOUND_STICKER_DURATION_SECONDS })
}
if (!Buffer.isBuffer(stickerBuffer) || !stickerBuffer.length) throw new Error('No se pudo preparar el sticker citado.')
if (stickerBuffer.length > 500 * 1024) throw new Error('El sticker supera los 500 KB.')
if (soundStickerType && !audioBuffer) {
throw new Error('El video no tiene una pista de audio. Podés marcar una con ' + usedPrefix + 'audiosticker y usar ' + usedPrefix + command + ' audio.')
}
if (audioBuffer) {
await sendSoundSticker(conn, m.chat, stickerBuffer, audioBuffer, { quoted: m, isAnimated: isAnimatedStickerWebP(stickerBuffer), premium: !['sa', 'sa3'].includes(soundStickerType), legacyField26: ['sa', 'sa3'].includes(soundStickerType) })
if (useMarkedAudio && getMarkedSoundStickerAudio(m.chat, m.sender) === markedAudio) clearMarkedSoundStickerAudio(m.chat, m.sender)
if (cooldownKey) {
const expiresAt = Date.now() + cooldownMs
soundStickerCooldowns.set(cooldownKey, expiresAt)
const timer = setTimeout(() => {
if (soundStickerCooldowns.get(cooldownKey) === expiresAt) soundStickerCooldowns.delete(cooldownKey)
}, cooldownMs)
timer.unref?.()
}
} else {
await conn.sendMessage(m.chat, { sticker: stickerBuffer, isAnimated: true }, { quoted: m })
}
await m.react('\u2705')
break
}
case 'emojimix': {
const parsedEmojiText = parseStickerFraming(text)
if (!args[0]) return m.reply(`â€ Ingresa 2 emojis para combinar.\n> Ejemplo: *${usedPrefix + command}* ðŸ‘»+ðŸ‘€`)
let [emoji1, emoji2] = parsedEmojiText.text.split`+`
await m.react('ðŸ•’')
const res = await fetchJson(`https://tenor.googleapis.com/v2/featured?key=AIzaSyAyimkuYQYF_FXVALexPuGQctUWRURdCYQ&contentfilter=high&media_filter=png_transparent&component=proactive&collection=emoji_kitchen_v5&q=${encodeURIComponent(emoji1)}_${encodeURIComponent(emoji2)}`)
if (!res.results || res.results.length === 0) throw new Error('ê•¥ No se encontraron stickers para esos emojis.')
for (let result of res.results) {
let stiker = await sticker(false, result.url, texto1, texto2, [''], parsedEmojiText.framing)
await conn.sendFile(m.chat, stiker, null, { asSticker: true }, m)
}
await m.react('âœ”ï¸')
break
}
case 'qc': {
let textFinal = args.join(' ') || m.quoted?.text
const parsedText = parseStickerFraming(textFinal)
textFinal = parsedText.text
if (!textFinal) return conn.reply(m.chat, `â€ Ingresa un texto para crear el sticker.`, m)
let target = m.quoted ? await m.quoted.sender : m.sender
const pp = await conn.profilePictureUrl(target).catch((_) => 'https://telegra.ph/file/24fa902ead26340f3df2c.png')
const nombre = await (async () => global.db.data.users[target].name || (async () => { try { const n = await conn.getName(target); return typeof n === 'string' && n.trim() ? n : target.split('@')[0] } catch { return target.split('@')[0] } })())()
const mentionRegex = new RegExp(`@${target.split('@')[0]}`, 'g')
let frase = textFinal.replace(mentionRegex, '')
if (frase.length > 30) return await m.react('âœ–ï¸'), conn.reply(m.chat, `ê•¥ El texto no puede tener mÃ¡s de 30 caracteres.`, m)
await m.react('ðŸ•’')
const quoteObj = { type: 'quote', format: 'png', backgroundColor: '#000000', width: 512, height: 768, scale: 2, messages: [{ entities: [], avatar: true, from: { id: 1, name: nombre, photo: { url: pp } }, text: frase, replyMessage: {} }]}
const json = await axios.post('https://bot.lyo.su/quote/generate', quoteObj, { headers: { 'Content-Type': 'application/json' }})
const buffer = Buffer.from(json.data.result.image, 'base64')
const stiker = await sticker(buffer, false, texto1, texto2, [''], parsedText.framing)
if (stiker) {
await m.react('âœ”ï¸')
await conn.sendFile(m.chat, stiker, 'sticker.webp', '', m)
}
break
}
case 'take': case 'wm': {
if (!m.quoted) return m.reply(`â€ Responde a un sticker con el comando *${usedPrefix + command}* seguido del nuevo nombre.\n> Ejemplo: *${usedPrefix + command}* NuevoNombre`)
await m.react('ðŸ•’')
const stickerData = await m.quoted.download()
if (!stickerData) return await m.react('âœ–ï¸'), m.reply('ê•¥ No se pudo descargar el sticker.')
const parts = text.split(/[\u2022|]/).map(p => p.trim())
const nuevoPack = parts[0] || texto1
const nuevoAutor = parts[1] || texto2
const exif = await addExif(stickerData, nuevoPack, nuevoAutor)
await conn.sendMessage(m.chat, { sticker: exif }, { quoted: m })
await m.react('âœ”ï¸')
break
}}} catch (e) {
console.error(`[STICKER] ${command}: ${e.message}`)
await m.react('\u274C').catch(() => {})
await conn.sendMessage(m.chat, { text: `⚠︎ Se ha producido un problema.\n> Usa *${usedPrefix}report* para informarlo.\n\n${e.message}` }, { quoted: m })
}}

handler.tags = ['sticker']
handler.help = ['brat / bratv (sin audio)', 'abrat / abratv (vozarg)', 'lbrat / lbratv (Loquendo)', 'l2brat / l2bratv (Loquendo2)', 'stickers con audio: máximo 120 caracteres; uno cada 2 min por usuario (owner sin límite)', 'audiosticker (responde a audio/video; dura 5 min)', 's2 (responde a video/GIF)', 'sa2 (sticker con audio premium; espera 3 min)', 'sa3 / sa (sticker con audio sin premium; espera 2 min)', 'sa audio / sa3 audio (audio marcado + video/imagen/sticker)', 'agrega + cuadro [+ arriba|centro|abajo] a s, s2, sa, sa2, sa3, qc y todos los brat o emojimix', 'sticker2 (responde a video/GIF)', 'emojimix', 'qc', 'take', 'robar', 'wm']
handler.command = ['brat', 'bratv', 'abrat', 'abratv', 'lbrat', 'lbratv', 'l2brat', 'l2bratv', 'audiosticker', 's2', 'sa', 'sa2', 'sa3', 'sticker2', 'emojimix', 'qc', 'take', 'wm']

export default handler
