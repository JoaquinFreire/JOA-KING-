import { isAnimatedStickerWebP } from '../lib/sound-sticker.js'
import { sendStickerReaction } from '../lib/sticker-reaction.js'

const normalizePhrase = (value) => String(value || '')
  .normalize('NFD')
  .replace(/\p{Diacritic}/gu, '')
  .trim()
  .replace(/\s+/g, ' ')
  .toLocaleLowerCase('es')

const getChatState = (chatId, chatState) => {
  if (chatState && typeof chatState === 'object' && !Array.isArray(chatState)) return chatState
  const chats = global.db.data.chats
  return chats[chatId] || (chats[chatId] = {})
}

const getRules = (chatId, chatState) => {
  const state = getChatState(chatId, chatState)
  if (!Array.isArray(state.stickerReactions)) state.stickerReactions = []
  return state.stickerReactions
}

const getStickerFromQuote = async (m) => {
  if (m.quoted?.mtype !== 'stickerMessage') return null
  const buffer = await m.quoted.download()
  if (!Buffer.isBuffer(buffer) || !buffer.length) return null
  return {
    data: buffer.toString('base64'),
    animated: isAnimatedStickerWebP(buffer),
  }
}

const getReactionCommand = (text) => {
  const [qualifier = '', ...rest] = String(text || '').trim().split(/\s+/)
  return normalizePhrase(qualifier) === 'reaccion' ? rest.join(' ').trim() : null
}

const handler = async (m, { conn, command, text, usedPrefix, chat }) => {
  const payload = getReactionCommand(text)
  if (payload === null) return

  const rules = getRules(m.chat, chat)
  if (command === 'add') {
    const phrase = payload.replace(/\s+/g, ' ').trim()
    if (!phrase) return conn.reply(m.chat, `Uso: ${usedPrefix}add reaccion <palabra o frase> (responde a un sticker)`, m)
    if (!m.quoted || m.quoted.mtype !== 'stickerMessage') {
      return conn.reply(m.chat, `Responde al sticker que querés guardar con *${usedPrefix}add reaccion ${phrase}*.`, m)
    }

    const normalized = normalizePhrase(phrase)
    const existingIndex = rules.findIndex((rule) => normalizePhrase(rule.phrase) === normalized)
    if (existingIndex >= 0) {
      return conn.reply(m.chat, `Esa palabra o frase ya está guardada como reacción ${existingIndex + 1}. Usa *${usedPrefix}edit reaccion ${existingIndex + 1} + <nueva palabra o frase>* para cambiarla.`, m)
    }
    if (rules.length >= 20) return conn.reply(m.chat, 'Este grupo ya tiene el máximo de 20 reacciones guardadas.', m)

    const sticker = await getStickerFromQuote(m)
    if (!sticker) return conn.reply(m.chat, 'No pude descargar el sticker citado. Probá con otro sticker.', m)
    rules.push({ phrase, ...sticker })
    await global.db.write()
    return conn.reply(m.chat, `✅ Reacción ${rules.length} guardada para *${phrase}*.`, m)
  }

  if (command === 'edit') {
    const match = payload.match(/^(\d+)\s*\+\s*(.+)$/)
    if (!match) return conn.reply(m.chat, `Uso: ${usedPrefix}edit reaccion <número> + <nueva palabra o frase> (responde al nuevo sticker)`, m)
    const index = Number(match[1]) - 1
    if (!Number.isSafeInteger(index) || !rules[index]) {
      return conn.reply(m.chat, `No existe la reacción número ${match[1]}. Usa *${usedPrefix}list reaccion* para ver la lista.`, m)
    }
    if (!m.quoted || m.quoted.mtype !== 'stickerMessage') {
      return conn.reply(m.chat, `Responde al nuevo sticker con *${usedPrefix}edit reaccion ${match[1]} + ${match[2]}*.`, m)
    }

    const phrase = match[2].replace(/\s+/g, ' ').trim()
    const normalized = normalizePhrase(phrase)
    const duplicateIndex = rules.findIndex((rule, ruleIndex) =>
      ruleIndex !== index && normalizePhrase(rule.phrase) === normalized)
    if (duplicateIndex >= 0) {
      return conn.reply(m.chat, `Esa palabra o frase ya pertenece a la reacción ${duplicateIndex + 1}.`, m)
    }
    const sticker = await getStickerFromQuote(m)
    if (!sticker) return conn.reply(m.chat, 'No pude descargar el sticker citado. Probá con otro sticker.', m)
    rules[index] = { phrase, ...sticker }
    await global.db.write()
    return conn.reply(m.chat, `✅ Reacción ${match[1]} actualizada: *${phrase}*.`, m)
  }

  if (command === 'del') {
    if (!/^\d+$/.test(payload)) return conn.reply(m.chat, `Uso: ${usedPrefix}del reaccion <número>`, m)
    const index = Number(payload) - 1
    if (!Number.isSafeInteger(index) || !rules[index]) {
      return conn.reply(m.chat, `No existe la reacción número ${payload}. Usa *${usedPrefix}list reaccion* para ver la lista.`, m)
    }
    const [removed] = rules.splice(index, 1)
    await global.db.write()
    return conn.reply(m.chat, `🗑️ Reacción ${payload} (*${removed.phrase}*) eliminada.`, m)
  }

  if (command === 'list') {
    if (payload) return conn.reply(m.chat, `Uso: ${usedPrefix}list reaccion`, m)
    if (!rules.length) return conn.reply(m.chat, 'Este grupo todavía no tiene reacciones guardadas.', m)
    const entries = rules.map((rule, index) => `${index + 1}. *${rule.phrase}*`).join('\n')
    return conn.reply(m.chat, `🧩 *Reacciones de sticker · ${rules.length}/20*\n\n${entries}`, m)
  }
}

handler.help = [
  'add reaccion <palabra o frase> (responde a un sticker)',
  'edit reaccion <número> + <nueva palabra o frase> (responde al nuevo sticker)',
  'del reaccion <número>',
  'list reaccion',
]
handler.tags = ['tools', 'sticker']
handler.command = ['add', 'edit', 'del', 'list']
handler.customPrefix = /^(?:%|&)/
handler.group = true
handler.adminOnly = true
handler.before = async (m, { conn, match, chat }) => {
  if (match?.[0]) {
    const [action = '', qualifier = ''] = String(m.text || '').slice(match[0].length).trim().split(/\s+/, 2)
    if (!['add', 'edit', 'del', 'list'].includes(action.toLowerCase())) return true
    return normalizePhrase(qualifier) !== 'reaccion'
  }
  if (!m.isGroup || m.fromMe || m.key?.fromMe || typeof m.text !== 'string') return false

  const phrase = normalizePhrase(m.text)
  if (!phrase) return false
  const reactions = chat ? chat.stickerReactions : global.db.data.chats?.[m.chat]?.stickerReactions
  const rule = reactions?.find((entry) =>
    normalizePhrase(entry.phrase) === phrase && entry.data)
  if (!rule) return false

  try {
    await sendStickerReaction(conn, m.chat, m.key, rule)
  } catch (error) {
    console.error(`[STICKER REACTION] No se pudo enviar la reacción para "${rule.phrase}":`, error?.stack || error)
    await conn.reply(m.chat, `No pude enviar la reacción de sticker para *${rule.phrase}*.\n> ${error?.message || error}`, m)
  }
  return false
}

export default handler
