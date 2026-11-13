import ws from 'ws'

const handler = async (m, { conn, command, text }) => {
if (command === 'edit') {
if (/^mudae\b/i.test(String(text || '').trim())) return
const match = /^primary\s+([\s\S]+)$/i.exec(String(text || '').trim())
if (!match) return
} else if (command !== 'setprimary' && command !== 'editprimary') {
return
}
const subBots = [...new Set([...global.conns.filter((conn) => conn.user && conn.ws.socket && conn.ws.socket.readyState !== ws.CLOSED).map((conn) => conn.user.jid)])]
if (global.conn?.user?.jid && !subBots.includes(global.conn.user.jid)) {
subBots.push(global.conn.user.jid)
}
const chat = global.db.data.chats[m.chat]
const mentionedJid = await m.mentionedJid
const who = mentionedJid[0] ? mentionedJid[0] : m.quoted ? await m.quoted.sender : false
if (!who) return conn.reply(m.chat, `❀ Por favor, menciona a un Socket para hacerlo Bot principal del grupo.`, m)
if (!subBots.includes(who)) return conn.reply(m.chat, `ꕥ El usuario mencionado no es un Socket de: *${botname}*.`, m)
if (chat.primaryBot === who) {
return conn.reply(m.chat, `ꕥ @${who.split`@`[0]} ya esta como Bot primario en este grupo.`, m, { mentions: [who] });
}
try {
chat.primaryBot = who
conn.reply(m.chat, `❀ Se ha establecido a @${who.split`@`[0]} como Bot primario de este grupo.\n> Ahora todos los comandos de este grupo serán ejecutados por @${who.split`@`[0]}.`, m, { mentions: [who] })
} catch (e) {
conn.reply(m.chat, `⚠︎ Se ha producido un problema.\n> Usa *${usedPrefix}report* para informarlo.\n\n${e.message}`, m)
}}

handler.help = ['editprimary', 'edit primary']
handler.tags = ['grupo']
handler.command = ['setprimary', 'editprimary', 'edit']
handler.group = true
handler.fail = (type, m, conn) => {
if (/^[%&#@]edit\s+(?!primary\b)/i.test(String(m.text || '').trim())) return
return global.dfail(type, m, conn)
}
handler.admin = true

export default handler
