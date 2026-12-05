import ws from 'ws'
import fs from 'fs'
import path from 'path'
import { getSubBotLimit, saveSubBotLimit } from '../lib/subbot-settings.js'

const normalizeJid = (jid) => String(jid || '').trim().replace(/:\d+(?=@)/, '').toLowerCase()
const jidNumber = (jid) => String(jid || '').split('@')[0].replace(/\D/g, '')
const phoneNumbers = (...values) => new Set(values
  .filter((value) => typeof value === 'string')
  .filter((value) => !value.toLowerCase().endsWith('@lid'))
  .map((value) => jidNumber(value))
  .filter((value) => value.length >= 8 && value.length <= 15)
  .flatMap((number) => {
    const variants = [number]
    if (number.startsWith('549')) variants.push(`54${number.slice(3)}`)
    else if (number.startsWith('54')) variants.push(`549${number.slice(2)}`)
    return variants
  }))
const socketPhoneNumbers = (socket) => phoneNumbers(
  socket?.user?.jid,
  socket?.user?.id,
  socket?.user?.phoneNumber,
  socket?.authState?.creds?.me?.jid,
  socket?.authState?.creds?.me?.phoneNumber,
  socket?.authState?.creds?.me?.id,
)
const socketJids = (socket) => [
  socket?.user?.jid,
  socket?.user?.id,
  socket?.user?.lid,
  socket?.user?.phoneNumber,
  socket?.authState?.creds?.me?.jid,
  socket?.authState?.creds?.me?.id,
].map(normalizeJid).filter(Boolean)
const getMentions = async (m, conn, text) => {
  const contextMentions = m.msg?.contextInfo?.mentionedJid ||
    m.message?.extendedTextMessage?.contextInfo?.mentionedJid ||
    m.msg?.extendedTextMessage?.contextInfo?.mentionedJid ||
    []
  const parsedMentions = typeof conn.parseMention === 'function' ? conn.parseMention(text) : []
  const mentions = await m.mentionedJid
  return [...new Set([
    ...(Array.isArray(mentions) ? mentions : mentions ? [mentions] : []),
    ...(Array.isArray(contextMentions) ? contextMentions : []),
    ...(Array.isArray(parsedMentions) ? parsedMentions : []),
  ].map(normalizeJid).filter(Boolean))]
}
const mentionedPhoneNumbers = (mentions, groupMetadata) => {
  const numbers = new Set(phoneNumbers(...mentions))
  const participants = groupMetadata?.participants || []
  for (const participant of participants) {
    const identifiers = [
      participant?.id,
      participant?.jid,
      participant?.lid,
      participant?.phoneNumber,
    ].map(normalizeJid).filter(Boolean)
    if (!identifiers.some((identifier) => mentions.includes(identifier))) continue
    for (const candidate of [participant?.id, participant?.jid, participant?.phoneNumber]) {
      for (const number of phoneNumbers(candidate)) numbers.add(number)
    }
  }
  return numbers
}
const socketDisplayJid = (socket) => [
  socket?.user?.jid,
  socket?.user?.id,
  socket?.user?.phoneNumber,
  socket?.authState?.creds?.me?.jid,
].find((jid) => typeof jid === 'string' && jid.toLowerCase().endsWith('@s.whatsapp.net')) ||
  socket?.user?.jid ||
  socket?.user?.id ||
  socket?.authState?.creds?.me?.jid ||
  socket?.authState?.creds?.me?.id
const socketIdentifier = (socket) => {
  const phoneNumber = [...socketPhoneNumbers(socket)][0]
  if (phoneNumber) return phoneNumber
  return String(socket?.sessionPath || '').split(/[\\/]/).pop() || 'sin-identificador'
}
const isConnected = (socket) => {
  const readyState = socket?.ws?.socket?.readyState ?? socket?.ws?.readyState
  const jid = socket?.user?.jid || socket?.user?.id ||
    socket?.authState?.creds?.me?.jid || socket?.authState?.creds?.me?.id
  return Boolean(jid) && readyState !== ws.CLOSED && readyState !== ws.CLOSING
}
const connectedSubBots = () => [...new Set(global.conns || [])]
  .filter((socket) => socket !== global.conn && isConnected(socket))
