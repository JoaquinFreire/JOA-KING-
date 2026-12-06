const linkPattern = /(?:\b(?:https?|ftp):\/\/[^\s<>"']+|\bwww\.[^\s<>"']+|\b(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}(?::\d+)?(?:\/[^\s<>"']*)?|\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?(?:\/[^\s<>"']*)?)/giu
const trailingPunctuation = /[.,!?;:)\]}>'"]+$/u

function parseLink(value) {
  let candidate = String(value || '').trim().replace(trailingPunctuation, '')
  if (!candidate) return null
  if (/^www\./i.test(candidate) || !/^[a-z][a-z\d+.-]*:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`
  }
  try {
    const url = new URL(candidate)
    if (!['http:', 'https:', 'ftp:'].includes(url.protocol)) return null
    return url
  } catch {
    return null
  }
}

function linkIdentity(url) {
  const host = url.hostname.toLowerCase().replace(/^www\./, '')
  const port = url.port ? `:${url.port}` : ''
  const pathname = url.pathname.replace(/\/+$/, '') || '/'
  return `${url.protocol}//${host}${port}${pathname}${url.search}`
}

export function extractLinks(text) {
  const found = String(text || '').match(linkPattern) || []
  const links = new Map()
  for (const candidate of found) {
    const url = parseLink(candidate)
    if (url) links.set(url.href, url)
  }
  return [...links.values()]
}

export function isBotOwnedLink(candidate, {
  officialLinks = [],
  groupInviteCode = '',
  botNumber = '',
} = {}) {
  const url = candidate instanceof URL ? candidate : parseLink(candidate)
  if (!url) return false

  const identity = linkIdentity(url)
  const officialIdentities = new Set(
    officialLinks.map(parseLink).filter(Boolean).map(linkIdentity),
  )
  if (officialIdentities.has(identity)) return true

  const number = String(botNumber).split('@')[0].split(':')[0].replace(/\D/g, '')
  const pathNumber = url.pathname.replace(/\D/g, '')
  const webProtocol = ['http:', 'https:'].includes(url.protocol)
  if (number && webProtocol && !url.port && url.hostname.toLowerCase() === 'wa.me' && pathNumber === number) return true
  if (
    number &&
    webProtocol &&
    !url.port &&
    url.hostname.toLowerCase() === 'api.whatsapp.com' &&
    url.pathname.replace(/\/+$/, '') === '/send' &&
    url.searchParams.get('phone')?.replace(/\D/g, '') === number
  ) return true

  return Boolean(
    groupInviteCode &&
    webProtocol &&
    !url.port &&
    url.hostname.toLowerCase() === 'chat.whatsapp.com' &&
    url.pathname.replace(/^\/|\/$/g, '') === groupInviteCode,
  )
}
