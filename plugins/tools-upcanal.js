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

const getAdminChannels = async (conn) => {
  if (typeof conn.newsletterMetadata !== 'function') {
    throw new Error('Esta conexión de Baileys no ofrece newsletterMetadata.')
  }
  const channels = await Promise.all(getConfiguredCandidates(conn).map(async (jid) => {
    try {
      const info = await conn.newsletterMetadata('jid', jid)
      const role = String(info?.viewer_metadata?.role || info?.viewerMetadata?.role || '').toUpperCase()
      return role === 'ADMIN' || role === 'OWNER' ? { jid, name: info.name || jid } : null
    } catch {
      return null
    }
  }))
  return channels.filter(Boolean)
}

const getSource = (m) => m.quoted || m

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

const handler = async (m, { conn, command, text, isOwner, isROwner }) => {
  if (command === 'edit' && !/^canal\s*\+/i.test(String(text || '').trim())) return
  if (!['edit', 'upcanal'].includes(command)) return
  if (!m.chat?.endsWith('@g.us')) return conn.reply(m.chat, 'Este comando se usa desde un grupo.', m)
  if (!isOwner && !isROwner) return conn.reply(m.chat, 'Solo los owners pueden configurar o publicar en el canal.', m)

  if (command === 'edit') {
    const match = /^canal\s*\+\s*(.+)$/i.exec(String(text || '').trim())
    if (!match) return
    const requestedName = normalizeName(match[1])
    const channels = await getAdminChannels(conn)
    const matches = channels.filter((channel) => normalizeName(channel.name).includes(requestedName))
    if (!matches.length) {
      return conn.reply(m.chat, 'No encontré un canal seguido donde el bot figure como admin o owner. Los canales disponibles deben estar en la lista que sigue este bot.', m)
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
    const jid = global.db?.data?.chats?.[m.chat]?.upcanalJid
    if (!jid) return conn.reply(m.chat, 'Primero configura el canal con %edit canal + NombreCanal.', m)
    try {
      const info = await conn.newsletterMetadata('jid', jid)
      const role = String(info?.viewer_metadata?.role || info?.viewerMetadata?.role || '').toUpperCase()
      if (role !== 'ADMIN' && role !== 'OWNER') {
        return conn.reply(m.chat, 'El bot ya no figura como admin de ese canal. Configura otro con %edit canal + NombreCanal.', m)
      }
      const source = getSource(m)
      await sendSourceToChannel(conn, jid, source, text, source === m)
      return conn.reply(m.chat, `Publicado en *${info.name || global.db.data.chats[m.chat].upcanalName || 'el canal'}*.`, m)
    } catch (error) {
      console.error('[UPCANAL] No se pudo publicar:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo publicar en el canal: ${error.message}`, m)
    }
  }
}

handler.help = ['edit canal + NombreCanal (owner)', 'upcanal (owner; responde a un mensaje o envía texto/medio)']
handler.tags = ['owner']
handler.command = ['edit', 'upcanal']

export default handler
