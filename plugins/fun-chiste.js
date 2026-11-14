import { readFileSync, writeFileSync } from 'fs'
import { fileURLToPath } from 'url'

const chistesFile = fileURLToPath(new URL('../chistes.json', import.meta.url))

const italicLetters = Array.from('𝑎𝑏𝑐𝑑𝑒𝑓𝑔ℎ𝑖𝑗𝑘𝑙𝑚𝑛𝑜𝑝𝑞𝑟𝑠𝑡𝑢𝑣𝑤𝑥𝑦𝑧')
const formatAuthor = (author) => Array.from(String(author).normalize('NFD').toLowerCase(), (character) => {
  const codePoint = character.codePointAt(0)
  return codePoint >= 97 && codePoint <= 122 ? italicLetters[codePoint - 97] : character
}).join('')
const formatChiste = (chiste) => `“${chiste.text}”\n\n> _${formatAuthor(chiste.author)}_`
const normalizeCategory = (category) => String(category || '')
  .normalize('NFD')
  .replace(/\p{Diacritic}/gu, '')
  .trim()
  .replace(/\s+/g, ' ')
  .toLocaleLowerCase('es')
const readChistes = () => {
  const chistes = JSON.parse(readFileSync(chistesFile, 'utf8'))
  return Array.isArray(chistes) ? chistes : []
}
const saveChistes = (chistes) => writeFileSync(chistesFile, `${JSON.stringify(chistes, null, 2)}\n`)
const parseChiste = (input) => {
  const firstSeparator = input.indexOf('+')
  if (firstSeparator < 0) return null
  const secondSeparator = input.indexOf('+', firstSeparator + 1)
  const author = input.slice(0, firstSeparator).trim()
  const categoria = secondSeparator < 0 ? 'otros' : input.slice(firstSeparator + 1, secondSeparator).trim()
  const text = input.slice(secondSeparator < 0 ? firstSeparator + 1 : secondSeparator + 1).trim()
  if (!author || !categoria || !text) return null
  return { author, categoria, text }
}

