import moment from 'moment-timezone'

let handler = async (m, { conn, args, text, usedPrefix, command }) => {
const input = String(text || '').trim()
if (/^(?:cmd|botamigo)(?:\s|$)/i.test(input)) return
if (!input) return conn.reply(m.chat, `❀ Usa *${usedPrefix}add user +4542* o *${usedPrefix}add user 4542* para enviar una invitación.`, m)
const numberInput = input.replace(/^user\s+/i, '').replace(/\s+/g, '')
if (!/^\+?\d{4,15}$/.test(numberInput)) {
return conn.reply(m.chat, `ꕥ Ingresa un número válido con código de país, con o sin +.\n> Ejemplo: *${usedPrefix}add user +4542* o *${usedPrefix}add user 4542*`, m)
}
const number = numberInput.replace(/^\+/, '')
let group = m.chat
let link = 'https://chat.whatsapp.com/' + await conn.groupInviteCode(group)
let tag = m.sender ? '@' + m.sender.split('@')[0] : 'Usuario'
const chatLabel = m.isGroup ? (await conn.getName(m.chat) || 'Grupal') : 'Privado'
const horario = `${moment.tz('America/Caracas').format('DD/MM/YYYY hh:mm:ss A')}`
const invite = `❀ 𝗜𝗡𝗩𝗜𝗧𝗔𝗖𝗜𝗢𝗡 𝗔 𝗨𝗡 𝗚𝗥𝗨𝗣𝗢\n\nꕥ *Usuario* » ${tag}\n✿ *Chat* » ${chatLabel}\n✰ *Fecha* » ${horario}\n✦ *Link* » ${link}`
await conn.reply(`${number}@s.whatsapp.net`, invite, m, { mentions: [m.sender] })
m.reply(`❀ El enlace de invitación fue enviado al usuario correctamente.`)
}

handler.help = ['invite']
handler.tags = ['group']
handler.command = ['add', 'agregar', 'añadir']
handler.group = true
handler.botAdmin = true
handler.before = (m, { match }) => {
  const prefix = match?.[0]?.[0]
  if (!prefix || typeof m.text !== 'string') return false
  const input = m.text.slice(prefix.length).trim()
  return /^add\s+(?:cmd|chiste|impostor|impostorc|tv)(?:\s|$)/i.test(input)
}

export default handler
