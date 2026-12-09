import { normalizeSoundStickerAudio, getSoundStickerMediaDuration } from '../lib/sound-sticker.js'

const MAX_STATUS_AUDIO_SECONDS = 60

const participantJid = (participant, mode) => {
  const candidates = mode === 'lid'
    ? [participant?.lid, participant?.id, participant?.jid, participant?.phoneNumber]
    : [participant?.phoneNumber, participant?.id, participant?.jid, participant?.lid]
  return candidates.find((jid) => typeof jid === 'string' && /@(?:s\.whatsapp\.net|lid|hosted|hosted\.lid)$/.test(jid)) || null
}

const handler = async (m, { conn, text, usedPrefix, isOwner, isROwner, participants = [], groupMetadata }) => {
  if (!isOwner && !isROwner) return conn.reply(m.chat, 'Solo el owner puede publicar un estado desde la cuenta del bot.', m)
  if (!m.isGroup) return conn.reply(m.chat, 'Usa este comando en el grupo donde compartieron el audio.', m)

  const quoted = m.quoted
  const mime = String(quoted?.mimetype || quoted?.msg?.mimetype || '')
  if (!quoted || quoted.mtype !== 'audioMessage' || !mime.startsWith('audio/')) {
    return conn.reply(m.chat, `Responde al audio que querés publicar con *${usedPrefix}emusica*. El estado se publica como audio tipo nota de voz (hasta ${MAX_STATUS_AUDIO_SECONDS} segundos).`, m)
  }

  const statusJidList = [...new Set(participants.map((participant) => participantJid(participant, groupMetadata?.addressingMode)).filter(Boolean))]
  if (!statusJidList.length) return conn.reply(m.chat, 'No encontré destinatarios válidos en este grupo para el estado.', m)

  await m.react('⏳')
  try {
    const source = await quoted.download()
    if (!Buffer.isBuffer(source) || !source.length) throw new Error('No pude descargar el audio citado.')

    const duration = await getSoundStickerMediaDuration(source)
    const clipDuration = Math.min(duration, MAX_STATUS_AUDIO_SECONDS)
    const opus = await normalizeSoundStickerAudio(source, {
      ext: mime.includes('mp4') ? 'm4a' : mime.includes('mpeg') ? 'mp3' : 'ogg',
      durationSeconds: clipDuration,
    })

    const sent = await conn.sendMessage('status@broadcast', {
      audio: opus,
      mimetype: 'audio/ogg; codecs=opus',
      ptt: true,
    }, {
      statusJidList,
      backgroundColor: '#000000',
    })

    await m.react('✅')
    return conn.reply(m.chat, `Publicado como estado de audio para ${statusJidList.length} integrantes del grupo.${duration > MAX_STATUS_AUDIO_SECONDS ? ` Se recortó a ${MAX_STATUS_AUDIO_SECONDS} segundos.` : ''}${sent?.key?.id ? `\nID: ${sent.key.id}` : ''}`, m)
  } catch (error) {
    await m.react('❌')
    return conn.reply(m.chat, `No pude publicar el estado de audio.\n> ${error?.message || error}`, m)
  }
}

handler.command = ['emusica']
handler.help = ['emusica (responde a un audio; estado de hasta 60 s)']
handler.tags = ['owner']
handler.owner = true
handler.group = true

export default handler
