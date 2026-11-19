import { generarBienvenida, generarDespedida } from './_welcome.js'

const defaultWelcome = '¡Bienvenido/a {user} a {group}!'
const defaultBye = 'Adiós {user}, te esperamos de vuelta en {group}.'

const handler = async (m, { conn, command, usedPrefix, text, groupMetadata, participants = [], chat }) => {
  let action = command
  let value = String(text || '').trim()

  if (command === 'edit') {
    if (/^mudae\b/i.test(value)) return
    const match = /^(welcome|bye)(?:\s+([\s\S]*))?$/i.exec(value)
    if (!match) return
    action = match[1].toLowerCase() === 'welcome' ? 'setwelcome' : 'setbye'
    value = String(match[2] || '').trim()
  } else if (command === 'reset') {
    const match = /^(welcome|bye)$/i.exec(value)
    if (!match) return
    action = match[1].toLowerCase() === 'welcome' ? 'resetwelcome' : 'resetbye'
  } else if (command === 'editwelcome') {
    action = 'setwelcome'
  } else if (command === 'editbye') {
    action = 'setbye'
  } else if (command === 'editgp') {
    action = 'setgp'
  }

  if (action === 'setgp') {
    const placeholders = '{user}/{usuario}, {name}/{nombre}, {group}/{grupo}, {desc}/{descripcion}, {members}/{miembros}/{count}, {date}/{fecha}, {time}/{hora}'
    return m.reply(`Elige qué quieres modificar para este grupo:\n\n• ${usedPrefix}edit welcome <mensaje> — mensaje al entrar alguien.\n• ${usedPrefix}edit bye <mensaje> — mensaje al salir alguien.\n• ${usedPrefix}reset welcome o ${usedPrefix}reset bye — restaurar el mensaje predeterminado.\n• ${usedPrefix}welcome enable/disable y ${usedPrefix}bye enable/disable — activar o desactivar cada aviso.\n• ${usedPrefix}testwelcome y ${usedPrefix}testbye — probar los mensajes.\n\nVariables: ${placeholders}.`)
  }

  try {
    switch (action) {
      case 'resetwelcome': {
        chat.sWelcome = defaultWelcome
        await global.db.write()
        return m.reply(`✅ La bienvenida volvió al mensaje predeterminado. Puedes verla con ${usedPrefix}testwelcome.`)
      }
      case 'resetbye': {
        chat.sBye = defaultBye
        await global.db.write()
        return m.reply(`✅ La despedida volvió al mensaje predeterminado. Puedes verla con ${usedPrefix}testbye.`)
      }
      case 'setwelcome': {
        if (!value) return m.reply(`Debes escribir el mensaje que quieres usar para la bienvenida.\n\nVariables disponibles:\n• {user} o {usuario}: menciona al integrante.\n• {name} o {nombre}: nombre del integrante.\n• {group} o {grupo}: nombre del grupo.\n• {members}, {miembros} o {count}: cantidad de integrantes.\n• {date} o {fecha}: fecha actual.\n• {time} o {hora}: hora actual.\n• {desc} o {descripcion}: descripción del grupo.\n\nEjemplo:\n${usedPrefix}edit welcome ¡Bienvenido {user} a {group}! Hoy es {date} y somos {members}.`)
        chat.sWelcome = value
        await global.db.write()
        return m.reply(`✅ La bienvenida quedó configurada. Puedes probarla con ${usedPrefix}testwelcome.`)
      }
      case 'setbye': {
        if (!value) return m.reply(`Debes escribir el mensaje que quieres usar para la despedida.\n\nVariables disponibles:\n• {user} o {usuario}: menciona al integrante.\n• {name} o {nombre}: nombre del integrante.\n• {group} o {grupo}: nombre del grupo.\n• {members}, {miembros} o {count}: cantidad de integrantes.\n• {date} o {fecha}: fecha actual.\n• {time} o {hora}: hora actual.\n• {desc} o {descripcion}: descripción del grupo.\n\nEjemplo:\n${usedPrefix}edit bye Chau {user}, te esperamos de vuelta en {group}.`)
        chat.sBye = value
        await global.db.write()
        return m.reply(`✅ La despedida quedó configurada. Puedes probarla con ${usedPrefix}testbye.`)
      }
      case 'testwelcome': {
        const participant = participants.find((entry) => [entry.id, entry.jid, entry.lid, entry.phoneNumber].includes(m.sender)) || { id: m.sender }
        const { pp, caption, mentions } = await generarBienvenida({ conn, userId: m.sender, participant, participants, groupMetadata, chat })
        if (pp) await conn.sendMessage(m.chat, { image: { url: pp }, caption, mentions }, { quoted: m })
        else await conn.sendMessage(m.chat, { text: caption, mentions }, { quoted: m })
        return
      }
      case 'testbye': {
        const participant = participants.find((entry) => [entry.id, entry.jid, entry.lid, entry.phoneNumber].includes(m.sender)) || { id: m.sender }
        const { pp, caption, mentions } = await generarDespedida({ conn, userId: m.sender, participant, participants, groupMetadata, chat })
        if (pp) await conn.sendMessage(m.chat, { image: { url: pp }, caption, mentions }, { quoted: m })
        else await conn.sendMessage(m.chat, { text: caption, mentions }, { quoted: m })
        return
      }
    }
  } catch (error) {
    await m.reply(`⚠️ Hubo un problema al configurar el mensaje. Usa ${usedPrefix}report para informarlo.\n\n${error.message}`)
  }
}

handler.help = ['editgp', 'editwelcome', 'editbye', 'edit welcome <mensaje>', 'edit bye <mensaje>', 'reset welcome', 'reset bye', 'testwelcome', 'testbye']
handler.tags = ['group']
handler.command = ['setgp', 'setwelcome', 'setbye', 'editgp', 'editwelcome', 'editbye', 'edit', 'reset', 'testwelcome', 'testbye']
handler.fail = (type, m, conn) => {
  const raw = String(m.text || '').trim()
  if (/^[%&#@]edit\s+(?!welcome\b|bye\b)/i.test(raw)) return
  if (/^[%&#@]reset\s+(?!welcome\b|bye\b)/i.test(raw)) return
  return global.dfail(type, m, conn)
}
handler.admin = true
handler.group = true

export default handler
