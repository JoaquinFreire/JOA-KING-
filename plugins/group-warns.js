const getTarget = async (m) => {
  const mentioned = await m.mentionedJid
  return mentioned?.[0] || (m.quoted ? await m.quoted.sender : null)
}

const sendLongReply = async (conn, chat, text, quoted, mentions = []) => {
  const chunks = []
  let chunk = ''
  for (const line of String(text).split('\n')) {
    const next = chunk ? `${chunk}\n${line}` : line
    if (next.length > 3500 && chunk) {
      chunks.push(chunk)
      chunk = line
    } else chunk = next
  }
  if (chunk) chunks.push(chunk)
  for (let index = 0; index < chunks.length; index++) {
    await conn.sendMessage(chat, {
      text: chunks[index],
      ...(index === 0 && mentions.length ? { mentions } : {}),
    }, index === 0 && quoted ? { quoted } : {})
  }
}

const handler = async (m, { conn, text, command, usedPrefix }) => {
  try {
    const action = String(command || '').toLowerCase()
    if (['listadv', 'advlist'].includes(action)) {
      const warned = Object.entries(global.db.data.users || {}).filter(([, entry]) => Number(entry.warn) > 0)
      const lines = warned.map(([jid, entry]) => `• @${jid.split('@')[0]} · *${entry.warn}/3*`)
      return sendLongReply(conn, m.chat, `⚠️ *ADVERTENCIAS*\n${lines.length ? lines.join('\n') : 'Nadie tiene advertencias.'}`, m, warned.map(([jid]) => jid))
    }
    const who = await getTarget(m)
    if (!who || typeof who !== 'string' || !who.includes('@')) {
      const verb = action === 'good' ? 'registrar algo bueno' : action === 'goods' ? 'ver los reconocimientos' : 'aplicar una advertencia'
      return m.reply(`Mencioná a alguien o respondé a su mensaje para ${verb}.\n> Ejemplo: *${usedPrefix + command} @usuario motivo*`)
    }
    if (who === conn.user.jid) return m.reply('No puedo registrar esto para el bot.')

    const user = global.db.data.users[who] || (global.db.data.users[who] = { name: who.split('@')[0] })
    const reason = String(text || '').replace(/@\d+/g, '').trim()

    if (action === 'goods') {
      const records = Array.isArray(user.goodRecords) ? user.goodRecords : []
      if (!records.length) return conn.sendMessage(m.chat, {
        text: `🌟 @${who.split('@')[0]} todavía no tiene reconocimientos registrados.`,
        mentions: [who],
      }, { quoted: m })
      const lines = records.map((record, index) => {
        const date = Number(record.at) ? new Date(record.at).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }) : 'fecha desconocida'
        return `${index + 1}. ${date} · ${record.reason || 'Sin motivo'}`
      })
      return sendLongReply(conn, m.chat, `🌟 *RECONOCIMIENTOS DE @${who.split('@')[0]}*\nTotal: *${records.length}*\n\n${lines.join('\n')}`, m, [who])
    }

    if (action === 'good') {
      user.goodRecords = Array.isArray(user.goodRecords) ? user.goodRecords : []
      user.goodRecords.push({
        at: Date.now(),
        reason: reason || 'Sin motivo',
        by: m.sender,
        group: m.chat,
      })
      user.good = user.goodRecords.length
      return conn.sendMessage(m.chat, {
        text: `🌟 *¡GOOD REGISTRADO!*\n\n@${who.split('@')[0]} recibió un reconocimiento.\n📝 Motivo: *${reason || 'Sin motivo'}*\n🏅 Total: *${user.good.toLocaleString('es-AR')}*`,
        mentions: [who],
      }, { quoted: m })
    }

    if (['delwarn', 'unwarn'].includes(action)) {
      if (!Number(user.warn)) return m.reply('Esa persona tiene 0 advertencias.')
      user.warn = Math.max(0, Number(user.warn) - 1)
      return conn.sendMessage(m.chat, {
        text: `✅ Se quitó una advertencia a @${who.split('@')[0]}. Quedan *${user.warn}/3*.`,
        mentions: [who],
      }, { quoted: m })
    }

    const groupInfo = await conn.groupMetadata(m.chat)
    const ownerGroup = groupInfo.owner || `${m.chat.split('-')[0]}@s.whatsapp.net`
    const ownerBot = `${global.owner[0][0]}@s.whatsapp.net`
    if (who === ownerGroup) return m.reply('No puedo ponerle advertencias al propietario del grupo.')
    if (who === ownerBot) return m.reply('No puedo ponerle advertencias al propietario del bot.')

    user.warn = (Number(user.warn) || 0) + 1
    await conn.sendMessage(m.chat, {
      text: `⚠️ *@${who.split('@')[0]} recibió una advertencia.*\nMotivo: ${reason || 'Sin motivo especificado'}\nAdvertencias: *${user.warn}/3*`,
      mentions: [who],
    }, { quoted: m })
    if (user.warn >= 3) {
      user.warn = 0
      await conn.sendMessage(m.chat, {
        text: `🚪 *@${who.split('@')[0]} superó las 3 advertencias y será eliminado del grupo.*`,
        mentions: [who],
      }, { quoted: m })
      await conn.groupParticipantsUpdate(m.chat, [who], 'remove')
    }
  } catch (error) {
    return m.reply(`⚠️ Hubo un problema. Usa *${usedPrefix}report* para informarlo.\n\n${error.message}`)
  }
}

handler.help = ['warn @usuario [motivo]', 'Good @usuario [motivo] (o respondiendo)', 'goods @usuario (o respondiendo)', 'delwarn @usuario', 'listadv']
handler.tags = ['group']
handler.command = ['advertencia', 'warn', 'addwarn', 'good', 'goods', 'delwarn', 'unwarn', 'listadv', 'advlist']
handler.group = true
handler.admin = true
handler.botAdmin = true

export default handler
