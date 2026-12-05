const normalizeName = (value) => String(value || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

const getConfiguredCandidates = (conn) => {
  const candidates = new Set()
  const add = (value) => {
    if (typeof value === 'string' && value.endsWith('@newsletter')) candidates.add(value)
  }

  for (const value of Object.values(global.ch || {})) add(value)
  for (const value of global.db?.data?.settings?.newsletterChannels || []) add(value)
  const chats = conn?.chats
  if (chats instanceof Map) {
    for (const jid of chats.keys()) add(jid)
  } else if (chats && typeof chats === 'object') {
    for (const jid of Object.keys(chats)) add(jid)
  }
  for (const chat of Object.values(global.db?.data?.chats || {})) add(chat?.upcanalJid)
  return [...candidates]
}

const getKnownChannels = async (conn) => {
  if (typeof conn.newsletterMetadata !== 'function') {
    throw new Error('Esta conexión de Baileys no ofrece newsletterMetadata.')
  }
  const channels = await Promise.all(getConfiguredCandidates(conn).map(async (jid) => {
    try {
      const info = await conn.newsletterMetadata('jid', jid)
      return info ? { jid, name: info.name || jid } : null
    } catch {
      return null
    }
  }))
  return channels.filter(Boolean)
}

const getSource = (m) => m.quoted || m

const parseChannelInvite = (value) => {
  const input = String(value || '').trim()
  const candidate = /^https?:\/\//i.test(input) ? input : `https://${input}`
  let url
  try {
    url = new URL(candidate)
  } catch {
    return null
  }
  if (!['https:', 'http:'].includes(url.protocol)) return null
  if (!['whatsapp.com', 'www.whatsapp.com'].includes(url.hostname.toLowerCase())) return null
  return /^\/channel\/([0-9A-Za-z]{20,24})\/?$/.exec(url.pathname)?.[1] || null
}

const sendSourceToChannel = async (conn, targetJid, source, commandText, isCurrentMessage = false) => {
  const mediaType = source.mediaType || (source.mediaMessage && Object.keys(source.mediaMessage)[0])
  const sourceType = String(source.mtype || '')
  const isNonTextMessage = sourceType && !['conversation', 'extendedTextMessage'].includes(sourceType)
  if ((mediaType || isNonTextMessage) && conn.copyNForward) {
    const original = source.fakeObj || source.vM || source
    const message = JSON.parse(JSON.stringify(original))
    const content = message.message?.[mediaType]
    if (content && typeof content === 'object' && 'caption' in content) {
      if (String(commandText || '').trim()) content.caption = String(commandText).trim()
      else if (isCurrentMessage) content.caption = ''
    }
    return conn.copyNForward(targetJid, message, true)
  }
  if (mediaType && typeof source.download === 'function') {
    const media = await source.download()
    if (!media) throw new Error('No pude descargar el contenido multimedia del mensaje.')
    const type = mediaType.replace(/Message$/i, '').toLowerCase()
    const sourceMessage = source.message || source.fakeObj?.message || {}
    const sourceContent = sourceMessage[mediaType] || source.msg || {}
    const caption = String(commandText || sourceContent.caption || '').trim()
    if (type === 'image') return conn.sendMessage(targetJid, { image: media, ...(caption ? { caption } : {}) })
    if (type === 'video') {
      return conn.sendMessage(targetJid, {
        video: media,
        ...(caption ? { caption } : {}),
        ...(sourceContent.gifPlayback ? { gifPlayback: true } : {}),
      })
    }
    if (type === 'audio') {
      return conn.sendMessage(targetJid, {
        audio: media,
        mimetype: sourceContent.mimetype || 'audio/mpeg',
        ...(sourceContent.ptt ? { ptt: true } : {}),
      })
    }
    if (type === 'sticker') return conn.sendMessage(targetJid, { sticker: media })
    if (type === 'document') {
      return conn.sendMessage(targetJid, {
        document: media,
        mimetype: sourceContent.mimetype || 'application/octet-stream',
        fileName: sourceContent.fileName || 'archivo',
        ...(caption ? { caption } : {}),
      })
    }
    throw new Error(`Baileys no tiene un envío multimedia configurado para ${type}.`)
  }

  const body = String(commandText || source.text || '').trim()
  if (!body) throw new Error('Responde a un mensaje o envía texto junto con %upcanal.')
  return conn.sendMessage(targetJid, { text: body })
}

const handler = async (m, { conn, command, text, isOwner, isROwner, usedPrefix = '%' }) => {
  const input = String(text || '').trim()
  const isChannelMessageEdit = command === 'edit' && /^canalmsg(?:\s|$)/i.test(input)
  if (command === 'edit' && !/^canal\s*\+/i.test(input) && !isChannelMessageEdit) return
  if (!['edit', 'upcanal'].includes(command)) return
  if (!isOwner && !isROwner) return conn.reply(m.chat, 'Solo los owners pueden configurar o publicar en el canal.', m)

  if (command === 'edit') {
    if (isChannelMessageEdit) {
      if (/^canalmsg\s+(?:off|quitar|desactivar)$/i.test(input)) {
        delete global.db.data.settings?.newsletterMessageChannel
        await global.db.write?.()
        return conn.reply(m.chat, 'Se quitó el canal de origen para los mensajes.', m)
      }

      const match = /^canalmsg\s+(\S+)\s*\+\s*(.+)$/i.exec(input)
      if (!match) {
        return conn.reply(m.chat, `Uso: ${usedPrefix}edit canalmsg <link del canal> + <nombre>\nPara quitarlo: ${usedPrefix}edit canalmsg quitar`, m)
      }
      const inviteCode = parseChannelInvite(match[1])
      const name = match[2].trim()
      if (!inviteCode || !name || name.length > 100) {
        return conn.reply(m.chat, 'El enlace debe ser de un canal de WhatsApp y el nombre debe tener entre 1 y 100 caracteres.', m)
      }

      await conn.reply(m.chat, `Validando el canal *${name}* con WhatsApp...`, m)
      let info
      let timeout
      try {
        info = await Promise.race([
          conn.newsletterMetadata('invite', inviteCode),
          new Promise((_, reject) => {
            timeout = setTimeout(() => reject(new Error('WhatsApp tardó demasiado en responder. Inténtalo otra vez más tarde.')), 30_000)
            timeout.unref?.()
          }),
        ])
      } catch (error) {
        console.error('[EDIT-CANALMSG] No se pudo validar el enlace:', error?.stack || error)
        return conn.reply(m.chat, `No pude validar el enlace del canal: ${error?.message || error}`, m)
      } finally {
        clearTimeout(timeout)
      }
      if (!info?.id?.endsWith('@newsletter')) {
        return conn.reply(m.chat, 'WhatsApp no devolvió un canal válido para ese enlace.', m)
      }
      global.db.data.settings ||= {}
      const previousChannel = global.db.data.settings.newsletterMessageChannel
      global.db.data.settings.newsletterMessageChannel = {
        jid: info.id,
        name,
        inviteCode,
      }
      try {
        await global.db.write()
      } catch (error) {
        if (previousChannel === undefined) delete global.db.data.settings.newsletterMessageChannel
        else global.db.data.settings.newsletterMessageChannel = previousChannel
        console.error('[EDIT-CANALMSG] No se pudo guardar la configuración:', error?.stack || error)
        return conn.reply(m.chat, `El canal se validó, pero no pude guardar la configuración: ${error?.message || error}`, m)
      }
      return conn.reply(m.chat, `Canal de origen configurado: *${name}*.`, m)
    }

    if (!m.chat?.endsWith('@g.us')) return conn.reply(m.chat, 'Este comando se usa desde un grupo.', m)
    const match = /^canal\s*\+\s*(.+)$/i.exec(input)
    if (!match) return
    const requestedName = normalizeName(match[1])
    const channels = await getKnownChannels(conn)
    const matches = channels.filter((channel) => normalizeName(channel.name).includes(requestedName))
    if (!matches.length) {
      return conn.reply(m.chat, 'No encontré ese nombre entre los canales conocidos por el bot. Primero sigue el canal con %seguircanal o agrega su ID a global.ch.', m)
    }
    if (matches.length > 1) {
      return conn.reply(m.chat, `Hay varios canales que coinciden: ${matches.map((channel) => `*${channel.name}*`).join(', ')}. Especifica un nombre más exacto.`, m)
    }
    const chat = global.db.data.chats[m.chat] ||= {}
    chat.upcanalJid = matches[0].jid
    chat.upcanalName = matches[0].name
    await global.db.write?.()
    return conn.reply(m.chat, `Canal de publicaciones configurado: *${matches[0].name}*.`, m)
  }

  if (command === 'upcanal') {
    if (!m.chat?.endsWith('@g.us')) return conn.reply(m.chat, 'Este comando se usa desde un grupo.', m)
    const jid = global.db?.data?.chats?.[m.chat]?.upcanalJid
    if (!jid) return conn.reply(m.chat, 'Primero configura el canal con %edit canal + NombreCanal.', m)
    try {
      const info = await conn.newsletterMetadata('jid', jid)
      const source = getSource(m)
      await sendSourceToChannel(conn, jid, source, text, source === m)
      return conn.reply(m.chat, `Publicado en *${info.name || global.db.data.chats[m.chat].upcanalName || 'el canal'}*.`, m)
    } catch (error) {
      console.error('[UPCANAL] No se pudo publicar:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo publicar en el canal: ${error.message}`, m)
    }
  }
}

handler.help = [
  'edit canal + NombreCanal (owner)',
  'edit canalmsg <link> + <nombre> (owner)',
  'edit canalmsg quitar (owner)',
  'upcanal (owner; responde a un mensaje o envía texto/medio)',
]
handler.tags = ['owner']
handler.command = ['edit', 'upcanal']

export default handler