const handler = async (m, { conn, command, text, usedPrefix, isOwner }) => {
  if (command === 'list' && String(text || '').trim().toLowerCase() === 'nosex') return
  if (/^botamigo(?:\s|$)/i.test(String(text || '').trim())) return
  if (command === 'edit' && /^(?:mudae\b|profile|pais|birth|genre|genero|description|desc|meta|primary|welcome|bye|pfp|image|status|bio|username|user|noveruna)\b/i.test(String(text || '').trim())) return
  if (['list', 'edit', 'eliminar', 'del'].includes(command) && !isOwner) {
    return conn.reply(m.chat, 'Solo el owner puede listar, editar o eliminar chistes.', m)
  }

  const chistes = readChistes()

  if (command === 'list') {
    if (String(text || '').trim().toLowerCase() !== 'chiste') {
      return conn.reply(m.chat, `Formato: *${usedPrefix}list chiste*`, m)
    }
    if (!chistes.length) return conn.reply(m.chat, 'Todavía no hay chistes en la lista.', m)

    const list = chistes.map((chiste, index) => `*${index + 1}.* ${formatChiste(chiste)}`).join('\n\n')
    return conn.reply(m.chat, `🎭 *Lista de chistes · ${chistes.length}*\n\n${list}`, m)
  }

  if (command === 'add' || command === 'addchiste') {
    if (command === 'add' && !/^chiste(?:\s|$)/i.test(String(text || '').trim())) return
    const input = command === 'add' ? String(text || '').trim().replace(/^chiste\s*/i, '') : String(text || '')
    const chiste = parseChiste(input)
    const usage = command === 'addchiste'
      ? `Formato: *${usedPrefix}addchiste autor + [categoria +] chiste*`
      : `Formato: *${usedPrefix}add chiste autor + [categoria +] chiste*`
    if (!chiste) return conn.reply(m.chat, usage, m)
    if (chiste.author.length > 80 || chiste.categoria.length > 40 || chiste.text.length > 500) {
      return conn.reply(m.chat, 'El autor puede tener hasta 80 caracteres, la categoría hasta 40 y el chiste hasta 500.', m)
    }

    chistes.push(chiste)
    saveChistes(chistes)
    return conn.reply(m.chat, `Chiste agregado. Ya hay ${chistes.length} en la lista.`, m)
  }

  if (command === 'edit') {
    const match = String(text || '').trim().match(/^chiste\s+(\d+)\s+(.+)$/i)
    if (!match) return conn.reply(m.chat, `Formato: *${usedPrefix}edit chiste número autor + chiste*`, m)

    const index = Number(match[1]) - 1
    if (!chistes[index]) return conn.reply(m.chat, `No existe el chiste número ${match[1]}.`, m)
    const separator = match[2].indexOf('+')
    if (separator < 0) return conn.reply(m.chat, `Formato: *${usedPrefix}edit chiste número autor + chiste*`, m)

    const author = match[2].slice(0, separator).trim()
    const joke = match[2].slice(separator + 1).trim()
    if (!author || !joke) return conn.reply(m.chat, `Formato: *${usedPrefix}edit chiste número autor + chiste*`, m)
    if (author.length > 80 || joke.length > 500) {
      return conn.reply(m.chat, 'El autor puede tener hasta 80 caracteres y el chiste hasta 500.', m)
    }

    chistes[index] = { author, categoria: chistes[index].categoria || 'otros', text: joke }
    saveChistes(chistes)
    return conn.reply(m.chat, `Chiste número ${match[1]} editado.`, m)
  }

  if (command === 'del' && !/^chiste(?:\s|$)/i.test(String(text || '').trim())) return
  if (command === 'eliminar' || command === 'del') {
    const deleteText = command === 'del' ? String(text || '').trim().replace(/^chiste\s*/i, '') : String(text || '').trim()
    const match = command === 'del' ? deleteText.match(/^(\d+)$/) : deleteText.match(/^chiste\s+(\d+)$/i)
    if (!match) return conn.reply(m.chat, `Formato: *${usedPrefix}eliminar chiste número*`, m)

    const index = Number(match[1]) - 1
    if (!chistes[index]) return conn.reply(m.chat, `No existe el chiste número ${match[1]}.`, m)

    chistes.splice(index, 1)
    saveChistes(chistes)
    return conn.reply(m.chat, `Chiste número ${match[1]} eliminado.`, m)
  }

  if (command !== 'chiste') return
  if (!chistes.length) return conn.reply(m.chat, 'Todavía no hay chistes en la lista.', m)

  const categoryQuery = normalizeCategory(String(text || '').replace(/@\S+/g, ' '))
  const matchingChistes = categoryQuery
    ? chistes.filter((chiste) => normalizeCategory(chiste.categoria || 'otros') === categoryQuery)
    : chistes
  if (categoryQuery && !matchingChistes.length) {
    const categories = [...new Set(chistes.map((chiste) => chiste.categoria || 'otros'))]
      .sort((first, second) => first.localeCompare(second, 'es'))
    return conn.reply(m.chat, `No encontré chistes de esa categoría.\nCategorías: ${categories.join(', ')}`, m)
  }

  const index = Math.floor(Math.random() * matchingChistes.length)
  const chiste = matchingChistes[index]
  const mentionedJid = await m.mentionedJid
  const contextMentions = m.msg?.contextInfo?.mentionedJid ||
    m.message?.extendedTextMessage?.contextInfo?.mentionedJid || []
  const parsedMentions = typeof conn.parseMention === 'function' ? conn.parseMention(text || '') : []
  const target = [
    ...(Array.isArray(mentionedJid) ? mentionedJid : []),
    ...(Array.isArray(contextMentions) ? contextMentions : [contextMentions]),
    ...(Array.isArray(parsedMentions) ? parsedMentions : []),
  ].find((jid) => typeof jid === 'string' && jid) || m.sender
  const targetNumber = String(target || '').split('@')[0].split(':')[0]
  const dedication = target === m.sender
    ? `🎭 Chiste para @${targetNumber}`
    : `🎭 Un chiste para @${targetNumber}`
  const message = `${dedication}\n\n${formatChiste(chiste)}`
  return conn.sendMessage(m.chat, { text: message, mentions: [target].filter(Boolean) }, { quoted: m })
}

handler.help = ['chiste [@usuario] [categoría]', 'add chiste autor + [categoría +] chiste', 'addchiste autor + chiste', 'edit chiste número autor + chiste', 'eliminar chiste número', 'list chiste']
handler.tags = ['fun']
handler.command = ['chiste', 'add', 'addchiste', 'edit', 'del', 'eliminar', 'list']
handler.customPrefix = /^(?:%|&)/
handler.before = (m, { match }) => {
  const prefix = match?.[0]?.[0]
  if (!prefix || typeof m.text !== 'string') return false
  const [action, type] = m.text.slice(prefix.length).trim().split(/\s+/, 2)
  const normalizedAction = String(action).toLowerCase()
  const normalizedType = String(type || '').toLowerCase()
  if (normalizedAction === 'add') return normalizedType !== 'chiste'
  return ['list', 'edit', 'del', 'eliminar'].includes(normalizedAction) && normalizedType !== 'chiste'
}

export default handler
