import { readFileSync, writeFileSync, existsSync } from 'fs'
import baileys from '@whiskeysockets/baileys'

const { initAuthCreds, BufferJSON, proto } = baileys

const normalizeGroupParticipant = (participant, conn) => {
    const raw = typeof participant === 'string' ? participant : participant?.id || participant?.jid || participant?.phoneNumber || participant?.lid
    const id = raw ? (conn.decodeJid?.(raw) || raw) : ''
    if (!id) return null
    return typeof participant === 'object' ? { ...participant, id: participant.id || id, jid: participant.jid || id } : { id, jid: id }
}

const applyGroupParticipantUpdate = (metadata, update, conn) => {
    const current = Array.isArray(metadata?.participants) ? [...metadata.participants] : []
    const action = String(update?.action || '').toLowerCase()
    const incoming = (update?.participants || []).map((participant) => normalizeGroupParticipant(participant, conn)).filter(Boolean)
    const normalize = (jid) => String(jid || '').replace(/:\d+(?=@)/, '').toLowerCase()
    for (const changed of incoming) {
        const keys = [changed.id, changed.jid, changed.lid, changed.phoneNumber].map(normalize).filter(Boolean)
        const index = current.findIndex((existing) => [existing.id, existing.jid, existing.lid, existing.phoneNumber].map(normalize).some((key) => keys.includes(key)))
        if (action === 'remove' || action === 'leave') {
            if (index >= 0) current.splice(index, 1)
            continue
        }
        const previous = index >= 0 ? current[index] : {}
        const next = { ...previous, ...changed }
        if (action === 'promote') next.admin = changed.admin || 'admin'
        if (action === 'demote') next.admin = null
        if (index >= 0) current[index] = next
        else current.push(next)
    }
    return { ...(metadata || {}), id: update?.id || metadata?.id, participants: current }
}

function bind(conn) {
    if (!conn.chats) conn.chats = {}
    function updateNameToDb(contacts) {
        if (!contacts) return
        try {
            contacts = contacts.contacts || contacts
            for (const contact of contacts) {
                const id = conn.decodeJid(contact.id)
                if (!id || id === 'status@broadcast') continue
                let chats = conn.chats[id]
                if (!chats) chats = conn.chats[id] = { ...contact, id }
                conn.chats[id] = {
                    ...chats,
                    ...({
                        ...contact, id, ...(id.endsWith('@g.us') ?
                            { subject: contact.subject || contact.name || chats.subject || '' } :
                            { name: contact.notify || contact.name || chats.name || chats.notify || '' })
                    } || {})
                }
            }
        } catch (e) {
            console.error(e)
        }
    }
    conn.ev.on('contacts.upsert', updateNameToDb)
    conn.ev.on('groups.update', updateNameToDb)
    conn.ev.on('contacts.set', updateNameToDb)
    conn.ev.on('chats.set', async ({ chats }) => {
        try {
            for (let { id, name, readOnly } of chats) {
                id = conn.decodeJid(id)
                if (!id || id === 'status@broadcast') continue
                const isGroup = id.endsWith('@g.us')
                let chats = conn.chats[id]
                if (!chats) chats = conn.chats[id] = { id }
                chats.isChats = !readOnly
                if (name) chats[isGroup ? 'subject' : 'name'] = name
                if (isGroup && name) chats.subject = name
            }
        } catch (e) {
            console.error(e)
        }
    })
    conn.ev.on('group-participants.update', async function updateParticipantsToDb({ id, participants, action }) {
        if (!id) return
        id = conn.decodeJid(id)
        if (id === 'status@broadcast') return
        if (!(id in conn.chats)) conn.chats[id] = { id }
        let chats = conn.chats[id]
        chats.isChats = true
        const previous = chats.metadata || { id, subject: chats.subject || id, participants: [] }
        chats.metadata = applyGroupParticipantUpdate(previous, { id, participants, action }, conn)
        chats.subject = chats.metadata.subject || chats.subject || id
    })

    conn.ev.on('groups.update', async function groupUpdatePushToDb(groupsUpdates) {
        try {
            for (const update of groupsUpdates) {
                const id = conn.decodeJid(update.id)
                if (!id || id === 'status@broadcast') continue
                const isGroup = id.endsWith('@g.us')
                if (!isGroup) continue
                let chats = conn.chats[id]
                if (!chats) chats = conn.chats[id] = { id }
                chats.isChats = true
                if (Array.isArray(update.participants)) {
                    chats.metadata = { ...(chats.metadata || {}), ...update, id }
                }
                if (update.subject) chats.subject = update.subject
                if (chats.metadata && update.subject) chats.metadata = { ...chats.metadata, subject: update.subject }
            }
        } catch (e) {
            console.error(e)
        }
    })
    conn.ev.on('chats.upsert', function chatsUpsertPushToDb(chatsUpsert) {
        try {
            const updates = Array.isArray(chatsUpsert) ? chatsUpsert : [chatsUpsert]
            for (const update of updates) {
                const id = conn.decodeJid(update?.id)
                if (!id || id === 'status@broadcast') continue
                conn.chats[id] = { ...(conn.chats[id] || {}), ...update, id, isChats: true }
            }
        } catch (e) {
            console.error(e)
        }
    })
    conn.ev.on('presence.update', async function presenceUpdatePushToDb({ id, presences }) {
        try {
            const sender = Object.keys(presences)[0] || id
            const _sender = conn.decodeJid(sender)
            const presence = presences[sender]['lastKnownPresence'] || 'composing'
            let chats = conn.chats[_sender]
            if (!chats) chats = conn.chats[_sender] = { id: sender }
            chats.presences = presence
            if (id.endsWith('@g.us')) {
                let chats = conn.chats[id]
                if (!chats) chats = conn.chats[id] = { id }
            }
        } catch (e) {
            console.error(e)
        }
    })
}

const KEY_MAP = {
    'pre-key': 'preKeys',
    'session': 'sessions',
    'sender-key': 'senderKeys',
    'app-state-sync-key': 'appStateSyncKeys',
    'app-state-sync-version': 'appStateVersions',
    'sender-key-memory': 'senderKeyMemory'
}

function useSingleFileAuthState(filename, logger) {
    let creds, keys = {}, saveCount = 0
    const saveState = (forceSave) => {
        logger?.trace('saving auth state')
        saveCount++
        if (forceSave || saveCount > 5) {
            writeFileSync(
                filename,
                JSON.stringify({ creds, keys }, BufferJSON.replacer, 2)
            )
            saveCount = 0
        }
    }

    if (existsSync(filename)) {
        const result = JSON.parse(
            readFileSync(filename, { encoding: 'utf-8' }),
            BufferJSON.reviver
        )
        creds = result.creds
        keys = result.keys
    } else {
        creds = initAuthCreds()
        keys = {}
    }

    return {
        state: {
            creds,
            keys: {
                get: (type, ids) => {
                    const key = KEY_MAP[type]
                    return ids.reduce(
                        (dict, id) => {
                            let value = keys[key]?.[id]
                            if (value) {
                                if (type === 'app-state-sync-key') {
                                    value = proto.AppStateSyncKeyData.fromObject(value)
                                }

                                dict[id] = value
                            }

                            return dict
                        }, {}
                    )
                },
                set: (data) => {
                    for (const _key in data) {
                        const key = KEY_MAP[_key]
                        keys[key] = keys[key] || {}
                        Object.assign(keys[key], data[_key])
                    }

                    saveState()
                }
            }
        },
        saveState
    }
}
export default {
    bind,
    useSingleFileAuthState
}
