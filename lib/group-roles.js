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
const ACTION_COMMANDS = new Set(['add', 'edit', 'del', 'list'])
const ACTION_QUALIFIERS = {
  add: new Set(['rol', 'cmd', 'chiste', 'piropo', 'tv', 'impostor', 'impostorc', 'botamigo']),
  edit: new Set(['cmd', 'chiste', 'piropo', 'botamigo', 'welcome', 'bye', 'primary', 'meta', 'profile', 'pais', 'birth', 'genre', 'genero', 'description', 'desc', 'pfp', 'image', 'status', 'bio', 'username', 'user']),
  del: new Set(['rol', 'cmd', 'chiste', 'piropo', 'tv', 'impostor', 'botamigo']),
  list: new Set(['cmd', 'chiste', 'piropo', 'tv', 'impostorc', 'botamigo', 'roles']),
}
const NEVER_ROLE_SELECTORS = new Set(['add rol', 'del rol', 'list roles', 'edit chiste', 'del chiste', 'list chiste', 'edit piropo', 'del piropo', 'list piropo', 'del tv'])
const QUALIFIED_COMMAND_PLUGINS = {
  add: ['group-add.js'],
  del: ['group-delete.js'],
  'add rol': ['group-customcmds.js'],
  'del rol': ['group-customcmds.js'],
  'add cmd': ['group-customcmds.js'], 'edit cmd': ['group-customcmds.js'], 'del cmd': ['group-customcmds.js'], 'list cmd': ['group-customcmds.js'],
  'add chiste': ['fun-chiste.js'], 'edit chiste': ['fun-chiste.js'], 'del chiste': ['fun-chiste.js'], 'list chiste': ['fun-chiste.js'],
  'add piropo': ['fun-piropo.js'], 'edit piropo': ['fun-piropo.js'], 'del piropo': ['fun-piropo.js'], 'list piropo': ['fun-piropo.js'],
  'add tv': ['fun-tv.js'], 'del tv': ['fun-tv.js'], 'list tv': ['fun-tv.js'],
  'add impostor': ['fun-impostor.js'], 'del impostor': ['fun-impostor.js'], 'add impostorc': ['fun-impostor.js'], 'list impostorc': ['fun-impostor.js'],
  'add botamigo': ['botamigo.js'], 'edit botamigo': ['botamigo.js'], 'del botamigo': ['botamigo.js'], 'list botamigo': ['botamigo.js'],
  'edit welcome': ['group-setwelcome.js'], 'edit bye': ['group-setwelcome.js'], 'edit primary': ['group-setprimary.js'],
  'edit meta': ['profile-setmeta.js'], 'edit profile': ['profile-setprofile.js'], 'list roles': ['group-promote.js'],
  'edit pais': ['profile-setprofile.js'], 'edit birth': ['profile-setprofile.js'], 'edit genre': ['profile-setprofile.js'],
  'edit genero': ['profile-setprofile.js'], 'edit description': ['profile-setprofile.js'], 'edit desc': ['profile-setprofile.js'],
  'edit pfp': ['sockets-editsub.js'], 'edit image': ['sockets-editsub.js'], 'edit status': ['sockets-editsub.js'],
  'edit bio': ['sockets-editsub.js'], 'edit username': ['sockets-editsub.js'], 'edit user': ['sockets-editsub.js'],
}

export const normalizeRoleCommandSelector = (input) => {
  const words = String(input || '').trim().replace(/^[@%&#]+/, '').toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return ''
  return ACTION_COMMANDS.has(words[0]) && ACTION_QUALIFIERS[words[0]]?.has(words[1]) ? `${words[0]} ${words[1]}` : words[0]
}
export const isRoleCommandSelectorForbidden = (input) => NEVER_ROLE_SELECTORS.has(normalizeRoleCommandSelector(input))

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
  const selector = normalizeRoleCommandSelector(input)
  const commandName = selector.split(/\s+/)[0]
  if (!commandName || NEVER_ROLE_COMMANDS.has(commandName)) return []
  if (NEVER_ROLE_SELECTORS.has(selector)) return []
  if (Object.hasOwn(QUALIFIED_COMMAND_PLUGINS, selector)) {
    return QUALIFIED_COMMAND_PLUGINS[selector].filter((name) => plugins[name]?.command).map((name) => [name, plugins[name]])
  }
  if (ACTION_COMMANDS.has(commandName)) return []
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

export const getMinimumRoleForCommand = (chat, commandName, plugins = global.plugins || {}, pluginName = '') => {
  const selector = normalizeRoleCommandSelector(commandName)
  const matches = resolvePluginsForCommand(selector, plugins).filter(([name]) => !pluginName || name === pluginName)
  const exactKey = `@${selector}`
  if (Object.hasOwn(chat?.roleCommandAccess || {}, exactKey)) {
    if (!matches.length) return null
    return normalizeGroupRole(chat.roleCommandAccess[exactKey])
  }
  const roles = matches.map(([name]) => getMinimumRoleForPlugin(chat, name)).filter(Boolean)
  return roles.sort((first, second) => getGroupRoleRank(second) - getGroupRoleRank(first))[0] || null
}

export const isRoleCommandExplicitlyOpen = (chat, commandName, plugins = global.plugins || {}, pluginName = '') => {
  if (!isGroupRolesEnabled(chat)) return false
  const overrides = chat?.roleCommandAccess
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) return false
  const selector = normalizeRoleCommandSelector(commandName)
  if (Object.hasOwn(overrides, `@${selector}`)) {
    return overrides[`@${selector}`] === false && resolvePluginsForCommand(selector, plugins).some(([name]) => !pluginName || name === pluginName)
  }
  return resolvePluginsForCommand(selector, plugins).some(([name]) => (!pluginName || name === pluginName) && Object.hasOwn(overrides, name) && overrides[name] === false)
}

export const setRoleCommandAccess = (chat, pluginNames, role, selector = '') => {
  chat.roleCommandAccess = chat.roleCommandAccess && typeof chat.roleCommandAccess === 'object' && !Array.isArray(chat.roleCommandAccess)
    ? chat.roleCommandAccess
    : {}
  if (selector) {
    chat.roleCommandAccess[`@${normalizeRoleCommandSelector(selector)}`] = role || false
    return
  }
  for (const name of pluginNames) chat.roleCommandAccess[name] = role || false
}

export const getRoleCommandAccessList = (chat, role) => {
  if (!isGroupRolesEnabled(chat)) return []
  const access = { ...DEFAULT_ROLE_COMMANDS, ...(chat?.roleCommandAccess || {}) }
  const commands = Object.entries(access)
    .filter(([, requiredRole]) => normalizeGroupRole(requiredRole) && getGroupRoleRank(requiredRole) <= getGroupRoleRank(role))
    .flatMap(([pluginName]) => {
      if (pluginName.startsWith('@')) return [`%${pluginName.slice(1)}`]
      const plugin = global.plugins?.[pluginName]
      const help = Array.isArray(plugin?.help) ? plugin.help : typeof plugin?.help === 'string' ? [plugin.help] : []
      return help.length ? help.map((command) => `%${command}`) : [`%${pluginName.replace(/\.js$/, '')}`]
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
