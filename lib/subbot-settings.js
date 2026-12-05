const principalJid = () => {
  const number = String(global.ownerPrincipal || global.owner?.[0] || '').replace(/\D/g, '')
  return number ? `${number}@s.whatsapp.net` : ''
}

export const getSubBotLimit = () => {
  const savedLimit = principalJid()
    ? global.db?.data?.settings?.[principalJid()]?.maxSubBots
    : undefined
  const configuredLimit = global.subBotSettings?.maxSubBots
  const limit = savedLimit ?? configuredLimit ?? 5
  return Number.isSafeInteger(Number(limit)) && Number(limit) >= 0 ? Number(limit) : 5
}

export const saveSubBotLimit = async (limit) => {
  const jid = principalJid()
  if (!jid) throw new Error('No está configurado global.ownerPrincipal para guardar el límite de subbots.')
  if (!global.db?.data) throw new Error('La base de datos no está disponible para guardar el límite de subbots.')

  global.db.data.settings ||= {}
  global.db.data.settings[jid] ||= {}
  const previousLimit = global.db.data.settings[jid].maxSubBots
  global.db.data.settings[jid].maxSubBots = limit
  try {
    await global.db.write()
  } catch (error) {
    if (previousLimit === undefined) delete global.db.data.settings[jid].maxSubBots
    else global.db.data.settings[jid].maxSubBots = previousLimit
    throw error
  }
  global.subBotSettings ||= {}
  global.subBotSettings.maxSubBots = limit
}
