import { initialFrases } from '../lib/frase-catalog.js'

const italicLetters = Array.from('𝑎𝑏𝑐𝑑𝑒𝑓𝑔ℎ𝑖𝑗𝑘𝑙𝑚𝑛𝑜𝑝𝑞𝑟𝑠𝑡𝑢𝑣𝑤𝑥𝑦𝑧')
const superscriptDigits = '⁰¹²³⁴⁵⁶⁷⁸⁹'

const formatNumber = number => Array.from(String(number), digit => superscriptDigits[Number(digit)]).join('')

const formatAuthor = value => Array.from(String(value).normalize('NFD').toLowerCase(), character => {
  const codePoint = character.codePointAt(0)
  return codePoint >= 97 && codePoint <= 122 ? italicLetters[codePoint - 97] : character
}).join('')

const formatFrase = frase => `🗒️ ───────────── 🗒️\n   _*${frase.text}*_\n🗒️ ───────────── 🗒️\n\n> _${formatAuthor(frase.author)}_`

const getFraseSettings = conn => {
  const database = global.db
  if (!database?.data || typeof database.write !== 'function') {
    console.error('[FRASE] La base de datos no está disponible.')
    return null
  }

  const botJid = conn?.user?.jid || conn?.user?.id || conn?.user?.lid
  if (!botJid) {
    console.error('[FRASE] No se pudo identificar el bot para cargar sus frases.')
    return null
  }

  const settings = database.data.settings ||= {}
  const normalizeJid = jid => String(jid || '').replace(/:\d+(?=@)/g, '').toLowerCase()
  const key = Object.keys(settings).find(jid => normalizeJid(jid) === normalizeJid(botJid)) || botJid
  const botSettings = settings[key]
  if (botSettings !== undefined && (!botSettings || typeof botSettings !== 'object' || Array.isArray(botSettings))) {
    console.error(`[FRASE] Los ajustes del bot ${botJid} tienen un formato inválido.`)
    return null
  }
  settings[key] ||= {}
  return settings[key]
}

const handler = async (m, { conn, command, text, usedPrefix, isOwner }) => {
  const settings = getFraseSettings(conn)
  if (!settings) {
    return conn.reply(m.chat, 'No se pudo cargar la lista de frases. Inténtalo de nuevo más tarde.', m)
  }

  if (settings.frases === undefined) {
    settings.frases = initialFrases.map(frase => ({ ...frase }))
    await global.db.write()
  }
  if (!Array.isArray(settings.frases)) {
    console.error('[FRASE] La lista guardada no es válida; no se modificó para evitar perder datos.')
    return conn.reply(m.chat, 'La lista de frases guardada tiene un formato inválido.', m)
  }

  if (['list', 'edit', 'eliminar', 'del'].includes(command) && !isOwner) {
    return conn.reply(m.chat, 'Solo el owner puede listar, editar o eliminar frases.', m)
  }

  if (command === 'list') {
    if (String(text || '').trim().toLowerCase() !== 'frase') {
      return conn.reply(m.chat, `Formato: *${usedPrefix}list frase*`, m)
    }

    if (!settings.frases.length) return conn.reply(m.chat, 'Todavía no hay frases en la lista.', m)
    const list = settings.frases.map((frase, index) => `${formatNumber(index + 1)} ${formatFrase(frase)}`).join('\n\n')
    return conn.reply(m.chat, `🗒️ *Lista de frases (${settings.frases.length})*\n\n${list}`, m)
  }

  if (command === 'add' && !/^frase(?:\s|$)/i.test(String(text || '').trim())) return
  if (command === 'add' || command === 'addfrase') {
    const addText = command === 'add' ? String(text || '').trim().replace(/^frase\s*/i, '') : String(text || '').trim()
    const separator = addText.indexOf('+')
    if (separator < 0) {
      return conn.reply(m.chat, `Formato: *${usedPrefix}add frase autor + frase*`, m)
    }

    const author = addText.slice(0, separator).trim()
    const phrase = addText.slice(separator + 1).trim()
    if (!author || !phrase) return conn.reply(m.chat, `Formato: *${usedPrefix}add frase autor + frase*`, m)
    if (author.length > 80 || phrase.length > 500) {
      return conn.reply(m.chat, 'El autor puede tener hasta 80 caracteres y la frase hasta 500.', m)
    }

    settings.frases.push({ author, text: phrase })
    await global.db.write()
    return conn.reply(m.chat, `Frase agregada. Ya hay ${settings.frases.length} en la lista.`, m)
  }

  if (command === 'edit') {
    const match = String(text || '').trim().match(/^frase\s+(\d+)\s+(.+)$/i)
    if (!match) return conn.reply(m.chat, `Formato: *${usedPrefix}edit frase número autor + frase*`, m)

    const index = Number(match[1]) - 1
    if (!settings.frases[index]) return conn.reply(m.chat, `No existe la frase número ${match[1]}.`, m)

    const separator = match[2].indexOf('+')
    if (separator < 0) return conn.reply(m.chat, `Formato: *${usedPrefix}edit frase número autor + frase*`, m)

    const author = match[2].slice(0, separator).trim()
    const phrase = match[2].slice(separator + 1).trim()
    if (!author || !phrase) return conn.reply(m.chat, `Formato: *${usedPrefix}edit frase número autor + frase*`, m)
    if (author.length > 80 || phrase.length > 500) {
      return conn.reply(m.chat, 'El autor puede tener hasta 80 caracteres y la frase hasta 500.', m)
    }

    settings.frases[index] = { author, text: phrase }
    await global.db.write()
    return conn.reply(m.chat, `Frase número ${match[1]} editada.`, m)
  }

  if (command === 'del' && !/^frase(?:\s|$)/i.test(String(text || '').trim())) return
  if (command === 'eliminar' || command === 'del') {
    const deleteText = command === 'del' ? String(text || '').trim().replace(/^frase\s*/i, '') : String(text || '').trim()
    const match = command === 'del' ? deleteText.match(/^(\d+)$/) : deleteText.match(/^frase\s+(\d+)$/i)
    if (!match) return conn.reply(m.chat, `Formato: *${usedPrefix}eliminar frase número*`, m)

    const index = Number(match[1]) - 1
    if (!settings.frases[index]) return conn.reply(m.chat, `No existe la frase número ${match[1]}.`, m)

    settings.frases.splice(index, 1)
    await global.db.write()
    return conn.reply(m.chat, `Frase número ${match[1]} eliminada.`, m)
  }

  if (!settings.frases.length) return conn.reply(m.chat, 'Todavía no hay frases en la lista.', m)
  const index = Math.floor(Math.random() * settings.frases.length)
  return conn.reply(m.chat, `${formatNumber(index + 1)} ${formatFrase(settings.frases[index])}`, m)
}

handler.help = [
  'add frase autor + frase',
  'edit frase número autor + frase',
  'eliminar frase número',
  'frase',
  'list frase',
]
handler.tags = ['fun']
handler.command = ['add', 'addfrase', 'edit', 'del', 'eliminar', 'frase', 'list']
handler.before = (m, { match }) => {
  const prefix = match?.[0]?.[0]
  if (!prefix || typeof m.text !== 'string') return false
  const [action, type] = m.text.slice(prefix.length).trim().split(/\s+/, 2)
  return ['list', 'edit', 'del', 'eliminar'].includes(String(action).toLowerCase()) &&
    String(type || '').toLowerCase() !== 'frase'
}

export default handler
