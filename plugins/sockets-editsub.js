import Jimp from 'jimp'
import { clearMenuImage, saveMenuImage } from '../lib/menu-image.js'

const menuLinks = {
  menucanal: { label: 'Canal', host: 'whatsapp.com', path: /^\/channel\/[\w-]+\/?$/i, example: 'https://whatsapp.com/channel/...' },
  menugrupo: { label: 'Grupo principal', host: 'chat.whatsapp.com', path: /^\/[\w-]+\/?$/, example: 'https://chat.whatsapp.com/...' },
}

const handler = async (m, { conn, command, usedPrefix, text, isOwner, isROwner }) => {
let action = command
let value = String(text || '').trim()
if (command === 'edit') {
const [menuOption, ...linkParts] = value.split(/\s+/)
const menuKey = menuOption.toLowerCase()
if (Object.hasOwn(menuLinks, menuKey)) {
  if (!isOwner && !isROwner) return conn.reply(m.chat, 'Solo el owner o el socket pueden editar los enlaces del menú.', m)
  const { label, host, path, example } = menuLinks[menuKey]
  let link
  try { link = new URL(linkParts.join(' ')) } catch {}
  if (link?.protocol !== 'https:' || link.hostname.replace(/^www\./, '') !== host || link.username || link.password || link.port || !path.test(link.pathname)) {
    return conn.reply(m.chat, `Uso ${usedPrefix}edit ${menuKey} ${example}\nPegá un enlace válido de WhatsApp.`, m)
  }

  link.hash = ''
  const settings = global.db.data.settings ||= {}
  const socketSettings = settings[conn.user.jid] ||= {}
  socketSettings[menuKey] = link.href
  await global.db.write()
  return conn.reply(m.chat, `✦ *${label}* actualizado en el menú.\n${link.href}`, m)
}
if (menuKey === 'mimg') {
  const sender = String(m.sender || '').replace(/:\d+(?=@)/, '')
  const socketIds = [conn.user?.jid, conn.user?.id].filter(Boolean).map((jid) => String(jid).replace(/:\d+(?=@)/, ''))
  const ownerIds = (global.owner || []).map((owner) => String(owner).replace(/\D/g, '')).filter(Boolean)
  const senderNumber = sender.split('@')[0].replace(/\D/g, '')
  if (!isOwner && !isROwner && !socketIds.includes(sender) && !ownerIds.includes(senderNumber)) {
    return conn.reply(m.chat, 'Solo el owner o este socket pueden cambiar la imagen del menú.', m)
  }

  const setting = linkParts.join(' ').trim().toLowerCase()
  if (['off', 'no', 'borrar', 'eliminar', 'delete'].includes(setting)) {
    await clearMenuImage(conn)
    return conn.reply(m.chat, 'Se quitó la imagen de los menús de este socket.', m)
  }

  const media = m.quoted || m
  const mime = String(media.mimetype || media.msg?.mimetype || media.message?.imageMessage?.mimetype || '')
  if (!mime.startsWith('image/')) {
    return conn.reply(m.chat, `Uso: responde a una imagen con *${usedPrefix}edit mimg* o envía una imagen con ese texto. Usa *${usedPrefix}edit mimg off* para quitarla.`, m)
  }
  try {
    const image = await media.download()
    await saveMenuImage(conn, image)
    return conn.reply(m.chat, 'Imagen del menú guardada para este socket. Desde ahora se adjunta a los menús de texto.', m)
  } catch (error) {
    return conn.reply(m.chat, `No pude guardar esa imagen.\n> ${error?.message || error}`, m)
  }
}
const match = /^(pfp|image|status|bio|username|user)\s*([\s\S]*)$/i.exec(value)
if (!match) return
action = ({ pfp: 'setpfp', image: 'setimage', status: 'setstatus', bio: 'setbio', username: 'setusername', user: 'setuser' })[match[1].toLowerCase()]
value = match[2].trim()
} else {
const aliases = {
  editpfp: 'setpfp',
  editimage: 'setimage',
  editstatus: 'setstatus',
  editbio: 'setbio',
  editusername: 'setusername',
  edituser: 'setuser',
}
if (aliases[command]) action = aliases[command]
else if (!['setpfp', 'setimage', 'setstatus', 'setbio', 'setusername', 'setuser'].includes(command)) return
}
const isSubBots = [conn.user.jid, ...global.owner.map(number => `${number}@s.whatsapp.net`)].includes(m.sender)
if (!isSubBots) return m.reply(`❀ El comando *${command}* solo puede ser ejecutado por el Socket.`)
try {
switch (action) {
case 'setpfp': case 'setimage': {
const q = m.quoted || m
const mime = (q.msg || q).mimetype || ''
if (!/image\/(png|jpe?g)/.test(mime)) return conn.reply(m.chat, `❀ Por favor, responde o envía una imagen válida para cambiar la foto de perfil.`, m)
const media = await q.download()
if (!media) return conn.reply(m.chat, `ꕥ No se pudo obtener la imagen.`, m)
const image = await Jimp.read(media)
const buffer = await image.getBufferAsync(Jimp.MIME_JPEG)
await conn.updateProfilePicture(conn.user.jid, buffer)
conn.reply(m.chat, `❀ Se cambió la *foto de perfil* del Socket correctamente.`, m)
break
}
case 'setstatus': case 'setbio': {
if (!value) return conn.reply(m.chat, `❀ Por favor, ingresa la nueva biografía que deseas ponerme.`, m)
await conn.updateProfileStatus(value)
conn.reply(m.chat, `❀ Se cambió la biografía del Socket a *"${value}"* correctamente.`, m)
break
}
case 'setusername': case 'setuser': {
if (!value) return conn.reply(m.chat, '❀ Ingresa el nuevo nombre de usuario que deseas establecer.', m)
if (value.length < 3 || value.length > 25)
return conn.reply(m.chat, 'ꕥ El nombre debe tener entre 3 y 25 caracteres.')
await conn.updateProfileName(value)
m.reply(`❀ Se cambió el nombre de usuario a *${value}* correctamente.`)
break
}}} catch (error) {
m.reply(`⚠︎ Se ha producido un problema.\n> Usa *${usedPrefix}report* para informarlo.\n\n${error.message}`)
}}

handler.help = ['editpfp', 'editimage', 'editstatus', 'editbio', 'editusername', 'edituser', 'edit pfp', 'edit status', 'edit username', 'edit menucanal <enlace>', 'edit menugrupo <enlace>', 'edit mimg (responde a una imagen)', 'edit mimg off']
handler.tags = ['socket']
handler.command = ['setpfp', 'setimage', 'setstatus', 'setbio', 'setusername', 'setuser', 'editpfp', 'editimage', 'editstatus', 'editbio', 'editusername', 'edituser', 'edit']

export default handler
