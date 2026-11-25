import { sendStickerReaction } from '../lib/sticker-reaction.js'
import { isAnimatedStickerWebP } from '../lib/sound-sticker.js'

const getBotSettings = (conn) => {
  const settings = global.db?.data?.settings || (global.db.data.settings = {})
  const botJid = String(conn?.user?.jid || conn?.user?.id || '').trim()
  if (!botJid) throw new Error('No pude identificar la cuenta del bot para guardar el sticker.')
  if (!settings[botJid] || typeof settings[botJid] !== 'object') settings[botJid] = {}
  return settings[botJid]
}

const handler = async (m, { conn, args, usedPrefix, command }) => {
  const action = String(args?.[0] || '').toLowerCase()
  const settings = getBotSettings(conn)

  if (['guardar', 'save'].includes(action)) {
    if (!m.quoted || m.quoted.mtype !== 'stickerMessage') {
      return conn.reply(m.chat, `Responde al sticker que querés guardar con *${usedPrefix + command} guardar*.`, m)
    }
    const buffer = await m.quoted.download()
    if (!Buffer.isBuffer(buffer) || !buffer.length) {
      return conn.reply(m.chat, 'No pude descargar el sticker citado. Probá con otro sticker.', m)
    }

    settings.stickerReact = {
      data: buffer.toString('base64'),
      animated: isAnimatedStickerWebP(buffer),
      savedAt: Date.now(),
    }
    await global.db.write()
    return conn.reply(m.chat, `✅ Sticker guardado. Ahora respondé al mensaje que quieras con *${usedPrefix}stickerreact* o *${usedPrefix}rst* para agregarlo como reacción.`, m)
  }

  if (['borrar', 'eliminar', 'clear', 'delete'].includes(action)) {
    if (!settings.stickerReact) return conn.reply(m.chat, 'No hay ningún sticker guardado.', m)
    delete settings.stickerReact
    await global.db.write()
    return conn.reply(m.chat, '✅ Sticker guardado eliminado.', m)
  }

  const saved = settings.stickerReact
  if (!saved?.data) {
    return conn.reply(m.chat, `Todavía no guardaste un sticker. Respondé al sticker deseado con *${usedPrefix + command} guardar*.

Después respondé al mensaje que quieras con *${usedPrefix + command}* o *${usedPrefix}rst*.
Para quitarlo: *${usedPrefix + command} borrar*.`, m)
  }
  if (!m.quoted) {
    return conn.reply(m.chat, `Respondé al mensaje donde querés que aparezca el sticker y escribí *${usedPrefix + command}*.`, m)
  }

  const parentMessageKey = m.quoted.fakeObj?.key || {
    remoteJid: m.chat,
    fromMe: Boolean(m.quoted.fromMe),
    id: m.quoted.id,
    ...(m.isGroup && m.quoted.sender ? { participant: m.quoted.sender } : {}),
  }
  if (!parentMessageKey.id) return conn.reply(m.chat, 'No pude identificar el mensaje al que querés agregar el sticker.', m)

  try {
    await sendStickerReaction(conn, m.chat, parentMessageKey, saved)
  } catch (error) {
    console.error('[STICKER REACT] No se pudo enviar la reacción nativa:', error?.stack || error)
    return conn.reply(m.chat, `No pude agregar la reacción de sticker.\n> ${error?.message || error}`, m)
  }
}

handler.help = [
  'stickerreact guardar (responde a un sticker)',
  'stickerreact (responde al mensaje para agregar una reacción de sticker)',
  'stickerreact borrar',
  'rst (alias para reaccionar con el guardado)',
]
handler.tags = ['tools', 'sticker']
handler.command = ['stickerreact', 'rst']
handler.owner = true

export default handler
