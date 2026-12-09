import { getDevice } from '@whiskeysockets/baileys'

const isUserJid = (value) => typeof value === 'string' && /^.+@(?:s\.whatsapp\.net|lid|hosted|hosted\.lid)$/.test(value)

export function recordObservedDevicePlatform(user, messageId, observedAt = Date.now()) {
  if (!user || typeof messageId !== 'string') return 'unknown'
  const platform = getDevice(messageId)
  if (['ios', 'android', 'web', 'desktop'].includes(platform)) {
    user.observedDevicePlatform = platform
    user.devicePlatformObservedAt = observedAt
  }
  return platform
}

export const getParticipantIds = (participant) => [
  participant?.phoneNumber,
  participant?.jid,
  participant?.id,
  participant?.lid,
].filter((value) => typeof value === 'string' && value)

export function registeredParticipantGender(participant, users = global.db?.data?.users || {}) {
  for (const id of getParticipantIds(participant)) {
    const normalized = id.trim().replace(/:\d+(?=@)/, '').toLowerCase()
    const keys = [id, normalized]
    if (/^\d+$/.test(normalized)) keys.push(`${normalized}@s.whatsapp.net`)
    if (normalized.endsWith('@lid')) {
      keys.push(global.lidResolver?.getUserInfo?.(normalized.split('@')[0])?.jid)
    }
    for (const key of keys.filter(Boolean)) {
      const gender = String(users[key]?.genre || '').trim().toLowerCase()
      if (gender === 'hombre' || gender === 'mujer') return gender
    }
  }
  return ''
}

export function observedParticipantDevicePlatform(participant, users = global.db?.data?.users || {}) {
  for (const id of getParticipantIds(participant)) {
    const normalized = id.trim().replace(/:\d+(?=@)/, '').toLowerCase()
    const keys = [id, normalized]
    if (/^\d+$/.test(normalized)) keys.push(`${normalized}@s.whatsapp.net`)
    if (normalized.endsWith('@lid')) {
      keys.push(global.lidResolver?.getUserInfo?.(normalized.split('@')[0])?.jid)
    }
    for (const key of keys.filter(Boolean)) {
      const platform = String(users[key]?.observedDevicePlatform || '').trim().toLowerCase()
      if (['ios', 'android', 'web', 'desktop'].includes(platform)) return platform
    }
  }
  return ''
}

export function participantMentionJid(participant, addressingMode) {
  const identifiers = addressingMode === 'lid'
    ? [participant?.lid, participant?.id, participant?.jid, participant?.phoneNumber]
    : addressingMode === 'pn'
      ? [participant?.phoneNumber, participant?.id, participant?.jid, participant?.lid]
      : [participant?.id, participant?.jid, participant?.lid, participant?.phoneNumber]

  return identifiers.find(isUserJid) || null
}

export function mentionText(jid) {
  const user = jid?.split('@')[0]?.split(':')[0]
  return user ? `@${user}` : ''
}
