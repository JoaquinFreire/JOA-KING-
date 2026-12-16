const normalizeInput = (value) => String(value || '').trim().replace(/^@/, '')

const parseTarget = (input) => {
  const value = normalizeInput(input)
  const lid = /^(\d+)@lid$/i.exec(value)
  if (lid) return { jid: `${lid[1]}@lid`, kind: 'LID', identifier: lid[1] }

  const digits = value.replace(/[+\s().-]/g, '')
  if (!/^\d{7,15}$/.test(digits)) return null
  return { jid: `${digits}@s.whatsapp.net`, kind: 'número', identifier: digits }
}

const optionalText = (value) => typeof value === 'string' && value.trim() ? value.trim().slice(0, 1000) : ''

const requestBanStatus = async (number) => {
  const baseUrl = String(process.env.EVOGB_API_BASE_URL || '').trim().replace(/\/+$/, '')
  const apiKey = String(process.env.EVOGB_API_KEY || '').trim()
  if (!baseUrl || !apiKey) {
    throw new Error('Falta configurar EVOGB_API_BASE_URL y EVOGB_API_KEY en el entorno del bot.')
  }

  const params = new URLSearchParams({ key: apiKey, number, lang: 'es' })
  const response = await fetch(`${baseUrl}/tools/whatsapp/check-number?${params}`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  })
  const body = await response.text()
  if (!response.ok) throw new Error(`La API respondió HTTP ${response.status}.`)

  let data
  try { data = JSON.parse(body) } catch { throw new Error('La API devolvió una respuesta que no es JSON.') }
  const result = data?.resultado
  if (!result || typeof result.isBanned !== 'boolean') {
    throw new Error('La API devolvió una respuesta sin el estado de baneo esperado.')
  }
  return { ...result, info: result.info && typeof result.info === 'object' ? result.info : {}, raw: data.raw || result.raw || {} }
}

const formatBanStatus = (number, result) => {
  const info = result.info || {}
  const status = optionalText(result.isBanned_text) || optionalText(result.status_message_text) || (result.isBanned ? 'Baneado' : 'No baneado')
  const lines = [
    '*CONSULTA DE ESTADO DE WHATSAPP*',
    `Número: ${optionalText(result.number_formatted) || number}`,
    `Estado: ${status}`,
    `Baneo permanente: ${optionalText(result.isPermanent_text) || (typeof result.isPermanent === 'boolean' ? (result.isPermanent ? 'Sí' : 'No') : 'Sin dato')}`,
    `Motivo: ${optionalText(result.violation_type_text) || 'Sin dato'}`,
    `Duración: ${optionalText(info.duration_text) || 'Sin dato'}`,
    `Riesgo: ${optionalText(info.risk_text) || 'Sin dato'}`,
    `Apelable desde la app: ${optionalText(result.in_app_ban_appeal_text) || 'Sin dato'}`,
    `Detalles: ${optionalText(info.description_text) || optionalText(result.status_message_text) || 'Sin detalles'}`,
  ]
  const appealToken = optionalText(result.ban_appeal_token) || optionalText(result.raw?.appeal_token)
  if (appealToken) lines.push(`Token de apelación: ${appealToken}`)
  return lines.join('\n')
}

const handler = async (m, { conn, text, usedPrefix, command, isOwner, isROwner }) => {
  if (!isOwner && !isROwner) return conn.reply(m.chat, 'Este comando está reservado al owner del bot.', m)

  if (command === 'checkban') {
    const number = String(text || '').replace(/\D/g, '')
    if (!/^\d{7,15}$/.test(number)) {
      return conn.reply(m.chat, `Uso: ${usedPrefix}checkban <número con código de país>\nEjemplo: ${usedPrefix}checkban +5491112345678`, m)
    }
    await m.react('🔎').catch(() => {})
    try {
      const result = await requestBanStatus(number)
      await m.react(result.isBanned ? '🔴' : '✅').catch(() => {})
      return conn.reply(m.chat, formatBanStatus(number, result), m)
    } catch (error) {
      console.warn('[CHECKBAN] No se pudo consultar el estado:', error?.message || error)
      await m.react('❌').catch(() => {})
      return conn.reply(m.chat, `No pude consultar el estado.\n> ${error?.message || String(error)}`, m)
    }
  }

  const target = parseTarget(text)
  if (!target) {
    return conn.reply(m.chat, `Uso: ${usedPrefix}infouser <número E.164 o LID>\nEjemplos: ${usedPrefix}infouser +5491112345678 · ${usedPrefix}infouser 123456789@lid`, m)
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
handler.help = ['infouser <número E.164|LID>', 'checkban <número con código de país>']
handler.tags = ['owner']
handler.owner = true

export default handler
