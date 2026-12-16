import { evoGet, EvoGBError } from '../lib/evogb-client.js'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const pregunta = String(text || '').trim()
  if (!pregunta) {
    return conn.reply(m.chat, `❌ Ingresa una pregunta.\nUso: *${usedPrefix}${command} <pregunta>*\nEjemplo: *${usedPrefix}${command} ¿Cuál es la capital de México?*`, m)
  }

  await m.react('🤖')

  try {
    const result = await evoGet('/ai/copilot', { text: pregunta })

    if (result.kind === 'json') {
      const d = result.data
      const respuesta = d.respuesta || d.text || d.response || d.answer || JSON.stringify(d).slice(0, 1200)
      return conn.reply(m.chat, `🤖 *Copilot (EvoGB)*\n\n${respuesta}`, m)
    }
    if (result.kind === 'text') {
      return conn.reply(m.chat, `🤖 *Copilot (EvoGB)*\n\n${result.data}`, m)
    }
    return conn.reply(m.chat, `🤖 *Copilot (EvoGB)*\n\n${JSON.stringify(result.data).slice(0, 1200)}`, m)
  } catch (error) {
    console.error('[Copilot]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error consultando Copilot:\n${msg}`, m)
  }
}

handler.help = ['copilot <pregunta>']
handler.tags = ['ia']
handler.command = ['copilot']

export default handler
