const ROLE_ORDER = ['ayudante', 'moderador', 'supervisor', 'coordinador']

const ROLE_INFO = {
  ayudante: {
    label: '🟢 Friend',
    capabilities: ['fake_messages'],
  },
  moderador: {
    label: '🔵 Master',
    capabilities: ['fake_messages', 'warnings', 'delete_messages'],
  },
  supervisor: {
    label: '🟣 Senior',
    capabilities: ['fake_messages', 'warnings', 'delete_messages', 'kick_members', 'mass_moderation', 'tag_members'],
  },
  coordinador: {
    label: '🟡 Tipazo',
    capabilities: ['fake_messages', 'warnings', 'delete_messages', 'kick_members', 'mass_moderation', 'tag_members', 'group_settings', 'bot_settings', 'execute_html'],
  },
}

const ROLE_ALIASES = {
  ayudante: 'ayudante',
  helper: 'ayudante',
  friend: 'ayudante',
  moderador: 'moderador',
  moderator: 'moderador',
  master: 'moderador',
  supervisor: 'supervisor',
  senior: 'supervisor',
  coordinador: 'coordinador',
  coordinator: 'coordinador',
  tipazo: 'coordinador',
}

const PLUGIN_CAPABILITIES = {
  'tools-fakemsg.js': 'fake_messages',
  'tools-fakemsg2.js': 'fake_messages',
  'group-warns.js': 'warnings',
  'group-delete.js': 'delete_messages',
  'group-kick.js': 'kick_members',
  'group-kicknum.js': 'mass_moderation',
  'group-inactivos.js': 'mass_moderation',
  'group-hidetag.js': 'tag_members',
  'group-setgp.js': 'group_settings',
  'group-setwelcome.js': 'group_settings',
  'group-settings.js': 'group_settings',
  'group-revoke.js': 'group_settings',
  'group-setprimary.js': 'bot_settings',
  '_options.js': 'group_settings',
  'group-banchat.js': 'bot_settings',
  'group-customcmds.js': 'group_settings',
  'tools-ejecutar.js': 'execute_html',
}

const DEFAULT_ROLE_COMMANDS = { 'tools-ejecutar.js': 'coordinador' }
const NEVER_ROLE_COMMANDS = new Set(['promote', 'promover', 'demote', 'degradar'])

export const normalizeGroupRole = (value) => ROLE_ALIASES[String(value || '').trim().toLowerCase()] || null
export const isGroupRolesEnabled = (chat) => chat?.rolesEnabled !== false
export const getGroupRoleLabel = (role) => ROLE_INFO[normalizeGroupRole(role)]?.label || String(role || '')
export const getGroupRoleRank = (role) => ROLE_ORDER.indexOf(normalizeGroupRole(role))
export const getGroupRoleNames = () => ROLE_ORDER.map((role) => ({ role, label: ROLE_INFO[role].label }))
export const getGroupRoleCapabilities = (role) => [...(ROLE_INFO[normalizeGroupRole(role)]?.capabilities || [])]
export const getGoodRoleForCount = (count) => {
  if (count >= 50) return 'coordinador'
  if (count >= 30) return 'supervisor'
  if (count >= 15) return 'moderador'
  if (count >= 5) return 'ayudante'
  return null
}

const matchesCommand = (plugin, commandName) => {
  const entries = Array.isArray(plugin?.command) ? plugin.command : [plugin?.command]
  return entries.some((entry) => {
    if (typeof entry === 'string') return entry.toLowerCase() === commandName
    if (!(entry instanceof RegExp)) return false
    entry.lastIndex = 0
    const matched = entry.test(commandName)
    entry.lastIndex = 0
    return matched
  })
}