const senderJids = (m, groupMetadata) => {
  const sender = normalizeJid(m.sender)
  const identifiers = [sender, m.key?.participant, m.key?.senderPn, m.key?.remoteJidAlt]
  const participant = groupMetadata?.participants?.find((item) =>
    [item?.id, item?.jid, item?.lid, item?.phoneNumber]
      .map(normalizeJid)
      .includes(sender)
  )
  identifiers.push(participant?.id, participant?.jid, participant?.lid, participant?.phoneNumber)
  return identifiers.map(normalizeJid).filter(Boolean)
}
const isPrincipalOwner = (jids) => {
  const principalNumbers = phoneNumbers(global.ownerPrincipal || global.owner?.[0] || '')
  const principalLids = new Set((global.ownerLids || []).map(normalizeJid))
  return jids.some((jid) =>
    principalLids.has(jid) ||
    [...phoneNumbers(jid)].some((number) => principalNumbers.has(number))
  )
}
const savedSubBotCount = () => {
  const root = path.resolve(process.cwd(), global.jadi || 'Sessions/SubBot')
  if (!fs.existsSync(root)) return 0
  return fs.readdirSync(root, { withFileTypes: true }).filter((entry) =>
    entry.isDirectory() && fs.existsSync(path.join(root, entry.name, 'creds.json'))
  ).length
}
const subBotMatchesIdentifier = (socket, identifier, requestedNumbers, requestedJids) => {
  const sessionId = String(socket?.sessionPath || '').split(/[\\/]/).pop() || ''
  if (socketJids(socket).some((jid) => requestedJids.has(jid))) return true
  const values = new Set([
    ...socketPhoneNumbers(socket),
    ...phoneNumbers(socket?.subBotOwnerJid),
    ...phoneNumbers(sessionId),
  ])
  if ([...values].some((number) => requestedNumbers.has(number))) return true
  const normalizedIdentifier = normalizeJid(identifier).replace(/@s\.whatsapp\.net$/, '')
  return Boolean(normalizedIdentifier && [sessionId.toLowerCase(), normalizeJid(socket?.subBotOwnerJid)].includes(normalizedIdentifier))
}
const listSubBotGroups = async (m, conn, socket) => {
  let groups = {}
  if (typeof socket.groupFetchAllParticipating === 'function') {
    try {
      groups = await socket.groupFetchAllParticipating() || {}
    } catch (error) {
      console.error('[SUBBOT-GROUPS] No se pudieron consultar los grupos:', error?.stack || error)
      return conn.reply(m.chat, 'No pude consultar los grupos de ese subbot; la conexión pudo haberse cerrado. Inténtalo otra vez.', m)
    }
  }

  const entries = groups instanceof Map ? [...groups.entries()] : Object.entries(groups || {})
  const known = new Map(entries.filter(([jid]) => jid.endsWith('@g.us')))
  const chats = socket.chats instanceof Map ? [...socket.chats.entries()] : Object.entries(socket.chats || {})
  for (const [jid, chat] of chats) {
    if (jid.endsWith('@g.us') && !known.has(jid) && chat?.metadata) known.set(jid, chat.metadata)
  }
  if (!known.size) return conn.reply(m.chat, 'No pude encontrar grupos para ese subbot.', m)

  const list = await Promise.all([...known.entries()].map(async ([jid, metadata]) => {
    if (!metadata?.subject && typeof socket.groupMetadata === 'function') {
      try {
        metadata = await socket.groupMetadata(jid) || metadata
      } catch (error) {
        console.error(`[SUBBOT-GROUPS] No se pudieron obtener los datos de ${jid}:`, error?.message || error)
      }
    }
    return { jid, name: String(metadata?.subject || metadata?.name || 'Grupo sin nombre').trim() }
  }))
  list.sort((a, b) => a.name.localeCompare(b.name, 'es'))
  const lines = list.map(({ name, jid }, index) => `${index + 1}. *${name}*\n   ${jid}`)
  for (let i = 0; i < lines.length; i += 35) {
    await conn.reply(m.chat, `*Grupos del subbot (${list.length}) · ${Math.floor(i / 35) + 1}/${Math.ceil(lines.length / 35)}*\n\n${lines.slice(i, i + 35).join('\n')}`, m)
  }
}

