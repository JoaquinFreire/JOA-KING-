import fetch from 'node-fetch'
import Jimp from 'jimp'

const handler = async (m, { conn, command, usedPrefix, text }) => {
let action = command
let value = String(text || '').trim()
if (command === 'edit') {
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

handler.help = ['editpfp', 'editimage', 'editstatus', 'editbio', 'editusername', 'edituser', 'edit pfp', 'edit status', 'edit username']
handler.tags = ['socket']
handler.command = ['setpfp', 'setimage', 'setstatus', 'setbio', 'setusername', 'setuser', 'editpfp', 'editimage', 'editstatus', 'editbio', 'editusername', 'edituser', 'edit']

export default handler
