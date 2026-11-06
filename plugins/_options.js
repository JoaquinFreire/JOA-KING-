const handler = async (m, { conn, usedPrefix, command, args, isOwner, isAdmin, chat: chatConfig }) => {
const primaryBot = chatConfig.primaryBot
if (primaryBot && conn.user.jid !== primaryBot) throw !1
const chat = chatConfig
const aliases = {
  welcome: 'welcome',
  bienvenida: 'welcome',
  bye: 'bye',
  despedida: 'bye',
  onlyadmin: 'modoadmin',
  alertas: 'detect',
  antienlace: 'antiLink',
  modohorny: 'nsfw',
  economia: 'economy',
  rpg: 'gacha',
}
const toggleCommand = ['on', 'off'].includes(command.toLowerCase())
const requestedType = toggleCommand ? String(args[0] || '').toLowerCase() : command.toLowerCase()
const type = aliases[requestedType] || requestedType
if (toggleCommand && !['welcome', 'bye'].includes(type)) return
let isEnable = Boolean(chat[type])
const requestedAction = toggleCommand ? command.toLowerCase() : String(args[0] || '').toLowerCase()
if (['on', 'enable'].includes(requestedAction)) {
if (isEnable) return conn.reply(m.chat, `ꕥ *${type}* ya estaba *activado*.`, m)
isEnable = true
} else if (['off', 'disable'].includes(requestedAction)) {
if (!isEnable) return conn.reply(m.chat, `ꕥ *${type}* ya estaba *desactivado*.`, m)
isEnable = false
} else {
return conn.reply(m.chat, `「✦」Un administrador puede activar o desactivar el *${type}* utilizando:\n\n● _Activar_ » *${usedPrefix}on ${type}*\n● _Desactivar_ » *${usedPrefix}off ${type}*\n\nꕥ Estado actual » *${isEnable ? '✓ Activado' : '✗ Desactivado'}*`, m)
}
switch (type) {
case 'welcome': case 'bye': {
if (!m.isGroup) {
if (!isOwner) {
global.dfail('group', m, conn)
throw false
}} else if (!isAdmin) {
global.dfail('admin', m, conn)
throw false
}
chat[type] = isEnable
break
}
case 'modoadmin': {
if (!m.isGroup) {
if (!isOwner) {
global.dfail('group', m, conn)
throw false
}} else if (!isAdmin) {
global.dfail('admin', m, conn)
throw false
}
chat.modoadmin = isEnable
break
}
case 'detect': {
if (!m.isGroup) {
if (!isOwner) {
global.dfail('group', m, conn)
throw false
}} else if (!isAdmin) {
global.dfail('admin', m, conn)
throw false
}
chat.detect = isEnable
break
}
case 'antiLink': {
if (!m.isGroup) {
if (!isOwner) {
global.dfail('group', m, conn)
throw false
}} else if (!isAdmin) {
global.dfail('admin', m, conn)
throw false
}
chat.antiLink = isEnable
break
}
case 'nsfw': {
if (!m.isGroup) {
if (!isOwner) {
global.dfail('group', m, conn)
throw false
}} else if (!isAdmin) {
global.dfail('admin', m, conn)
throw false
}
chat.nsfw = isEnable
break
}
case 'economy': {
if (!m.isGroup) {
if (!isOwner) {
global.dfail('group', m, conn)
throw false
}} else if (!isAdmin) {
global.dfail('admin', m, conn)
throw false
}
chat.economy = isEnable
break
}
case 'gacha': {
if (!m.isGroup) {
if (!isOwner) {
global.dfail('group', m, conn)
throw false
}} else if (!isAdmin) {
global.dfail('admin', m, conn)
throw false
}
chat.gacha = isEnable
break
}}
chat[type] = isEnable
await global.db.write()
return conn.reply(m.chat, `❀ Has *${isEnable ? 'activado' : 'desactivado'}* el *${command}* para este grupo.`, m)
}

handler.help = ['on welcome', 'off welcome', 'on bienvenida', 'off bienvenida', 'on bye', 'off bye', 'on despedida', 'off despedida', 'welcome', 'bienvenida', 'bye', 'despedida', 'modoadmin', 'onlyadmin', 'nsfw', 'modohorny', 'economy', 'economia', 'rpg', 'gacha', 'detect', 'alertas', 'antilink', 'antienlace']
handler.tags = ['nable']
handler.command = ['welcome', 'bienvenida', 'bye', 'despedida', 'modoadmin', 'onlyadmin', 'nsfw', 'modohorny', 'economy', 'economia', 'rpg', 'gacha', 'detect', 'alertas', 'antilink', 'antienlace', /^on$/, /^off$/]
handler.group = true

export default handler
