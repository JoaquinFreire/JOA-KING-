import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { makeCharacterIdentity, normalizeMudaeIdentity, normalizeMudaeLabel } from '../plugins/mudae.js'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const positionalArgs = args.filter((argument) => argument !== '--dry-run')
if (positionalArgs.length > 1 || args.some((argument) => argument.startsWith('--') && argument !== '--dry-run')) {
  throw new Error('Uso: npm run mudae:import-missing -- <archivo-personajes.json> [--dry-run]')
}
const sourceFile = path.resolve(positionalArgs[0] || 'mudae/1importaciones.json')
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
const albumIdentity = (album) => normalizeMudaeIdentity(album)
const getAlbumSuffix = (album) => {
  const words = String(album || '').match(/\p{L}[\p{L}\p{N}]*/gu) || []
  return words.length > 1
    ? words.map((word) => Array.from(word)[0]).join('').toLocaleUpperCase('es')
    : album
}
const makePendingId = (album, name) => `pending-${crypto.createHash('sha256').update(makeCharacterIdentity(album, name)).digest('hex').slice(0, 32)}`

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

const getNameMatches = (name) => [...catalog.characters, ...catalog.pendingImageCharacters]
  .filter((character) => unparenthesizedIdentity(character.name) === unparenthesizedIdentity(name))
const existsInAlbum = (name, album) => getNameMatches(name)
  .some((character) => albumIdentity(character.album) === albumIdentity(album))
let added = 0
let skipped = 0
let renamed = 0
console.log(`${dryRun ? 'Simulación' : 'Importación'} de ${source.length} personajes desde ${sourceFile}.`)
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

  if (existsInAlbum(sourceName, album)) {
    skipped += 1
    console.log(`[${index + 1}/${source.length}] Omitido: ${sourceName} ya existe en ${album}.`)
    continue
  }

  let name = sourceName
  if (getNameMatches(sourceName).length) {
    const baseName = `${sourceName} ${getAlbumSuffix(album)}`
    name = baseName
    let disambiguator = 2
    while (getNameMatches(name).length) {
      if (existsInAlbum(name, album)) break
      name = `${baseName} ${disambiguator++}`
    }
    if (existsInAlbum(name, album)) {
      skipped += 1
      console.log(`[${index + 1}/${source.length}] Omitido: ${sourceName} ya tiene una variante en ${album}.`)
      continue
    }
    renamed += 1
    console.log(`[${index + 1}/${source.length}] Nombre repetido: "${sourceName}" → "${name}" (${album}).`)
  }

  const existingAlbum = catalog.albums.find((entry) => albumIdentity(entry) === albumIdentity(album))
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
  if (!dryRun && added % 50 === 0) {
    await writeJsonAtomic(catalogFile, catalog)
    console.log(`Guardados ${added} personajes sin imagen...`)
  }
}
if (!dryRun) await writeJsonAtomic(catalogFile, catalog)

console.log(`\n${dryRun ? 'Simulación lista' : 'Importación lista'}. Pendientes ${dryRun ? 'que se agregarían' : 'agregados'}: ${added}; renombrados: ${renamed}; omitidos: ${skipped}; álbumes: ${catalog.albums.length}.`)
if (dryRun) console.log('No se modificó el catálogo.')
else console.log(`Catálogo: ${catalogFile}`)
