import { evoGet, EvoGBError } from '../lib/evogb-client.js'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const pregunta = String(text || '').trim()
  if (!pregunta) {
    return conn.reply(m.chat, `❌ Ingresa una pregunta.\nUso: *${usedPrefix}${command} <pregunta>*\nEjemplo: *${usedPrefix}${command} ¿Cuál es la capital de México?*`, m)
  }

  await m.react('🤖')

  try {
    const result = await evoGet('/ai/free', {
      text: pregunta,
      role: 'asistente útil de WhatsApp',
      model: 'fast',
      max_tokens: '512',
      temperature: '0.7',
      json: 'false'
    })

    if (result.kind === 'json') {
      const d = result.data
      const respuesta = d.respuesta || d.text || d.response || d.answer || JSON.stringify(d).slice(0, 1200)
      return conn.reply(m.chat, `🤖 *IA Free (EvoGB)*\n\n${respuesta}`, m)
    }
    if (result.kind === 'text') {
      return conn.reply(m.chat, `🤖 *IA Free (EvoGB)*\n\n${result.data}`, m)
    }
    return conn.reply(m.chat, `🤖 *IA Free (EvoGB)*\n\n${JSON.stringify(result.data).slice(0, 1200)}`, m)
  } catch (error) {
    console.error('[IAFree]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error consultando IA:\n${msg}`, m)
  }
}

handler.help = ['iafree <pregunta>']
handler.tags = ['ia']
handler.command = ['iafree']

export default handler