const handler = async (m, { conn, command, text, isOwner, isROwner, usedPrefix, groupMetadata }) => {
  const commandName = String(command || '').toLowerCase()
  const senders = senderJids(m, groupMetadata)
  const configuredOwners = Array.isArray(global.owner) ? global.owner : [global.owner].filter(Boolean)
  const ownerNumbers = configuredOwners.map((owner) => String(owner).replace(/\D/g, '')).filter(Boolean)
  const ownerLids = new Set((global.ownerLids || []).map(normalizeJid))
  const isRootOwner = Boolean(
    isOwner ||
    isROwner ||
    senders.some((jid) => ownerNumbers.includes(jidNumber(jid)) || ownerLids.has(jid))
  )

  if (['editsubbot', 'editsubbots', 'setsubbots', 'maxsubbots'].includes(commandName)) {
    if (!isPrincipalOwner(senders)) return conn.reply(m.chat, 'Solo el owner principal puede cambiar el límite de subbots.', m)
    const rawLimit = String(text || '').trim()
    const limit = Number(rawLimit)
    if (!/^\d+$/.test(rawLimit) || !Number.isSafeInteger(limit)) {
      return conn.reply(m.chat, `Uso: ${usedPrefix}editsubbot <número entero mayor o igual a 0>`, m)
    }
    try {
      await saveSubBotLimit(limit)
    } catch (error) {
      console.error('[SUBBOT] No se pudo guardar el límite:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo guardar el límite de subbots.\n> ${error?.message || error}`, m)
    }
    const currentCount = savedSubBotCount()
    return conn.reply(m.chat, `Límite de subbots actualizado a *${limit}*. Hay *${currentCount}* sesiones guardadas; cambiar el límite no desconecta las existentes.`, m)
  }

  if (commandName === 'subbots') {
    if (!isRootOwner) return conn.reply(m.chat, 'Solo los owners pueden consultar los subbots.', m)
    const subBots = connectedSubBots()
    const lines = subBots.map((socket, index) => {
      const identifier = socketIdentifier(socket)
      return `${index + 1}. ${/^\d{8,15}$/.test(identifier) ? `@${identifier}` : identifier}`
    })
    const mentions = subBots.map((socket) => socketDisplayJid(socket)).filter((jid) =>
      typeof jid === 'string' && jid.endsWith('@s.whatsapp.net')
    )
    const status = `🤖 *SUBBOTS*\n\nConectados: *${subBots.length}*\nSesiones guardadas: *${savedSubBotCount()}*\nLímite para nuevas sesiones: *${getSubBotLimit()}*`
    return conn.sendMessage(m.chat, {
      text: `${status}${lines.length ? `\n\n${lines.join('\n')}` : '\n\nNo hay subbots conectados.'}`,
      mentions: [...new Set(mentions)],
    }, { quoted: m })
  }

  if (commandName === 'subbot') {
    if (!isRootOwner) return conn.reply(m.chat, 'Solo los owners pueden consultar los grupos de un subbot.', m)
    const identifier = String(text || '').replace(/\bgrupos?\b/ig, '').trim()
    if (!identifier) return conn.reply(m.chat, `Uso: ${usedPrefix}subbot <número o identificador> grupos`, m)
    const mentions = await getMentions(m, conn, text)
    const requestedNumbers = mentionedPhoneNumbers(mentions, groupMetadata)
    const requestedJids = new Set(mentions)
    for (const number of phoneNumbers(identifier)) requestedNumbers.add(number)
    const subBots = connectedSubBots()
    const target = subBots.find((socket) =>
      subBotMatchesIdentifier(socket, identifier, requestedNumbers, requestedJids)
    ) || (/^\d+$/.test(identifier) ? subBots[Number(identifier) - 1] : null)
    if (!target) return conn.reply(m.chat, 'No encontré ese subbot conectado. Usa %subbots para ver sus identificadores.', m)
    return listSubBotGroups(m, conn, target)
  }

  if (command === 'disconnectbot') {
    const requestSenderJids = senders
    const invokingSocket = conn === global.conn ? null : conn
    const invokingOwner = normalizeJid(invokingSocket?.subBotOwnerJid || '')
    const canDisconnectOwnSubBot = Boolean(
      invokingSocket &&
      invokingOwner &&
      requestSenderJids.some((jid) => jid === invokingOwner || jidNumber(jid) === jidNumber(invokingOwner))
    )
    if (!isRootOwner && !canDisconnectOwnSubBot) {
      return conn.reply(m.chat, 'Solo el owner del bot o el dueño de este subbot puede desconectarlo.', m)
    }

    const mentions = await getMentions(m, conn, text)
    const textualNumber = String(text || '').match(/^\s*@?\+?([\d\s().-]{8,25})\s*$/)?.[1]?.replace(/\D/g, '')
    const requestedNumbers = mentionedPhoneNumbers(mentions, groupMetadata)
    const requestedJids = new Set(mentions)
    if (textualNumber) {
      for (const number of phoneNumbers(textualNumber)) requestedNumbers.add(number)
    }
    const hasRequestedTarget = mentions.length > 0 || Boolean(textualNumber)
    const target = hasRequestedTarget
      ? (global.conns || []).find((socket) =>
        requestedNumbers.size > 0 && socket !== global.conn && isConnected(socket) &&
        ([...socketPhoneNumbers(socket)].some((number) => requestedNumbers.has(number)) ||
          socketJids(socket).some((jid) => requestedJids.has(jid)))
      )
      : canDisconnectOwnSubBot
        ? invokingSocket
        : null
    if (!target) {
      return conn.reply(
        m.chat,
        `No encontré ese subbot conectado. Usá ${usedPrefix}disconnectbot @subbot; si sos dueño de un subbot, podés usar el comando sin mención para desconectarlo.`,
        m
      )
    }

    const targetNumber = [...socketPhoneNumbers(target)][0] || socketIdentifier(target)
    target.intentionalDisconnect = true
    let logoutFailed = false
    try {
      if (typeof target.logout === 'function') {
        await target.logout()
      }
    } catch (error) {
      logoutFailed = true
      console.error(`[SUBBOT] No se pudo cerrar la sesión remota de @${targetNumber}; se cerrará localmente:`, error?.stack || error)
    }

    try {
      if (typeof target.end === 'function') {
        await target.end()
      } else {
        target.ev?.removeAllListeners()
        target.ws?.close()
      }
      target.ev?.removeAllListeners()
      const index = global.conns.indexOf(target)
      if (index >= 0) global.conns.splice(index, 1)
      if (target.sessionPath) fs.rmSync(target.sessionPath, { recursive: true, force: true })
    } catch (error) {
      target.intentionalDisconnect = false
      console.error(`[SUBBOT] No se pudo desconectar @${targetNumber}:`, error?.stack || error)
      return conn.reply(m.chat, `No se pudo desconectar el subbot @${targetNumber}.\n> ${error.message}`, m)
    }
    return conn.reply(m.chat, logoutFailed
      ? `⚠️ Subbot @${targetNumber} desconectado localmente y sus credenciales se eliminaron, pero WhatsApp no confirmó el cierre remoto. Revisa Dispositivos vinculados en el teléfono.`
      : `✅ Subbot @${targetNumber} desconectado correctamente.`, m)
  }

  const primary = global.conn
  const subBots = [...new Set(global.conns || [])].filter((socket) =>
    socket !== primary && isConnected(socket)
  )
  const bots = [primary, ...subBots].filter(isConnected)
  const mentions = []
  const lines = bots.map((socket, index) => {
    const jid = normalizeJid(socketDisplayJid(socket))
    const number = jidNumber(jid)
    mentions.push(jid)
    if (socket === primary) return `${index + 1}. Principal: @${number}`

    const ownerJid = normalizeJid(socket.subBotOwnerJid || '')
    const ownerNumber = jidNumber(ownerJid)
    const ownerLine = ownerNumber ? ` · dueño: @${ownerNumber}` : ''
    if (ownerJid) mentions.push(ownerJid)
    return `${index + 1}. Subbot: @${number}${ownerLine}`
  })

  const listing = `🤖 *BOTS CONECTADOS*\n\nTotal: *${bots.length}* (${bots.length - subBots.length} principal y ${subBots.length} subbots)\n${lines.length ? `\n${lines.join('\n')}` : '\nNo hay conexiones activas.'}`
  return conn.sendMessage(m.chat, {
    text: listing,
    mentions: [...new Set(mentions)],
  }, { quoted: m })
}

handler.tags = ['serbot']
handler.help = ['bots', 'subbots', 'subbot <identificador> grupos', 'editsubbot <número>', 'disconnectbot [@subbot]']
handler.command = ['bots', 'botlist', 'listbots', 'listbot', 'sockets', 'socket', 'disconnectbot', 'subbots', 'subbot', 'editsubbot', 'editsubbots', 'setsubbots', 'maxsubbots']

export default handler
