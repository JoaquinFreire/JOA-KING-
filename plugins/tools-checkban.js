import fetch from 'node-fetch'

const API_BASE_URL = (process.env.EVOGB_API_BASE_URL || '').replace(/\/$/, '')
const API_KEY = process.env.EVOGB_API_KEY || ''

function formatPhoneNumber(phoneNumber) {
  return String(phoneNumber || '').replace(/\D/g, '')
}

function isValidPhoneNumber(phoneNumber) {
  return /^\d{7,15}$/.test(phoneNumber)
}

async function checkBanNumber(phoneNumber, lang = 'en') {
  if (!API_BASE_URL || !API_KEY) {
    throw new Error('Faltan las variables de entorno EVOGB_API_BASE_URL o EVOGB_API_KEY en el archivo .env')
  }
  const params = new URLSearchParams({
    number: phoneNumber,
    lang,
  })
  const url = `${API_BASE_URL}/tools/whatsapp/check-number?${params}`
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      'x-api-key': API_KEY,
      Accept: 'application/json',
    },
  })
  const body = await res.text()
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${body.slice(0, 300)}`)
  }
  return JSON.parse(body)
}

function formatResult(number, result) {
  const r = (result && result.resultado) || result || {}
  const info = r.info || {}
  const raw = r.raw || {}
  const banned = Boolean(r.isBanned)
  const lines = [
    `╭〔 ${banned ? '🔴' : '🟢'} CHECK BAN 〕⬣`,
    `┃ 📱 NUMERO › ${r.number_formatted ?? number}`,
    `╰━━━━━━━━━━━━⬣`,
    '',
    `╭〔 INFORMACION 〕⬣`,
    `┃ 📌 ESTADO: ${r.isBanned_text ?? r.status_message_text ?? '-'}`,
    `┃ ⏱️ PERMANENTE: ${r.isPermanent_text ?? '-'}`,
    `┃ ⚠️ MOTIVO: ${r.violation_type_text ?? '-'}`,
    `┃ ⌛ DURACION: ${info.duration_text ?? '-'}`,
    `┃ 📊 RIESGO: ${info.risk_text ?? '-'}`,
    `┃ 💬 APELABLE: ${r.in_app_ban_appeal_text ?? '-'}`,
    `╰━━━━━━━━━━━━⬣`,
    '',
    `╭〔 DETALLES 〕⬣`,
    `┃ ${info.description_text ?? r.status_message_text ?? '-'}`,
    `╰━━━━━━━━━━━━⬣`,
    '',
    `╭〔 TOKEN DE APELACION 〕⬣`,
    `┃ ${raw.appeal_token ?? r.ban_appeal_token ?? '-'}`,
    `╰━━━━━━━━━━━━⬣`,
  ]
  return lines.join('\n')
}

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const number = formatPhoneNumber(text)
  if (!isValidPhoneNumber(number)) {
    return conn.reply(m.chat, `❌ Número inválido.\nUso: *${usedPrefix}${command} <número de teléfono>*\nEjemplo: *${usedPrefix}${command} +5491123456789*`, m)
  }

  await m.react('🔎')
  try {
    const data = await checkBanNumber(number, 'es')
    await m.react(Boolean(data.resultado?.isBanned) ? '🔴' : '✅')
    return conn.reply(m.chat, formatResult(number, data), m)
  } catch (error) {
    console.error('[CheckBan]', error)
    await m.react('❌')
    return conn.reply(m.chat, `❌ No se pudo consultar el estado de ${number}.\n${error.message}`, m)
  }
}

handler.help = ['checkban <número>']
handler.tags = ['tools']
handler.command = ['checkban', 'checkbannum', 'bancheck', 'banchecker', 'banwa']

export default handler
