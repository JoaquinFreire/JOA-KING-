const getConfiguredChannel = (settings = global.db?.data?.settings) => {
  const channel = settings?.newsletterMessageChannel
  if (!channel || typeof channel.jid !== 'string' || !channel.jid.endsWith('@newsletter')) return null
  const name = String(channel.name || '').trim()
  if (!name) return null
  return { jid: channel.jid, name }
}

const mergeForwardContext = (existing, channel) => ({
  ...existing,
  isForwarded: true,
  forwardingScore: Math.max(1, Number(existing.forwardingScore) || 0),
  forwardedNewsletterMessageInfo: {
    ...existing.forwardedNewsletterMessageInfo,
    newsletterJid: channel.jid,
    newsletterName: channel.name,
    serverMessageId: 1,
  },
})

export const withNewsletterForwardOptions = (options = {}, settings) => {
  const channel = getConfiguredChannel(settings)
  if (!channel) return options
  return {
    ...options,
    contextInfo: mergeForwardContext(options.contextInfo || {}, channel),
  }
}

export const withNewsletterForwardContext = (message = {}, settings) => {
  const channel = getConfiguredChannel(settings)
  if (!channel) return message
  return {
    ...message,
    contextInfo: mergeForwardContext(message.contextInfo || {}, channel),
  }
}
