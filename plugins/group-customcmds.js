import { getGroupRoleLabel, isGroupRolesEnabled, isRoleAssignablePlugin, isRoleCommandSelectorForbidden, normalizeGroupRole, normalizeRoleCommandSelector, resolvePluginsForCommand, setRoleCommandAccess } from '../lib/group-roles.js'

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

const usage = 'Uso: %add cmd <nombre> + <respuesta>, %edit cmd <nombre> + <respuesta>, %del cmd <nombre> o %list cmd. Para roles: %add rol Friend + add, add chiste, add piropo, add tv, edit welcome, etc.; libera con %del rol + <acción>.'

const handler = async (m, { conn, command, text, chat, isROwner, isOwner, isAdmin, hasRoleCapability, hasRoleCommandAccess, isRoleCommandOpen }) => {
  const args = String(text || '').trim()
  const roleCommand = ['add', 'del'].includes(command) ? /^rol(?:\s+|$)/i.exec(args) : null
  if (roleCommand) {
    if (!m.isGroup) return conn.reply(m.chat, 'Los permisos de comandos por rol solo se configuran dentro de grupos.', m)
    if (!isROwner) return conn.reply(m.chat, 'Solo los owners del bot pueden asignar comandos a roles o liberarlos.', m)
    if (!isGroupRolesEnabled(chat)) return conn.reply(m.chat, 'El sistema de roles está apagado. Préndelo con *%on roles* antes de cambiar los comandos por rol.', m)
    const rest = args.slice(roleCommand[0].length).trim()
    const separator = rest.indexOf('+')
    if (separator < 0) return conn.reply(m.chat, `Uso: *${command === 'add' ? '%add rol <rol> + <comando>' : '%del rol + <comando>'}*.`, m)
    const left = rest.slice(0, separator).trim()
    const commandInput = rest.slice(separator + 1).trim().replace(/^[@%&#]+/, '')
    const commandName = normalizeRoleCommandSelector(commandInput)
    if (!commandName) return conn.reply(m.chat, 'Escribe el comando que quieres asignar o liberar.', m)
    const matches = resolvePluginsForCommand(commandName)
    if (!matches.length && isRoleCommandSelectorForbidden(commandName)) return conn.reply(m.chat, 'Ese subcomando está reservado o protegido y no se puede asignar a un rol.', m)
    if (!matches.length) return conn.reply(m.chat, `No encontré un comando del bot llamado *${commandName}* o ese comando está reservado.`, m)
    const forbidden = matches.find(([name, plugin]) => !isRoleAssignablePlugin(name, plugin))
    if (forbidden) return conn.reply(m.chat, 'Ese comando es exclusivo de owners o está protegido y no se puede asignar a un rol.', m)
    const targetChat = chat || (global.db.data.chats[m.chat] = global.db.data.chats[m.chat] || {})

    if (command === 'add') {
      const role = normalizeGroupRole(left)
      if (!role) return conn.reply(m.chat, 'Rol inválido. Usa Ayudante, Moderador, Supervisor o Coordinador.', m)
      setRoleCommandAccess(targetChat, matches.map(([name]) => name), role, commandName)
      await global.db.write()
      return conn.reply(m.chat, `✅ *%${commandName}* quedó disponible desde el rol *${getGroupRoleLabel(role)}* y todos los roles superiores.`, m)
    }

    setRoleCommandAccess(targetChat, matches.map(([name]) => name), null, commandName)
    await global.db.write()
    return conn.reply(m.chat, `✅ *%${commandName}* quedó libre para todos los miembros.`, m)
  }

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
  if (isAdminCommand && !isROwner && !isOwner && !isAdmin && !hasRoleCapability?.('group_settings') && !hasRoleCommandAccess?.(command) && !isRoleCommandOpen?.(command)) {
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

handler.help = ['add rol <rol> + <acción>', 'del rol + <acción>', 'add cmd <nombre> + <respuesta>', 'list cmd', 'edit cmd <nombre> + <respuesta>', 'del cmd <nombre>']
handler.tags = ['groups']
handler.command = ['add', 'list', 'edit', 'del']

export default handler
