import fs from 'fs/promises'
import path from 'path'

const getOwnersFile = () => process.env.BOT_ADDITIONAL_OWNERS_FILE ||
  path.join(process.cwd(), 'data', 'additional-owners.json')

let additionalOwners
let saveQueue = Promise.resolve()

const normalizeNumber = (value) => String(value || '').replace(/\D/g, '')

// Formato interno: array de objetos { number, expiresAt? } donde expiresAt es timestamp ms o undefined (permanente)
const toOwnerRecord = (value, expiresAtMs = null) => ({
  number: normalizeNumber(value),
  ...(expiresAtMs ? { expiresAt: expiresAtMs } : {}),
})

const isExpired = (record) => record.expiresAt != null && Date.now() >= record.expiresAt

const parseHhMm = (value) => {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})$/)
  if (!match) return null
  const hours = parseInt(match[1], 10)
  const minutes = parseInt(match[2], 10)
  if (minutes > 59) return null
  return hours * 60 * 60 * 1000 + minutes * 60 * 1000
}

const readAdditionalOwners = async () => {
  if (additionalOwners) return additionalOwners
  const ownersFile = getOwnersFile()
  try {
    const content = await fs.readFile(ownersFile, 'utf8')
    const parsed = JSON.parse(content)
    if (!Array.isArray(parsed)) {
      throw new Error('El archivo de owners adicionales debe contener una lista.')
    }
    const records = []
    for (const item of parsed) {
      if (typeof item === 'string') {
        const number = normalizeNumber(item)
        if (/^\d{8,15}$/.test(number)) records.push(toOwnerRecord(number))
      } else if (item && typeof item === 'object' && item.number) {
        const number = normalizeNumber(item.number)
        if (/^\d{8,15}$/.test(number)) records.push(toOwnerRecord(number, item.expiresAt || null))
      }
    }
    additionalOwners = [...new Map(records.map(r => [r.number, r])).values()]
  } catch (error) {
    if (error.code === 'ENOENT') {
      additionalOwners = []
    } else {
      console.error('[OWNERS] No se pudieron cargar los owners adicionales:', error?.message || error)
      throw error
    }
  }
  return [...additionalOwners]
}

const saveAdditionalOwners = async (owners) => {
  const ownersFile = getOwnersFile()
  const valid = owners.filter((o) => o && o.number && /^\d{8,15}$/.test(o.number) && !isExpired(o))
  const nextOwners = [...new Map(valid.map(r => [r.number, r])).values()]
  saveQueue = saveQueue.then(async () => {
    await fs.mkdir(path.dirname(ownersFile), { recursive: true })
    await fs.writeFile(ownersFile, `${JSON.stringify(nextOwners, null, 2)}\n`, 'utf8')
  })
  await saveQueue
  additionalOwners = nextOwners
  return [...additionalOwners]
}

export const getPrimaryOwnerNumber = () => normalizeNumber(global.ownerPrincipal)

export const getAdditionalOwners = async () => {
  const all = await readAdditionalOwners()
  return all.filter((o) => !isExpired(o))
}

export const getAllOwnerNumbers = async () => {
  const configuredOwners = Array.isArray(global.configuredOwnerNumbers)
    ? global.configuredOwnerNumbers
    : Array.isArray(global.owner) ? global.owner : []
  const additional = (await getAdditionalOwners()).map((o) => o.number)
  return [...new Set([
    getPrimaryOwnerNumber(),
    ...configuredOwners.map(normalizeNumber),
    ...additional,
  ].filter((number) => /^\d{8,15}$/.test(number)))]
}

export const addAdditionalOwner = async (value, expiresAtMs = null) => {
  const number = normalizeNumber(value)
  if (!/^\d{8,15}$/.test(number)) throw new Error('El número debe tener entre 8 y 15 dígitos.')
  if (number === getPrimaryOwnerNumber()) throw new Error('El owner principal ya tiene todos los permisos.')
  const owners = await readAdditionalOwners()
  const existing = owners.find((o) => o.number === number)
  if (existing) {
    existing.expiresAt = expiresAtMs || null
    return { added: true, owners: await saveAdditionalOwners(owners) }
  }
  return { added: true, owners: await saveAdditionalOwners([...owners, toOwnerRecord(number, expiresAtMs)]) }
}

export const clearAdditionalOwners = async () => {
  const count = (await getAdditionalOwners()).filter(o => o.number !== getPrimaryOwnerNumber()).length
  await saveAdditionalOwners([])
  return count
}

export const removeAdditionalOwner = async (value) => {
  const number = normalizeNumber(value)
  if (!/^\d{8,15}$/.test(number)) throw new Error('El número debe tener entre 8 y 15 dígitos.')
  if (number === getPrimaryOwnerNumber()) throw new Error('No se puede quitar al owner principal.')
  const owners = await readAdditionalOwners()
  if (!owners.find((o) => o.number === number)) return { removed: false, owners }
  return { removed: true, owners: await saveAdditionalOwners(owners.filter((o) => o.number !== number)) }
}

export { parseHhMm, normalizeNumber }
