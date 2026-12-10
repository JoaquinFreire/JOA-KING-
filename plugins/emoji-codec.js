import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { deflateRawSync, inflateRawSync } from 'node:zlib'

const EMOJI_ALPHABET = '😀 😃 😄 😁 😆 😅 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 🥲 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🫡 🤐 🤨 😐 😑 😶 🫥 😏 😒 🙄 😬 🤥 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🤧 🥵 🥶 🥴 😵 🤯 🤠 🥳 🥸 😎 🤓 🧐'.split(/\s+/).map((emoji) => emoji.replace(/\uFE0F/g, ''))
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const EMOJI_TO_BASE64 = new Map(EMOJI_ALPHABET.map((emoji, index) => [emoji.replace(/\uFE0F/g, ''), BASE64_ALPHABET[index]]))
const BASE64_TO_EMOJI = new Map([...BASE64_ALPHABET].map((character, index) => [character, EMOJI_ALPHABET[index]]))
const PREFIX = '🔐'
const V2_MARKER = '🧬'
const MAX_DECODED_BYTES = 1024 * 1024
const CUSTOM_APPS_PATH = path.resolve('lib/custom-html-apps.json')

const removeCustomHtmlApp = async (name) => {
  let registry
  try {
    registry = JSON.parse(await fs.readFile(CUSTOM_APPS_PATH, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
  const apps = Array.isArray(registry?.apps) ? registry.apps : []
  const remaining = apps.filter((app) => String(app?.name || '').toLowerCase() !== name)
  if (remaining.length === apps.length) return false
  await fs.writeFile(CUSTOM_APPS_PATH, `${JSON.stringify({ ...registry, apps: remaining }, null, 2)}\n`, 'utf8')
  if (typeof global.reload === 'function') await global.reload(null, 'custom-html-apps.js')
  return true
}

const getEmojiPrefixPayload = (value) => {
  let payload = value.replace(/^\s*%bonuspro\s*/i, '').replace(/\s+/gu, '')
  if (payload.startsWith(PREFIX)) {
    payload = payload.slice(PREFIX.length)
    if (payload.codePointAt(0) === 0xFE0F) payload = payload.slice(1)
  }
  return payload
}

const byteToVariationSelector = (byte) => String.fromCodePoint(
  byte < 16 ? 0xFE00 + byte : 0xE0100 + byte - 16,
)

const variationSelectorsToBytes = (value) => {
  const bytes = []
  for (const character of value) {
    const codePoint = character.codePointAt(0)
    if (codePoint >= 0xFE00 && codePoint <= 0xFE0F) bytes.push(codePoint - 0xFE00)
    else if (codePoint >= 0xE0100 && codePoint <= 0xE01EF) bytes.push(codePoint - 0xE0100 + 16)
    else return null
  }
  return Buffer.from(bytes)
}

const encodeCompactEmojiPayload = (input) => {
  const source = Buffer.from(input, 'utf8')
  if (source.length > MAX_DECODED_BYTES) throw new Error('El texto supera el límite de 1 MB.')
  const compressed = deflateRawSync(source)
  const useCompression = compressed.length < source.length
  const body = useCompression ? compressed : source
  const header = Buffer.alloc(9)
  header[0] = useCompression ? 1 : 0
  header.writeUInt32BE(source.length, 1)
  createHash('sha256').update(source).digest().copy(header, 5, 0, 4)
  const payload = Buffer.concat([header, body])
  return `${PREFIX}${V2_MARKER}${Array.from(payload, byteToVariationSelector).join('')}`
}

const decodeCompactEmojiPayload = (payload) => {
  if (!payload.startsWith(V2_MARKER)) return null
  payload = payload.slice(V2_MARKER.length)
  if (payload.codePointAt(0) === 0xFE0F) payload = payload.slice(1)
  const bytes = variationSelectorsToBytes(payload)
  if (!bytes || bytes.length < 9) throw new Error('El código compacto está incompleto.')

  const compressed = bytes[0] === 1
  if (!compressed && bytes[0] !== 0) throw new Error('La versión del código compacto no es válida.')
  const expectedLength = bytes.readUInt32BE(1)
  if (expectedLength > MAX_DECODED_BYTES) throw new Error('El texto decodificado supera el límite de 1 MB.')
  const body = bytes.subarray(9)
  const decoded = compressed ? inflateRawSync(body, { maxOutputLength: MAX_DECODED_BYTES }) : body
  if (decoded.length !== expectedLength) throw new Error('El código compacto está incompleto o dañado.')
  const checksum = createHash('sha256').update(decoded).digest().subarray(0, 4)
  if (!checksum.equals(bytes.subarray(5, 9))) throw new Error('El código compacto está dañado.')
  return decoded.toString('utf8')
}

const handler = async (m, { command, text, usedPrefix, conn, isOwner, isROwner }) => {
  const quotedText = [m.quoted?.text, m.quoted?.caption, m.quoted?.msg?.text, m.quoted?.msg?.caption]
    .find((value) => typeof value === 'string' && value.trim()) || ''
  const input = String(text || (command === 'uintcode' ? quotedText : '')).trim()
  if (!input) {
    const usage = command === 'emojiencode'
      ? `${usedPrefix}emojiencode <texto>`
      : command === 'uintcode'
        ? `${usedPrefix}uintcode <código> (o responde al código)`
        : `${usedPrefix}emojidecode <emojis>`
    return conn.reply(m.chat, `Uso: ${usage}`, m)
  }

  // `%uintcode nombre` also removes a custom HTML app registered with
  // `%intcode nombre + ...`, including its HTML and dynamically loaded command.
  if (command === 'uintcode' && /^[a-z][a-z0-9_-]{1,31}$/i.test(input)) {
    if (!isOwner && !isROwner) return conn.reply(m.chat, 'Solo un owner puede borrar una mini app HTML.', m)
    try {
      const removed = await removeCustomHtmlApp(input.toLowerCase())
      if (removed) return conn.reply(m.chat, `Mini app *${input.toLowerCase()}* borrada. Se quitó su HTML y el comando dinámico.`, m)
      return conn.reply(m.chat, `No encontré una mini app HTML llamada *${input.toLowerCase()}*.`, m)
    } catch (error) {
      return conn.reply(m.chat, `No pude borrar la mini app *${input.toLowerCase()}*. ${error.message}`, m)
    }
  }

  if (command === 'emojiencode') {
    try {
      return conn.reply(m.chat, encodeCompactEmojiPayload(input), m)
    } catch (error) {
      return conn.reply(m.chat, `No pude codificar el texto. ${error.message}`, m)
    }
  }

  const payload = getEmojiPrefixPayload(input)
  try {
    const decoded = decodeCompactEmojiPayload(payload)
    if (decoded !== null) {
      const response = await conn.reply(m.chat, decoded, m)
      if (command === 'uintcode' && m.quoted?.key?.fromMe) {
        await conn.sendMessage(m.chat, { delete: m.quoted.key }).catch((error) => {
          console.warn('[EMOJI-CODEC] No se pudo borrar el código citado:', error?.message || error)
        })
      }
      return response
    }
    if (payload.startsWith(V2_MARKER)) return conn.reply(m.chat, 'No pude decodificar ese mensaje.', m)
  } catch (error) {
    return conn.reply(m.chat, `No pude decodificar ese mensaje. ${error.message}`, m)
  }

  const compact = payload.replace(/\uFE0F/g, '')
  const base64 = [...compact].map((emoji) => EMOJI_TO_BASE64.get(emoji))
  if (!base64.length || base64.some((character) => !character) || base64.length % 4 === 1) {
    return conn.reply(m.chat, 'No reconocí esos emojis. Copiá el código completo que empieza con 🔐.', m)
  }
  const padded = base64.join('') + '='.repeat((4 - base64.length % 4) % 4)
  try {
    const decoded = Buffer.from(padded, 'base64').toString('utf8')
    const response = await conn.reply(m.chat, decoded, m)
    if (command === 'uintcode' && m.quoted?.key?.fromMe) {
      await conn.sendMessage(m.chat, { delete: m.quoted.key }).catch((error) => {
        console.warn('[EMOJI-CODEC] No se pudo borrar el código citado:', error?.message || error)
      })
    }
    return response
  } catch {
    return conn.reply(m.chat, 'No pude decodificar ese mensaje.', m)
  }
}

handler.help = ['emojiencode <texto>', 'emojidecode <emojis>', 'uintcode <código> (o responde al código)', 'uintcode <nombre> (owner; borra una mini app HTML y su comando)']
handler.tags = ['tools']
handler.command = ['emojiencode', 'emojidecode', 'uintcode']

export default handler
