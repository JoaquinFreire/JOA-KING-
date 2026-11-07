const handler = async (m, { conn }) => {
  const users = Object.entries(global.db?.data?.users || {})
    .map(([jid, user]) => ({ jid, user, aura: Number(user?.exp) || 0 }))
    .filter(({ aura }) => aura > 0)
    .sort((first, second) => second.aura - first.aura)
    .slice(0, 10)

  if (!users.length) return conn.reply(m.chat, 'Todavía nadie juntó aura. ¡La primera corona está libre! 🌟', m)

  const medals = ['🥇', '🥈', '🥉']
  const lines = await Promise.all(users.map(async ({ jid, user, aura }, index) => {
    let name = String(user?.name || '').trim()
    if (!name && typeof conn.getName === 'function') {
      try { name = String(await conn.getName(jid) || '').trim() } catch {}
    }
    const mention = `@${jid.split('@')[0].split(':')[0]}`
    const medal = medals[index] || `✦ ${String(index + 1).padStart(2, '0')}.`
    return `${medal} ${mention}${name ? ` · ${name}` : ''}\n   ✨ *${aura.toLocaleString('es-AR')} aura*`
  }))

  const message = `╭━━━ ✨ *SALÓN DE LA AURA* ✨ ━━━╮\n│ Los 10 que más brillo juntaron\n╰━━━━━━━━━━━━━━━━━━━━━━╯\n\n${lines.join('\n\n')}\n\n🌠 Seguí farmeando: cada punto te acerca a la corona.`
  return conn.sendMessage(m.chat, { text: message, mentions: users.map(({ jid }) => jid) }, { quoted: m })
}

handler.help = ['topau']
handler.tags = ['rpg']
handler.command = ['topau', 'topaura']
handler.group = true

export default handler
