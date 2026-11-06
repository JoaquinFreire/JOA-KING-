const commandNamePattern = /^[a-z][a-z0-9_-]{1,31}$/i
const reservedNames = new Set(['add', 'list', 'del', 'edit', 'addcmd', 'listcmd', 'delcmd'])

const getChatCommands = (chat) => {
  if (!chat.customCommands || typeof chat.customCommands !== 'object' || Array.isArray(chat.customCommands)) {
    chat.customCommands = {}
  }
  return chat.customCommands
}

const matchesPattern = (pattern, commandName) => {
  if (!(pattern instanceof RegExp) || pattern.source === '(?:)') return false
  pattern.lastIndex = 0
  const matches = pattern.test(commandName)
  pattern.lastIndex = 0
  return matches
}

const hasCommandCollision = (commandName) => {
  if (reservedNames.has(commandName)) return true
  for (const [filename, plugin] of Object.entries(global.plugins || {})) {
    if (filename === 'group-customcmds.js' || !plugin?.command) continue
    const commands = Array.isArray(plugin.command) ? plugin.command : [plugin.command]
    if (commands.some((registered) =>
      typeof registered === 'string'
        ? registered.toLowerCase() === commandName
        : matchesPattern(registered, commandName)
    )) return true
  }
  return false
}

const usage = 'Uso: %add cmd <nombre> + <respuesta>, %edit cmd <nombre> + <respuesta>, %del cmd <nombre> o %list cmd.'

const handler = async (m, { conn, command, text, chat, isROwner, isOwner, isAdmin }) => {
  const args = String(text || '').trim()
  const subcommand = /^cmd(?:\s+|$)/i.exec(args)
  if (!subcommand) return
  if (!m.isGroup) return conn.reply(m.chat, 'Estos comandos personalizados solo funcionan dentro de grupos.', m)
  const commands = getChatCommands(chat || (global.db.data.chats[m.chat] = global.db.data.chats[m.chat] || {}))
  const rest = args.slice(subcommand[0].length).trim()

  if (command === 'list') {
    if (rest) return conn.reply(m.chat, usage, m)
    const names = Object.keys(commands).sort((first, second) => first.localeCompare(second, 'es'))
    if (!names.length) return conn.reply(m.chat, 'Este grupo todavía no tiene comandos personalizados.', m)
    const lines = names.map((name) => `• %${name} → ${String(commands[name]).replace(/\s+/g, ' ').slice(0, 140)}`)
    return conn.reply(m.chat, `Comandos personalizados de este grupo:\n${lines.join('\n')}`, m)
  }

  const isAdminCommand = ['add', 'del', 'edit'].includes(command)
  if (isAdminCommand && !isROwner && !isOwner && !isAdmin) {
    return conn.reply(m.chat, 'Solo los administradores del grupo pueden agregar, editar o borrar comandos.', m)
  }

  if (command === 'add' || command === 'edit') {
    if (command === 'edit' && /^mudae\b/i.test(rest)) return
    const separator = rest.indexOf('+')
    if (separator < 0) return conn.reply(m.chat, usage, m)
    const name = rest.slice(0, separator).trim().replace(/^%/, '').toLowerCase()
    const response = rest.slice(separator + 1).trim()
    if (!commandNamePattern.test(name)) {
      return conn.reply(m.chat, 'El nombre no puede tener espacios: usa 2–32 caracteres, empieza con letra y admite números, guion o guion bajo.', m)
    }
    if (!response) return conn.reply(m.chat, 'La respuesta no puede quedar vacía.', m)
    if (Buffer.byteLength(response, 'utf8') > 60000) return conn.reply(m.chat, 'La respuesta supera el máximo de 60 KB.', m)

    if (command === 'add') {
      if (Object.hasOwn(commands, name)) return conn.reply(m.chat, `El comando %${name} ya existe en este grupo. Usa %edit cmd ${name} + <respuesta> para cambiarlo.`, m)
      if (hasCommandCollision(name)) return conn.reply(m.chat, `No puedo crear %${name}: ese nombre ya está usado por un comando del bot.`, m)
      commands[name] = response
      await global.db.write()
      return conn.reply(m.chat, `Comando %${name} agregado para este grupo.`, m)
    }

    if (!Object.hasOwn(commands, name)) return conn.reply(m.chat, `No existe %${name} en este grupo. Créalo con %add cmd ${name} + <respuesta>.`, m)
    commands[name] = response
    await global.db.write()
    return conn.reply(m.chat, `Comando %${name} actualizado para este grupo.`, m)
  }

  if (command === 'del') {
    const name = rest.replace(/^%/, '').toLowerCase()
    if (!commandNamePattern.test(name)) return conn.reply(m.chat, usage, m)
    if (!Object.hasOwn(commands, name)) return conn.reply(m.chat, `No existe %${name} en este grupo.`, m)
    delete commands[name]
    await global.db.write()
    return conn.reply(m.chat, `Comando %${name} eliminado de este grupo.`, m)
  }

  return conn.reply(m.chat, usage, m)
}

handler.before = async (m, { conn, chat }) => {
  if (!m.isGroup || typeof m.text !== 'string') return
  const match = /^%\s*([a-z][a-z0-9_-]{1,31})\s*$/i.exec(m.text.trim())
  if (!match) return
  const name = match[1].toLowerCase()
  const commands = chat?.customCommands
  if (!commands || !Object.hasOwn(commands, name)) return
  await conn.reply(m.chat, String(commands[name]), m)
  return true
}

handler.help = ['add cmd <nombre> + <respuesta>', 'list cmd', 'edit cmd <nombre> + <respuesta>', 'del cmd <nombre>']
handler.tags = ['groups']
handler.command = ['add', 'list', 'edit', 'del']

export default handler
