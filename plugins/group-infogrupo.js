import { promises as fs } from 'fs'
import { renderWelcomeTemplate } from './_welcome.js'

const handler = async (m, {conn, participants, groupMetadata, chat}) => {
const pp = await conn.profilePictureUrl(m.chat, 'image').catch(() => 'https://files.catbox.moe/xr2m6u.jpg')
const { antiLink, antiStickerMode, detect, welcome, bye, sWelcome, sBye, modoadmin, nsfw, isBanned, economy, gacha, primaryBot } = chat
const groupAdmins = participants.filter(p => p.admin)
const owner = groupMetadata.owner || groupAdmins.find(p => p.admin === 'superadmin')?.id || m.chat.split`-`[0] + '@s.whatsapp.net'
const creador = (!owner || owner.startsWith('1203') || owner.length < 15) ? 'No encontrado' : `@${owner.split('@')[0]}`
const rawPrimary = typeof chat.primaryBot === 'string' ? chat.primaryBot : '';
const botprimary = rawPrimary.endsWith('@s.whatsapp.net') ? `@${rawPrimary.split('@')[0]}` : 'Aleatorio';  
const totalreg = Object.keys(global.db.data.users).length
const templateContext = {
  userId: m.sender,
  userName: m.pushName || '',
  groupMetadata,
  groupSize: participants.length,
  date: new Date(),
}
const welcomeMessage = renderWelcomeTemplate({
  ...templateContext,
  template: sWelcome || 'Sin mensaje de bienvenida',
})
const byeMessage = renderWelcomeTemplate({
  ...templateContext,
  template: sBye || 'Sin mensaje de despedida',
})
const botJid = String(conn?.user?.jid || conn?.user?.id || conn?.jid || global.conn?.user?.jid || '').trim()
const databaseKey = botJid ? `${botJid}::${m.chat}` : m.chat

const text = `「✦」Grupo ◢ ${groupMetadata.subject} ◤

❀ *Creador* » ${creador}
✦ *Miembros* » ${participants.length} Participantes
ꕥ *Admins* » ${groupAdmins.length}
☆ *Registrados* » ${totalreg.toLocaleString()}
❖ *Bot principal* » ${botprimary}
❖ *JID del grupo* » ${m.chat}
❖ *Clave en database.json* » ${databaseKey}

*▢ Opciones:*
> ◆ *${botname}* » ${isBanned ? '✗ Desactivado' : '✓ Activado'}
> ◆ *Welcome* » ${welcome ? '✓ Activado' : '✗ Desactivado'}
> ◆ *Bye* » ${(bye ?? welcome) ? '✓ Activado' : '✗ Desactivado'}
> ◆ *Alertas* » ${detect ? '✓ Activado' : '✗ Desactivado'}
> ◆ *Anti-Link* » ${antiLink ? '✓ Activado' : '✗ Desactivado'}
> ◆ *Anti-Sticker* » ${{ all: 'Todos', audio: 'Solo audio', simple: 'Solo simples', off: 'Desactivado' }[antiStickerMode] || 'Desactivado'}
> ◆ *Only-Admin* » ${modoadmin ? '✓ Activado' : '✗ Desactivado'}
> ◆ *NSFW* » ${nsfw ? '✓ Activado' : '✗ Desactivado'}
> ◆ *Gacha* » ${gacha ? '✓ Activado' : '✗ Desactivado'}
> ◆ *Economy* » ${economy ? '✓ Activado' : '✗ Desactivado'}

*▢ Mensajes:*
> ● *Welcome* » ${welcomeMessage}
> ● *Bye* » ${byeMessage}`
conn.sendFile(m.chat, pp, 'img.jpg', text, m, false, { mentions: [owner, rawPrimary, m.sender] })
}

handler.help = ['infogrupo']
handler.tags = ['grupo']
handler.command = ['infogrupo', 'gp']
handler.group = true

export default handler