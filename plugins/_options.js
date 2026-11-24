const handler = async (m, { conn, usedPrefix, command, args, isOwner, isROwner, isAdmin, hasRoleCapability, hasRoleCommandAccess, isRoleCommandOpen, chat: chatConfig }) => {
const primaryBot = chatConfig.primaryBot
if (primaryBot && conn.user.jid !== primaryBot) throw !1
const chat = chatConfig
const aliases = {
  welcome: 'welcome',
  bienvenida: 'welcome',
  bye: 'bye',
  despedida: 'bye',
  onlyadmin: 'modoadmin',
  soloadmin: 'modoadmin',
  alertas: 'detect',
  antienlace: 'antiLink',
  modohorny: 'nsfw',
  economia: 'economy',
  rpg: 'gacha',
  roles: 'roles',
}
const toggleCommand = ['on', 'off'].includes(command.toLowerCase())
const requestedType = toggleCommand ? String(args[0] || '').toLowerCase() : command.toLowerCase()
if (!m.isGroup && !(toggleCommand && requestedType === 'webbot')) {
global.dfail('group', m, conn)
return
}
const type = aliases[requestedType] || requestedType
const displayName = { modoadmin: 'solo administradores', detect: 'alertas de grupo' }[type] || type
if (type === 'roles') {
if (!isROwner) return conn.reply(m.chat, 'Solo los owners del bot pueden prender o apagar el sistema de roles.', m)
const requestedAction = toggleCommand ? command.toLowerCase() : String(args[0] || '').toLowerCase()
if (!['on', 'off', 'enable', 'disable'].includes(requestedAction)) {
const enabled = chatConfig.rolesEnabled !== false
return conn.reply(m.chat, `El sistema de roles está *${enabled ? 'activado' : 'apagado'}*. Usa *${usedPrefix}on roles* o *${usedPrefix}off roles*.`, m)
}
const enableRoles = ['on', 'enable'].includes(requestedAction)
if ((chatConfig.rolesEnabled !== false) === enableRoles) {
return conn.reply(m.chat, `El sistema de roles ya estaba *${enableRoles ? 'activado' : 'apagado'}*.`, m)
}
chatConfig.rolesEnabled = enableRoles
await global.db.write()
return conn.reply(m.chat, enableRoles
? '✅ El sistema de roles quedó *activado*. Se restauraron los permisos y restricciones guardados para este grupo.'
: '✅ El sistema de roles quedó *apagado*. Los roles y sus restricciones quedan inactivos; el bot vuelve a sus permisos normales.', m)
}
if (toggleCommand && !['welcome', 'bye', 'modoadmin', 'detect', 'antiLink', 'nsfw', 'economy', 'gacha'].includes(type)) return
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
}} else if (!isAdmin && !isOwner && !isROwner && !hasRoleCapability?.('group_settings') && !hasRoleCommandAccess?.(command) && !isRoleCommandOpen?.(command)) {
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
}} else if (!isAdmin && !isOwner && !isROwner && !hasRoleCapability?.('group_settings') && !hasRoleCommandAccess?.(command) && !isRoleCommandOpen?.(command)) {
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
}} else if (!isAdmin && !isOwner && !isROwner && !hasRoleCapability?.('group_settings') && !hasRoleCommandAccess?.(command) && !isRoleCommandOpen?.(command)) {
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
}} else if (!isAdmin && !isOwner && !isROwner && !hasRoleCapability?.('group_settings') && !hasRoleCommandAccess?.(command) && !isRoleCommandOpen?.(command)) {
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
}} else if (!isAdmin && !isOwner && !isROwner && !hasRoleCapability?.('group_settings') && !hasRoleCommandAccess?.(command) && !isRoleCommandOpen?.(command)) {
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
}} else if (!isAdmin && !isOwner && !isROwner && !hasRoleCapability?.('group_settings') && !hasRoleCommandAccess?.(command) && !isRoleCommandOpen?.(command)) {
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
}} else if (!isAdmin && !isOwner && !isROwner && !hasRoleCapability?.('group_settings') && !hasRoleCommandAccess?.(command) && !isRoleCommandOpen?.(command)) {
global.dfail('admin', m, conn)
throw false
}
chat.gacha = isEnable
break
}}
chat[type] = isEnable
await global.db.write()
return conn.reply(m.chat, `❀ Has *${isEnable ? 'activado' : 'desactivado'}* *${displayName}* para este grupo.`, m)
}

handler.help = ['on roles', 'off roles', 'roles', 'on welcome', 'off welcome', 'on bienvenida', 'off bienvenida', 'on bye', 'off bye', 'on despedida', 'off despedida', 'welcome', 'bienvenida', 'bye', 'despedida', 'on onlyadmin', 'off onlyadmin', 'on soloadmin', 'off soloadmin', 'onlyadmin', 'soloadmin', 'on alertas', 'off alertas', 'alertas', 'nsfw', 'modohorny', 'economy', 'economia', 'rpg', 'gacha', 'detect', 'antilink', 'antienlace']
handler.tags = ['nable']
handler.command = ['roles', 'welcome', 'bienvenida', 'bye', 'despedida', 'modoadmin', 'onlyadmin', 'soloadmin', 'nsfw', 'modohorny', 'economy', 'economia', 'rpg', 'gacha', 'detect', 'alertas', 'antilink', 'antienlace', /^on$/, /^off$/]
export default handler
