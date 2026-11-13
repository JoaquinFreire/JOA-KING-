import { generarBienvenida, generarDespedida } from './_welcome.js'

const handler = async (m, { conn, command, usedPrefix, text, groupMetadata, participants = [], chat }) => {
let action = command
let value = String(text || '').trim()
const placeholders = '{user}/{usuario}, {name}/{nombre}, {group}/{grupo}, {desc}/{descripcion}, {members}/{miembros}/{count}, {date}/{fecha}, {time}/{hora}, {datetime}/{fecha_hora}, {weekday}/{dia}, {month}/{mes}, {year}/{año}'
if (command === 'edit') {
if (/^mudae\b/i.test(value)) return
const match = /^(welcome|bye)\s+([\s\S]+)$/i.exec(value)
if (!match) return
action = match[1].toLowerCase() === 'welcome' ? 'setwelcome' : 'setbye'
value = match[2].trim()
} else if (command === 'editwelcome') {
action = 'setwelcome'
} else if (command === 'editbye') {
action = 'setbye'
} else if (command === 'editgp') {
action = 'setgp'
}
if (action === 'setgp') {
return m.reply(`✦ Ingresa la categoría que deseas modificar para tu grupo.\n\n🜸 Categorías disponibles:\n• ${usedPrefix}gpname <nuevo nombre>\n> Cambia el nombre del grupo\n• ${usedPrefix}gpdesc <nueva descripción>\n> Modifica la descripción del grupo\n• ${usedPrefix}gpbanner <imagen>\n> Establece una nueva imagen para el grupo (responde a una imagen)\n• ${usedPrefix}edit welcome <mensaje>\n> Configura el mensaje de bienvenida para nuevos miembros\n• ${usedPrefix}edit bye <mensaje>\n> Establece el mensaje de despedida al salir o ser removido un usuario\n• ${usedPrefix}welcome enable/disable · ${usedPrefix}bye enable/disable\n> Activa o desactiva cada aviso por separado\n• ${usedPrefix}testwelcome\n> Simula el mensaje de bienvenida\n• ${usedPrefix}testbye\n> Simula el mensaje de despedida\n\nVariables: ${placeholders}`)
}
try {
switch (action) {
case 'setwelcome': {
if (!value) return m.reply(`ꕥ Debes enviar un mensaje para establecerlo como mensaje de bienvenida.\n> Variables disponibles: ${placeholders}. {user}/{usuario} menciona al integrante y {name}/{nombre} muestra su nombre.\n\n✐ Ejemplo: ${usedPrefix}edit welcome ¡Bienvenido {user} a {group}! Somos {members} y hoy es {date} a las {time}.`)
chat.sWelcome = value
await global.db.write()
await m.reply(`ꕥ Has establecido el mensaje de bienvenida correctamente.\n> Puedes usar ${usedPrefix}testwelcome para ver cómo se verá el mensaje de bienvenida.`)
break
}
case 'setbye': {
if (!value) return m.reply(`ꕥ Debes enviar un mensaje para establecerlo como mensaje de despedida.\n> Variables disponibles: ${placeholders}. {user}/{usuario} menciona al integrante y {name}/{nombre} muestra su nombre.\n\n✐ Ejemplo: ${usedPrefix}edit bye ¡Chau {user}! Nos quedan {members} integrantes en {group}.`)
chat.sBye = value
await global.db.write()
await m.reply(`ꕥ Has establecido el mensaje de despedida correctamente.\n> Puedes usar ${usedPrefix}testbye para ver cómo se verá el mensaje de despedida.`)
break
}
case 'testwelcome': {
if (!chat.sWelcome) return m.reply('⚠︎ No hay mensaje de bienvenida configurado.')
const participant = participants.find((entry) => [entry.id, entry.jid, entry.lid, entry.phoneNumber].includes(m.sender)) || { id: m.sender }
const { pp: ppWel, caption: captionWel, mentions: mentionsWel } = await generarBienvenida({ conn, userId: m.sender, participant, participants, groupMetadata, chat })
if (ppWel) await conn.sendMessage(m.chat, { image: { url: ppWel }, caption: captionWel, mentions: mentionsWel }, { quoted: m })
else await conn.sendMessage(m.chat, { text: captionWel, mentions: mentionsWel }, { quoted: m })
break
}
case 'testbye': {
if (!chat.sBye) return m.reply('⚠︎ No hay mensaje de despedida configurado.')
const participant = participants.find((entry) => [entry.id, entry.jid, entry.lid, entry.phoneNumber].includes(m.sender)) || { id: m.sender }
const { pp: ppBye, caption: captionBye, mentions: mentionsBye } = await generarDespedida({ conn, userId: m.sender, participant, participants, groupMetadata, chat })
if (ppBye) await conn.sendMessage(m.chat, { image: { url: ppBye }, caption: captionBye, mentions: mentionsBye }, { quoted: m })
else await conn.sendMessage(m.chat, { text: captionBye, mentions: mentionsBye }, { quoted: m })
break
}}} catch (e) {
await m.reply(`⚠︎ Se ha producido un problema.\n> El detalle del error se mostrará a continuación. Usa ${usedPrefix}report para informarlo.\n\n${e.message}`)
}}

handler.help = ['editgp', 'editwelcome', 'editbye', 'edit welcome <mensaje>', 'edit bye <mensaje>', 'testwelcome', 'testbye']
handler.tags = ['group']
handler.command = ['setgp', 'setwelcome', 'setbye', 'editgp', 'editwelcome', 'editbye', 'edit', 'testwelcome', 'testbye']
handler.fail = (type, m, conn) => {
if (/^[%&#@]edit\s+(?!welcome\b|bye\b)/i.test(String(m.text || '').trim())) return
return global.dfail(type, m, conn)
}
handler.admin = true
handler.group = true

export default handler
