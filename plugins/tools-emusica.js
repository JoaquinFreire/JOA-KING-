import { normalizeSoundStickerAudio, getSoundStickerMediaDuration } from '../lib/sound-sticker.js'

const MAX_STATUS_AUDIO_SECONDS = 60
const normalizeJid = (jid) => String(jid || '').trim().replace(/:\d+(?=@)/, '').toLowerCase()

const handler = async (m, { conn, usedPrefix, isOwner, isROwner, participants = [], groupMetadata }) => {
  if (!isOwner && !isROwner) return conn.reply(m.chat, 'Solo el owner puede publicar un estado desde la cuenta del bot.', m)
  if (!m.isGroup) return conn.reply(m.chat, 'Usa este comando en el grupo donde compartieron el audio.', m)

  const quoted = m.quoted
  const mime = String(quoted?.mimetype || quoted?.msg?.mimetype || '')
  if (!quoted || quoted.mtype !== 'audioMessage' || !mime.startsWith('audio/')) {
    return conn.reply(m.chat, `Responde al audio que queres publicar con *${usedPrefix}emusica*. Se publicara como estado de este grupo (hasta ${MAX_STATUS_AUDIO_SECONDS} segundos).`, m)
  }

  const botJids = new Set([conn.user?.id, conn.user?.lid].map(normalizeJid).filter(Boolean))
  const botParticipant = participants.find((participant) =>
    [participant?.id, participant?.jid, participant?.lid, participant?.phoneNumber]
      .some((jid) => botJids.has(normalizeJid(jid)))
  )
  if (!botParticipant) return conn.reply(m.chat, 'El bot no aparece como integrante de este grupo.', m)
  if (groupMetadata?.announce && ![true, 'admin', 'superadmin'].includes(botParticipant.admin)) {
    return conn.reply(m.chat, 'El grupo solo permite publicar a administradores y el bot no es administrador.', m)
  }

  await m.react('\u23f3')
  try {
    const source = await quoted.download()
    if (!Buffer.isBuffer(source) || !source.length) throw new Error('No pude descargar el audio citado.')

    const duration = await getSoundStickerMediaDuration(source)
    const clipDuration = Math.min(duration, MAX_STATUS_AUDIO_SECONDS)
    const opus = await normalizeSoundStickerAudio(source, {
      ext: mime.includes('mp4') ? 'm4a' : mime.includes('mpeg') ? 'mp3' : 'ogg',
      durationSeconds: clipDuration,
    })

    const sent = await conn.sendMessage(m.chat, {
      audio: opus,
      mimetype: 'audio/ogg; codecs=opus',
      ptt: true,
    }, {
      groupStatus: true,
      backgroundColor: '#000000',
    })

    await m.react('\u2705')
    return conn.reply(m.chat, `Publicado como estado de audio del grupo.${duration > MAX_STATUS_AUDIO_SECONDS ? ` Se recorto a ${MAX_STATUS_AUDIO_SECONDS} segundos.` : ''}${sent?.key?.id ? `\nID: ${sent.key.id}` : ''}`, m)
  } catch (error) {
    await m.react('\u274c')
    return conn.reply(m.chat, `No pude publicar el estado de audio.\n> ${error?.message || error}`, m)
  }
}

handler.command = ['emusica']
handler.help = ['emusica (responde a un audio; estado del grupo de hasta 60 s)']
handler.tags = ['owner']
handler.owner = true
handler.group = true

export default handler
