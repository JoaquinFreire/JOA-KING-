const normalizeInput = (value) => String(value || '').trim().replace(/^@/, '')

const parseTarget = (input) => {
  const value = normalizeInput(input)
  const lid = /^(\d+)@lid$/i.exec(value)
  if (lid) return { jid: `${lid[1]}@lid`, kind: 'LID', identifier: lid[1] }

  const digits = value.replace(/[+\s().-]/g, '')
  if (!/^\d{7,15}$/.test(digits)) return null
  return { jid: `${digits}@s.whatsapp.net`, kind: 'número', identifier: digits }
}

const handler = async (m, { conn, text, usedPrefix, isOwner, isROwner }) => {
  if (!isOwner && !isROwner) return conn.reply(m.chat, 'Este informe de directorio y dispositivos está reservado al owner del bot.', m)

  const target = parseTarget(text)
  if (!target) {
    return conn.reply(m.chat, `Uso: ${usedPrefix}infouser <número E.164 o LID>\nEjemplos: ${usedPrefix}infouser +5491112345678 · ${usedPrefix}infouser 123456789@lid\n${usedPrefix}checkban usa la misma consulta, pero WhatsApp no revela el estado de baneo de otra cuenta.`, m)
  }

  const lines = [
    '*INFORME DE WHATSAPP / USYNC*',
    `Identificador solicitado: ${target.identifier}`,
    `Tipo: ${target.kind}`,
    `JID consultado: ${target.jid}`,
  ]

  let resolvedJid = target.jid
  let contactResult = null
  if (target.kind === 'LID') {
    try {
      const cached = global.lidResolver?.getUserInfo?.(target.identifier)
      const mappedJid = cached?.jid || await global.lidResolver?.resolveLid?.(target.jid, m.chat, 2)
      if (typeof mappedJid === 'string' && mappedJid.includes('@')) {
        resolvedJid = mappedJid
        lines.push(`Número asociado conocido por este bot: ${mappedJid}`)
      } else {
        lines.push('Número asociado: el bot no tiene una asociación LID/PN disponible.')
      }
    } catch (error) {
      lines.push(`Resolución LID: no disponible (${error?.message || 'error de consulta'}).`)
    }
  } else if (typeof conn.onWhatsApp === 'function') {
    try {
      const results = await conn.onWhatsApp(target.jid)
      contactResult = Array.isArray(results) ? results.find((item) => item?.jid) || null : null
      lines.push(`Directorio de WhatsApp: ${contactResult?.exists ? 'el número aparece registrado' : 'el número no aparece en la respuesta del directorio'}.`)
      if (contactResult?.jid) {
        resolvedJid = contactResult.jid
        lines.push(`JID devuelto por el directorio: ${contactResult.jid}`)
      }
    } catch (error) {
      lines.push(`Consulta de directorio: no disponible (${error?.message || 'error de consulta'}).`)
    }
  } else {
    lines.push('Consulta de directorio: onWhatsApp no está disponible en esta conexión.')
  }

  let devices = null
  if (typeof conn.getUSyncDevices === 'function') {
    try {
      devices = await conn.getUSyncDevices([resolvedJid], false, false)
      lines.push(`USync: consulta de dispositivos completada; ${devices.length} dispositivo(s) devuelto(s).`)
      if (devices.length) {
        lines.push('Dispositivos expuestos por el protocolo:')
        for (const device of devices.slice(0, 20)) {
          lines.push(`• ${device.jid || `${device.user}@${device.server}:${device.device}`} · ID ${device.device ?? 'sin ID'} · ${device.isHosted ? 'alojado' : 'estándar'}`)
          lines.push(`  Índice de clave: ${device.keyIndex ?? 'no expuesto'}`)
        }
        if (devices.length > 20) lines.push(`• Se omitieron ${devices.length - 20} entradas adicionales.`)
      }
    } catch (error) {
      lines.push(`USync: consulta no disponible (${error?.message || 'error de consulta'}).`)
    }
  } else {
    lines.push('USync: getUSyncDevices no está disponible en esta conexión.')
  }

  lines.push('Plataforma (Android/iPhone): no se puede deducir de forma fiable de esta respuesta.')
  lines.push('Baneo de WhatsApp: desconocido; el protocolo no expone el estado de sanción de otra cuenta.')
  lines.push('Un resultado vacío o un error de consulta no demuestra que la cuenta esté baneada.')

  return conn.reply(m.chat, lines.join('\n'), m)
}

handler.command = ['infouser', 'checkban']
handler.help = ['infouser <número E.164|LID>', 'checkban <número E.164|LID>']
handler.tags = ['owner']
handler.owner = true

export default handler
