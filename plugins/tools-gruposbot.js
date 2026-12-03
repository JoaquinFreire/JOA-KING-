const handler = async (m, { conn, isOwner, isROwner }) => {
  if (!isOwner && !isROwner) return conn.reply(m.chat, 'Solo los owners pueden consultar los grupos del bot.', m)

  let groups = {}
  if (typeof conn.groupFetchAllParticipating === 'function') {
    try { groups = await conn.groupFetchAllParticipating() || {} } catch (error) {
      console.error('[GRUPOS-BOT] groupFetchAllParticipating falló:', error?.message || error)
    }
  }

  const entries = groups instanceof Map ? [...groups.entries()] : Object.entries(groups || {})
  const known = new Map(entries.filter(([jid]) => jid.endsWith('@g.us')))
  const chats = conn.chats instanceof Map ? [...conn.chats.entries()] : Object.entries(conn.chats || {})
  for (const [jid, chat] of chats) {
    if (jid.endsWith('@g.us') && !known.has(jid) && chat?.metadata) known.set(jid, chat.metadata)
  }

  if (!known.size) return conn.reply(m.chat, 'No pude obtener los grupos del bot en esta conexión.', m)

  const list = await Promise.all([...known.entries()].map(async ([jid, metadata]) => {
    if (!metadata?.subject && typeof conn.groupMetadata === 'function') {
      try { metadata = await conn.groupMetadata(jid) || metadata } catch {}
    }
    return { jid, name: String(metadata?.subject || metadata?.name || 'Grupo sin nombre').trim() }
  }))
  list.sort((a, b) => a.name.localeCompare(b.name, 'es'))

  const lines = list.map(({ name, jid }, index) => `${index + 1}. *${name}*\n   ${jid}`)
  const pages = []
  for (let i = 0; i < lines.length; i += 35) pages.push(lines.slice(i, i + 35))
  for (let i = 0; i < pages.length; i++) {
    await conn.reply(m.chat, `*Grupos del bot (${list.length}) · ${i + 1}/${pages.length}*\n\n${pages[i].join('\n')}`, m)
  }
}

handler.help = ['gruposbot']
handler.tags = ['owner']
handler.command = ['gruposbot', 'botgrupos', 'listagrupos']

export default handler
