import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import readline from 'node:readline/promises'
import { stdin as input, stdout as output } from 'node:process'
import { makeCharacterIdentity, normalizeMudaeIdentity, normalizeMudaeLabel } from '../plugins/mudae.js'

const sourceFile = path.resolve(process.argv[2] || 'mudae/1importaciones.json')
const dataDirectory = process.env.MUDAE_DATA_DIR || path.join(process.cwd(), 'data', 'mudae')
const catalogFile = process.env.MUDAE_CATALOG_FILE || path.join(dataDirectory, 'catalog.json')
const readJson = async (file, fallback) => {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'))
  } catch (error) {
    if (error?.code === 'ENOENT' && fallback !== undefined) return fallback
    throw error
  }
}
const writeJsonAtomic = async (file, value) => {
  await fs.mkdir(path.dirname(file), { recursive: true })
  value.updatedAt = Date.now()
  const temporary = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`
  await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' })
  await fs.rename(temporary, file)
}
const unparenthesizedIdentity = (name) => normalizeMudaeIdentity(String(name || '').replace(/\s*\([^)]*\)/g, ''))
const identityExists = (catalog, name) => {
  const identity = unparenthesizedIdentity(name)
  return catalog.characters.some((character) => unparenthesizedIdentity(character.name) === identity) ||
    catalog.pendingImageCharacters.some((character) => unparenthesizedIdentity(character.name) === identity)
}
const makePendingId = (album, name) => `pending-${crypto.createHash('sha256').update(makeCharacterIdentity(album, name)).digest('hex').slice(0, 32)}`

if (!input.isTTY || !output.isTTY) throw new Error('Este importador necesita una consola interactiva para resolver nombres repetidos.')
const source = await readJson(sourceFile)
if (!Array.isArray(source)) throw new Error(`El archivo ${sourceFile} debe contener un array de personajes.`)

const catalog = await readJson(catalogFile, {
  version: 1,
  albums: [],
  characters: [],
  pendingImageCharacters: [],
  deletedCharacterIds: [],
  createdAt: Date.now(),
  updatedAt: Date.now(),
})
catalog.albums = Array.isArray(catalog.albums) ? catalog.albums : []
catalog.characters = Array.isArray(catalog.characters) ? catalog.characters : []
catalog.pendingImageCharacters = Array.isArray(catalog.pendingImageCharacters) ? catalog.pendingImageCharacters : []
catalog.deletedCharacterIds = Array.isArray(catalog.deletedCharacterIds) ? catalog.deletedCharacterIds : []

const prompt = readline.createInterface({ input, output })
let added = 0
let skipped = 0
let renamed = 0
try {
  console.log(`Importación de ${source.length} personajes desde ${sourceFile}.`)
  console.log('Los nombres entre paréntesis se conservan, pero se ignoran para detectar duplicados.')
  for (const [index, item] of source.entries()) {
    const sourceName = normalizeMudaeLabel(item?.nombre || item?.name)
    const album = normalizeMudaeLabel(item?.serie || item?.album)
    if (!sourceName || !album) {
      skipped += 1
      console.warn(`[${index + 1}/${source.length}] Omitido: falta el nombre o el álbum.`)
      continue
    }
    if (item?.imagen || item?.imageUrl) {
      skipped += 1
      console.warn(`[${index + 1}/${source.length}] ${sourceName}: tiene imagen; este importador solo carga personajes pendientes de imagen.`)
      continue
    }

    let name = sourceName
    while (identityExists(catalog, name)) {
      const existing = [...catalog.characters, ...catalog.pendingImageCharacters]
        .filter((character) => unparenthesizedIdentity(character.name) === unparenthesizedIdentity(name))
        .map((character) => `${character.name} · ${character.album}`)
      console.log(`\n[${index + 1}/${source.length}] “${sourceName}” (${album}) repite un nombre sin considerar paréntesis:`)
      for (const entry of existing) console.log(`  - ${entry}`)
      const replacement = normalizeMudaeLabel(await prompt.question('Escribe un nombre nuevo (Enter para no agregarlo): '))
      if (!replacement) {
        name = ''
        skipped += 1
        break
      }
      if (replacement !== sourceName) renamed += 1
      name = replacement
    }
    if (!name) continue

    const existingAlbum = catalog.albums.find((entry) => normalizeMudaeIdentity(entry) === normalizeMudaeIdentity(album))
    const normalizedAlbum = existingAlbum || album
    if (!existingAlbum) catalog.albums.push(normalizedAlbum)
    const id = makePendingId(normalizedAlbum, name)
    if (catalog.deletedCharacterIds.includes(id)) {
      skipped += 1
      console.warn(`[${index + 1}/${source.length}] ${name}: figura eliminada anteriormente; omitida.`)
      continue
    }
    catalog.pendingImageCharacters.push({
      id,
      name,
      album: normalizedAlbum,
      value: 1000,
    })
    added += 1
    if (added % 50 === 0) {
      await writeJsonAtomic(catalogFile, catalog)
      console.log(`Guardados ${added} personajes sin imagen...`)
    }
  }
  await writeJsonAtomic(catalogFile, catalog)
} finally {
  prompt.close()
}

console.log(`\nImportación lista. Pendientes agregados: ${added}; renombrados: ${renamed}; omitidos: ${skipped}; álbumes: ${catalog.albums.length}.`)
console.log(`Catálogo: ${catalogFile}`)