export const resolvePluginsForCommand = (input, plugins = global.plugins || {}) => {
  const commandName = String(input || '').trim().replace(/^[@%&#]+/, '').split(/\s+/)[0].toLowerCase()
  if (!commandName || NEVER_ROLE_COMMANDS.has(commandName)) return []
  return Object.entries(plugins).filter(([, plugin]) => matchesCommand(plugin, commandName))
}

export const isRoleAssignablePlugin = (pluginName, plugin) => {
  const name = String(pluginName || '').split(/[\\/]/).pop()
  if (name === 'group-goods.js') return false
  if (NEVER_ROLE_COMMANDS.has(name.replace(/\.js$/, ''))) return false
  if (plugin?.owner || plugin?.rowner) return false
  if (name.startsWith('owner-')) return false
  if (name !== 'tools-ejecutar.js' && plugin?.tags?.includes('owner')) return false
  return true
}

export const getMinimumRoleForPlugin = (chat, pluginName) => {
  if (String(pluginName || '').split(/[\\/]/).pop() === 'group-goods.js') return null
  if (!isGroupRolesEnabled(chat)) return null
  const overrides = chat?.roleCommandAccess
  if (overrides && Object.hasOwn(overrides, pluginName)) return normalizeGroupRole(overrides[pluginName])
  return normalizeGroupRole(DEFAULT_ROLE_COMMANDS[pluginName])
}

export const getMinimumRoleForCommand = (chat, commandName, plugins = global.plugins || {}) => {
  const matches = resolvePluginsForCommand(commandName, plugins)
  const roles = matches.map(([name]) => getMinimumRoleForPlugin(chat, name)).filter(Boolean)
  return roles.sort((first, second) => getGroupRoleRank(second) - getGroupRoleRank(first))[0] || null
}

export const isRoleCommandExplicitlyOpen = (chat, commandName, plugins = global.plugins || {}) => {
  if (!isGroupRolesEnabled(chat)) return false
  const overrides = chat?.roleCommandAccess
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) return false
  return resolvePluginsForCommand(commandName, plugins).some(([name]) => Object.hasOwn(overrides, name) && overrides[name] === false)
}

export const setRoleCommandAccess = (chat, pluginNames, role) => {
  chat.roleCommandAccess = chat.roleCommandAccess && typeof chat.roleCommandAccess === 'object' && !Array.isArray(chat.roleCommandAccess)
    ? chat.roleCommandAccess
    : {}
  for (const name of pluginNames) chat.roleCommandAccess[name] = role || false
}

export const getRoleCommandAccessList = (chat, role) => {
  if (!isGroupRolesEnabled(chat)) return []
  const access = { ...DEFAULT_ROLE_COMMANDS, ...(chat?.roleCommandAccess || {}) }
  const commands = Object.entries(access)
    .filter(([, requiredRole]) => normalizeGroupRole(requiredRole) && getGroupRoleRank(requiredRole) <= getGroupRoleRank(role))
    .flatMap(([pluginName]) => {
      const plugin = global.plugins?.[pluginName]
      const registered = Array.isArray(plugin?.command)
        ? plugin.command.filter((entry) => typeof entry === 'string')
        : typeof plugin?.command === 'string' ? [plugin.command] : []
      return registered.length ? registered.map((command) => `%${command}`) : [`%${pluginName.replace(/\.js$/, '')}`]
    })
  return [...new Set(commands)]
}

const identityAliases = (values = []) => [...new Set(values
  .filter((value) => typeof value === 'string' && value.trim())
  .map((value) => value.trim().replace(/:\d+(?=@)/, '').toLowerCase())
)]

export const getAssignedGroupRole = (chat, sender, participant = {}) => {
  if (!isGroupRolesEnabled(chat)) return null
  const aliases = identityAliases([sender, participant.id, participant.jid, participant.lid, participant.phoneNumber])
  const roles = []
  for (const assignments of [chat?.groupRoles, chat?.groupGoodRoles]) {
    if (!assignments || typeof assignments !== 'object' || Array.isArray(assignments)) continue
    for (const [jid, role] of Object.entries(assignments)) {
      if (aliases.includes(jid.trim().replace(/:\d+(?=@)/, '').toLowerCase())) roles.push(normalizeGroupRole(role))
    }
  }
  return roles.filter(Boolean).sort((first, second) => getGroupRoleRank(second) - getGroupRoleRank(first))[0] || null
}

export const hasGroupRoleCapability = (chat, sender, participant, capability) => {
  const role = getAssignedGroupRole(chat, sender, participant)
  const info = ROLE_INFO[role]
  return Boolean(info?.capabilities.includes(capability))
}

export const getPluginRoleCapability = (pluginName, plugin) =>
  plugin?.roleCapability || PLUGIN_CAPABILITIES[String(pluginName || '').split(/[\\/]/).pop()] || null

export const canUseRoleCapability = ({ chat, sender, participant, capability, isAdmin, isOwner, isROwner }) =>
  Boolean(isAdmin || isOwner || isROwner || hasGroupRoleCapability(chat, sender, participant, capability))

export const resolveGroupMember = async ({ conn, chatId, input, mentionedJid, quotedSender, participants = [] }) => {
  const mention = (Array.isArray(mentionedJid) ? mentionedJid[0] : mentionedJid) || quotedSender || ''
  const rawInput = String(input || '').trim()
  const numberMatch = rawInput.match(/(?:^|\s)\+?(\d{8,15})(?:$|\s)/)
  const targetDigits = numberMatch?.[1] || (mention ? '' : rawInput.replace(/\D/g, ''))
  const normalize = (value) => String(value || '').trim().replace(/:\d+(?=@)/, '').toLowerCase()
  const digits = (value) => String(value || '').replace(/\D/g, '')

  let member = null
  if (mention) {
    const wanted = normalize(mention)
    member = participants.find((participant) => [participant.id, participant.jid, participant.lid, participant.phoneNumber]
      .some((identity) => normalize(identity) === wanted)) || null
  } else if (targetDigits) {
    member = participants.find((participant) => [participant.phoneNumber, participant.id, participant.jid, participant.lid]
      .some((identity) => digits(identity) === targetDigits)) || null
  }

  if (!member && mention) {
    const wanted = normalize(mention)
    member = participants.find((participant) => [participant.id, participant.jid, participant.lid, participant.phoneNumber]
      .some((identity) => normalize(identity) === wanted)) || null
  }
  if (!member) return null

  const addressingMode = (await conn.groupMetadata(chatId).catch(() => ({})))?.addressingMode
  const identifiers = addressingMode === 'lid'
    ? [member.lid, member.id, member.jid, member.phoneNumber]
    : addressingMode === 'pn'
      ? [member.phoneNumber, member.id, member.jid, member.lid]
      : [member.id, member.jid, member.lid, member.phoneNumber]
  const jid = identifiers.find((value) => typeof value === 'string' && /@(?:s\.whatsapp\.net|lid)$/.test(value))
  const phone = String(member.phoneNumber || member.jid || member.id || '').replace(/\D/g, '')
  return jid ? { jid, participant: member, phone } : null
}
