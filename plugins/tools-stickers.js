import { getStickerMetadata, sticker, addExif } from '../lib/sticker.js'
import { extractSoundStickerAudio, sendSoundSticker } from '../lib/sound-sticker.js'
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
if (!text) return conn.sendMessage(m.chat, { text: '❀ Por favor, responde a un mensaje o ingresa un texto para crear el Sticker.' }, { quoted: m })
await m.react('🕒')
const buffer = await fetchSticker(text)
const stiker = await sticker(buffer, false, texto1, texto2)
if (!stiker) throw new Error('ꕥ No se pudo generar el sticker.')
await conn.sendFile(m.chat, stiker, 'sticker.webp', '', m)
await m.react('✔️')
break
}
case 'bratv': {
text = m.quoted?.text || text
if (!text) return conn.sendMessage(m.chat, { text: '❀ Por favor, responde a un mensaje o ingresa un texto para crear el Sticker.' }, { quoted: m })
await m.react('🕒')
const videoBuffer = await fetchStickerVideo(text)
const stickerBuffer = await sticker(videoBuffer, null, texto1, texto2)
await conn.sendMessage(m.chat, { sticker: stickerBuffer }, { quoted: m })
await m.react('✔️')
break
}
case 's2': case 'sticker2': {
const quoted = m.quoted
if (!quoted || quoted.mtype !== 'videoMessage') {
return conn.reply(m.chat, `❀ Respondé a un video con *${usedPrefix + command}* para convertirlo en sticker animado.`, m)
}
if (!global.support?.ffmpeg) {
return conn.reply(m.chat, '❀ No está disponible FFmpeg, que hace falta para convertir videos a WebP animado.', m)
}
await m.react('🕒')
const videoBuffer = await quoted.download()
if (!Buffer.isBuffer(videoBuffer) || !videoBuffer.length) throw new Error('No pude descargar el video citado.')
const [audioBuffer, stickerBuffer] = await Promise.all([
extractSoundStickerAudio(videoBuffer, { durationSeconds: 4 }),
sticker(videoBuffer, null, texto1, texto2, ['🎬'], { duration: 5, fps: 8, quality: 45, maxSize: 500 * 1024 })
])
if (!Buffer.isBuffer(stickerBuffer) || !stickerBuffer.length) throw new Error('No se pudo convertir el video a WebP animado.')
if (stickerBuffer.length > 500 * 1024) throw new Error('El video convertido supera los 500 KB. Probá con un fragmento más corto o de menor resolución.')
if (audioBuffer) {
await sendSoundSticker(conn, m.chat, stickerBuffer, audioBuffer, { quoted: m })
} else {
await conn.sendMessage(m.chat, { sticker: stickerBuffer, isAnimated: true }, { quoted: m })
}
await m.react('✔️')
break
}
case 'emojimix': {
if (!args[0]) return m.reply(`❀ Ingresa 2 emojis para combinar.\n> Ejemplo: *${usedPrefix + command}* 👻+👀`)
let [emoji1, emoji2] = text.split`+`
await m.react('🕒')
const res = await fetchJson(`https://tenor.googleapis.com/v2/featured?key=AIzaSyAyimkuYQYF_FXVALexPuGQctUWRURdCYQ&contentfilter=high&media_filter=png_transparent&component=proactive&collection=emoji_kitchen_v5&q=${encodeURIComponent(emoji1)}_${encodeURIComponent(emoji2)}`)
if (!res.results || res.results.length === 0) throw new Error('ꕥ No se encontraron stickers para esos emojis.')
for (let result of res.results) {
let stiker = await sticker(false, result.url, texto1, texto2)
await conn.sendFile(m.chat, stiker, null, { asSticker: true }, m)
}
await m.react('✔️')
break
}
case 'qc': {
let textFinal = args.join(' ') || m.quoted?.text
if (!textFinal) return conn.reply(m.chat, `❀ Ingresa un texto para crear el sticker.`, m)
let target = m.quoted ? await m.quoted.sender : m.sender
const pp = await conn.profilePictureUrl(target).catch((_) => 'https://telegra.ph/file/24fa902ead26340f3df2c.png')
const nombre = await (async () => global.db.data.users[target].name || (async () => { try { const n = await conn.getName(target); return typeof n === 'string' && n.trim() ? n : target.split('@')[0] } catch { return target.split('@')[0] } })())()
const mentionRegex = new RegExp(`@${target.split('@')[0]}`, 'g')
let frase = textFinal.replace(mentionRegex, '')
if (frase.length > 30) return await m.react('✖️'), conn.reply(m.chat, `ꕥ El texto no puede tener más de 30 caracteres.`, m)
await m.react('🕒')
const quoteObj = { type: 'quote', format: 'png', backgroundColor: '#000000', width: 512, height: 768, scale: 2, messages: [{ entities: [], avatar: true, from: { id: 1, name: nombre, photo: { url: pp } }, text: frase, replyMessage: {} }]}
const json = await axios.post('https://bot.lyo.su/quote/generate', quoteObj, { headers: { 'Content-Type': 'application/json' }})
const buffer = Buffer.from(json.data.result.image, 'base64')
const stiker = await sticker(buffer, false, texto1, texto2)
if (stiker) {
await m.react('✔️')
await conn.sendFile(m.chat, stiker, 'sticker.webp', '', m)
}
break
}
case 'take': case 'wm': {
if (!m.quoted) return m.reply(`❀ Responde a un sticker con el comando *${usedPrefix + command}* seguido del nuevo nombre.\n> Ejemplo: *${usedPrefix + command}* NuevoNombre`)
await m.react('🕒')
const stickerData = await m.quoted.download()
if (!stickerData) return await m.react('✖️'), m.reply('ꕥ No se pudo descargar el sticker.')
const parts = text.split(/[\u2022|]/).map(p => p.trim())
const nuevoPack = parts[0] || texto1
const nuevoAutor = parts[1] || texto2
const exif = await addExif(stickerData, nuevoPack, nuevoAutor)
await conn.sendMessage(m.chat, { sticker: exif }, { quoted: m })
await m.react('✔️')
break
}}} catch (e) {
await m.react('✖️')
conn.sendMessage(m.chat, { text: `⚠︎ Se ha producido un problema.\n> Usa *${usedPrefix}report* para informarlo.\n\n${e.message}` }, { quoted: m })
}}

handler.tags = ['sticker']
handler.help = ['brat', 'bratv', 's2 (responde a un video)', 'sticker2 (responde a un video)', 'emojimix', 'qc', 'take', 'robar', 'wm']
handler.command = ['brat', 'bratv', 's2', 'sticker2', 'emojimix', 'qc', 'take', 'wm']

export default handler
