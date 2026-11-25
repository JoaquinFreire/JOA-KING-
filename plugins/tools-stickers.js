import { getStickerMetadata, sticker, addExif } from '../lib/sticker.js'
import { clearMarkedSoundStickerAudio, extractSoundStickerAudio, getMarkedSoundStickerAudio, isAnimatedStickerWebP, markSoundStickerAudio, normalizeSoundStickerAudio, sendSoundSticker } from '../lib/sound-sticker.js'
import { fileTypeFromBuffer } from 'file-type'
import axios from 'axios'
import fetch from 'node-fetch'

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms))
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
const handler = async (m, { conn, text, args, command, usedPrefix }) => {
try {
const { packname: texto1, author: texto2 } = await getStickerMetadata(m, conn)
switch (command) {
case 'brat': {
text = m.quoted?.text || text
if (!text) return conn.sendMessage(m.chat, { text: 'â€ Por favor, responde a un mensaje o ingresa un texto para crear el Sticker.' }, { quoted: m })
await m.react('ðŸ•’')
const buffer = await fetchSticker(text)
const stiker = await sticker(buffer, false, texto1, texto2)
if (!stiker) throw new Error('ê•¥ No se pudo generar el sticker.')
await conn.sendFile(m.chat, stiker, 'sticker.webp', '', m)
await m.react('âœ”ï¸')
break
}
case 'bratv': {
text = m.quoted?.text || text
if (!text) return conn.sendMessage(m.chat, { text: 'â€ Por favor, responde a un mensaje o ingresa un texto para crear el Sticker.' }, { quoted: m })
await m.react('ðŸ•’')
const videoBuffer = await fetchStickerVideo(text)
const stickerBuffer = await sticker(videoBuffer, null, texto1, texto2)
await conn.sendMessage(m.chat, { sticker: stickerBuffer }, { quoted: m })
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
return conn.reply(m.chat, 'Responde a un audio (o video) con *' + usedPrefix + 'audiosticker*. Despues usa *' + usedPrefix + 's2 audio* sobre un video, imagen o sticker. Dura 10 minutos y se usa una vez.', m)
}
await m.react('\u23F3')
const source = await quoted.download()
if (!Buffer.isBuffer(source) || !source.length) throw new Error('No pude descargar el audio citado.')
let audioBuffer
if (quoted.mtype === 'videoMessage') {
audioBuffer = await extractSoundStickerAudio(source)
if (!audioBuffer) throw new Error('El video citado no tiene una pista de audio.')
} else {
const type = await fileTypeFromBuffer(source)
audioBuffer = await normalizeSoundStickerAudio(source, { ext: type?.ext || 'ogg' })
}
const expiresAt = markSoundStickerAudio(m.chat, m.sender, audioBuffer)
await m.react('\u2705')
return conn.reply(m.chat, 'Audio marcado por 10 minutos. Usa *' + usedPrefix + 's2 audio* sobre un video, imagen o sticker; se consume al enviarlo. Vence ' + new Date(expiresAt).toLocaleTimeString('es-AR') + '.', m)
}
case 's2': case 'sa2': case 'sticker2': {
const quoted = m.quoted
const useMarkedAudio = /\baudio\b/i.test(String(text || '') + ' ' + (args || []).join(' '))
if (!global.support?.ffmpeg) {
return conn.reply(m.chat, 'No esta disponible FFmpeg, que hace falta para crear stickers.', m)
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
await m.react('\u23F3')
const sourceBuffer = await quoted.download()
if (!Buffer.isBuffer(sourceBuffer) || !sourceBuffer.length) throw new Error('No pude descargar el contenido citado.')
let stickerBuffer
let audioBuffer = markedAudio
let isAnimated = false
if (quoted.mtype === 'videoMessage') {
const [sourceAudio, convertedSticker] = await Promise.all([
useMarkedAudio ? Promise.resolve(markedAudio) : extractSoundStickerAudio(sourceBuffer),
sticker(sourceBuffer, null, texto1, texto2, [''], { duration: 10, fps: 8, quality: 30, maxSize: 500 * 1024 })
])
audioBuffer = sourceAudio
stickerBuffer = convertedSticker
isAnimated = true
} else if (quoted.mtype === 'stickerMessage') {
stickerBuffer = sourceBuffer
isAnimated = isAnimatedStickerWebP(stickerBuffer)
} else {
stickerBuffer = await sticker(sourceBuffer, null, texto1, texto2, [''], { quality: 55, maxSize: 500 * 1024 })
}
if (!Buffer.isBuffer(stickerBuffer) || !stickerBuffer.length) throw new Error('No se pudo preparar el sticker citado.')
if (stickerBuffer.length > 500 * 1024) throw new Error('El sticker supera los 500 KB.')
if (audioBuffer) {
await sendSoundSticker(conn, m.chat, stickerBuffer, audioBuffer, { quoted: m, isAnimated })
if (useMarkedAudio) clearMarkedSoundStickerAudio(m.chat, m.sender)
} else {
await conn.sendMessage(m.chat, { sticker: stickerBuffer, isAnimated: true }, { quoted: m })
}
await m.react('\u2705')
break
}
case 'emojimix': {
if (!args[0]) return m.reply(`â€ Ingresa 2 emojis para combinar.\n> Ejemplo: *${usedPrefix + command}* ðŸ‘»+ðŸ‘€`)
let [emoji1, emoji2] = text.split`+`
await m.react('ðŸ•’')
const res = await fetchJson(`https://tenor.googleapis.com/v2/featured?key=AIzaSyAyimkuYQYF_FXVALexPuGQctUWRURdCYQ&contentfilter=high&media_filter=png_transparent&component=proactive&collection=emoji_kitchen_v5&q=${encodeURIComponent(emoji1)}_${encodeURIComponent(emoji2)}`)
if (!res.results || res.results.length === 0) throw new Error('ê•¥ No se encontraron stickers para esos emojis.')
for (let result of res.results) {
let stiker = await sticker(false, result.url, texto1, texto2)
await conn.sendFile(m.chat, stiker, null, { asSticker: true }, m)
}
await m.react('âœ”ï¸')
break
}
case 'qc': {
let textFinal = args.join(' ') || m.quoted?.text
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
const stiker = await sticker(buffer, false, texto1, texto2)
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
await m.react('âœ–ï¸')
conn.sendMessage(m.chat, { text: `âš ï¸Ž Se ha producido un problema.\n> Usa *${usedPrefix}report* para informarlo.\n\n${e.message}` }, { quoted: m })
}}

handler.tags = ['sticker']
handler.help = ['brat', 'bratv', 'audiosticker (responde a audio/video)', 's2 (responde a video/GIF)', 's2 audio / sa2 audio (audio marcado + video/imagen/sticker)', 'sa2 (sticker animado con audio AAC)', 'sticker2 (responde a video/GIF)', 'emojimix', 'qc', 'take', 'robar', 'wm']
handler.command = ['brat', 'bratv', 'audiosticker', 's2', 'sa2', 'sticker2', 'emojimix', 'qc', 'take', 'wm']

export default handler
