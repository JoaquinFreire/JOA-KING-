import crypto from 'crypto'
import fs from 'fs/promises'
import path from 'path'
import readline from 'readline/promises'
import { stdin as input, stdout as output } from 'process'
import sharp from 'sharp'
import {
  MUDAE_CONFIG,
  makeCharacterIdentity,
  normalizeMudaeIdentity,
  normalizeMudaeLabel,
  uploadRemoteMudaeImage,
} from '../plugins/mudae.js'

const dataDirectory = process.env.MUDAE_DATA_DIR || path.join(process.cwd(), 'data', 'mudae')
const catalogFile = process.env.MUDAE_CATALOG_FILE || path.join(dataDirectory, 'catalog.json')
const previewDirectory = path.join(dataDirectory, 'import-preview')
const sourceFile = process.argv[2]
const requestedAlbum = process.argv[3]

const defaultCatalog = () => ({
  version: 1,
  albums: [],
  characters: [],
  deletedCharacterIds: [],
  createdAt: Date.now(),
  updatedAt: Date.now(),
})

const readJson = async (file, fallback = null) => {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'))
  } catch (error) {
    if (fallback !== null && error?.code === 'ENOENT') return fallback
    throw error
  }
}

const writeJsonAtomic = async (file, data) => {
  await fs.mkdir(path.dirname(file), { recursive: true })
  data.updatedAt = Date.now()
  const temporaryFile = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`
  await fs.writeFile(temporaryFile, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' })
  await fs.rename(temporaryFile, file)
}

const makeCharacterId = (album, name) => {
  const identity = makeCharacterIdentity(album, name)
  return `catalog-${crypto.createHash('sha256').update(identity).digest('hex').slice(0, 32)}`
}

const ensureAlbum = (catalog, album) => {
  const normalized = normalizeMudaeLabel(album)
  const existing = catalog.albums.find((item) => normalizeMudaeIdentity(item) === normalizeMudaeIdentity(normalized))
  if (existing) return existing
  catalog.albums.push(normalized)
  return normalized
}

const prepareWebp = async (imageUrl) => {
  const response = await fetch(imageUrl, { signal: AbortSignal.timeout(30000) })
  if (!response.ok) throw new Error(`No se pudo descargar la imagen original (HTTP ${response.status}).`)
  const sourceBuffer = Buffer.from(await response.arrayBuffer())
  if (!sourceBuffer.length) throw new Error('La imagen descargada está vacía.')

  const metadata = await sharp(sourceBuffer, { animated: false }).metadata()
  if (!metadata.width || !metadata.height) throw new Error('No se pudieron leer las dimensiones de la imagen.')
  const left = Math.max(1, Math.round(metadata.width * 0.005))
  const top = Math.max(1, Math.round(metadata.height * 0.005))
  const width = metadata.width - left * 2
  const height = metadata.height - top * 2
  if (width < 1 || height < 1) throw new Error('La imagen es demasiado pequeña para quitar el borde.')

  return sharp(sourceBuffer, { animated: false })
    .rotate()
    .extract({ left, top, width, height })
    .resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 84, effort: 5 })
    .toBuffer()
}

const askYesNo = async (prompt, question) => {
  while (true) {
    const answer = (await prompt.question(`${question} [s/n] `)).trim().toLocaleLowerCase('es')
    if (['s', 'si', 'sí', 'y'].includes(answer)) return true
    if (answer === 'n') return false
    console.log('Responde s o n.')
  }
}

const normalizeAddedBy = (value) => {
  const trimmed = String(value || '').trim()
  const number = trimmed.replace(/^\+/, '')
  const jid = /^\d+$/.test(number) ? `${number}@s.whatsapp.net` : trimmed
  if (!/^\d+@s\.whatsapp\.net$/i.test(jid)) {
    throw new Error('El agregado por debe ser un número de WhatsApp o un JID como 5493513117202@s.whatsapp.net.')
  }
  return jid.toLowerCase()
}

const previewFilename = (index, name) => {
  const slug = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '')
  return `${String(index + 1).padStart(2, '0')}-${slug || 'personaje'}.webp`
}

if (!sourceFile) {
  throw new Error('Uso: npm run mudae:import -- <archivo-personajes.json> [álbum]')
}
if (!input.isTTY || !output.isTTY) {
  throw new Error('Este importador necesita una consola interactiva para responder sí/no por personaje.')
}

const source = await readJson(path.resolve(sourceFile))
if (!Array.isArray(source)) {
  throw new Error(`El archivo ${sourceFile} debe ser un array de personajes.`)
}

const fallbackAlbum = path.basename(sourceFile, path.extname(sourceFile)).replace(/[-_]+/g, ' ').replace(/^dragon\s*ball$/i, 'Dragon Ball')
const album = normalizeMudaeLabel(requestedAlbum || fallbackAlbum)
if (!album) throw new Error('Indica el nombre del álbum como segundo argumento.')

const catalog = {
  ...defaultCatalog(),
  ...await readJson(catalogFile, defaultCatalog()),
}
catalog.albums = Array.isArray(catalog.albums) ? catalog.albums.map(normalizeMudaeLabel).filter(Boolean) : []
catalog.characters = Array.isArray(catalog.characters) ? catalog.characters : []
catalog.deletedCharacterIds = Array.isArray(catalog.deletedCharacterIds) ? catalog.deletedCharacterIds : []

const validSource = []
let skipped = 0
for (const [index, item] of source.entries()) {
  const name = normalizeMudaeLabel(item?.nombre || item?.name)
  const sourceImage = String(item?.imagen || item?.imageUrl || '').trim()
  if (!name || !sourceImage) {
    skipped += 1
    console.warn(`[${index + 1}/${source.length}] Omitido por datos incompletos.`)
    continue
  }
  validSource.push({ index, name, sourceImage })
}

const previewSamples = validSource.slice(0, 2)
if (!previewSamples.length) throw new Error('El archivo no contiene personajes con nombre e imagen válidos.')

let imported = 0
let failed = 0
const prompt = readline.createInterface({ input, output })
const preparedImages = new Map()

console.log(`Álbum de destino para todos los personajes: ${album}`)
console.log('Prueba de recorte: se quitará aproximadamente el 0,5% de cada borde y se generará WebP.')

try {
  await fs.mkdir(previewDirectory, { recursive: true })
  console.log('\nGenerando vistas previas de las primeras imágenes válidas:')
  for (const sample of previewSamples) {
    const webp = await prepareWebp(sample.sourceImage)
    preparedImages.set(sample.index, webp)
    const previewPath = path.resolve(previewDirectory, previewFilename(sample.index, sample.name))
    await fs.writeFile(previewPath, webp)
    console.log(`- ${sample.name}: ${previewPath}`)
    console.log(`  Original: ${sample.sourceImage}`)
  }

  const previewAccepted = await askYesNo(prompt, '¿Te gusta el recorte de prueba y quieres continuar con el catálogo?')
  if (!previewAccepted) {
    skipped += validSource.length
    console.log(`Importación cancelada sin subir imágenes. Las vistas previas quedan en ${previewDirectory}.`)
  } else {
    const configuredAddedBy = process.env.MUDAE_IMPORT_ADDED_BY
    const addedByInput = configuredAddedBy || await prompt.question('Número/JID de WhatsApp para "addedBy" (solo una vez): ')
    const addedBy = normalizeAddedBy(addedByInput)

    for (const { index, name, sourceImage } of validSource) {
      console.log(`\n[${index + 1}/${source.length}] ${name}\nImagen: ${sourceImage}`)
      if (!await askYesNo(prompt, '¿Agregar este personaje?')) {
        skipped += 1
        continue
      }

      let finalName = normalizeMudaeLabel(await prompt.question(`Nombre del personaje (Enter conserva "${name}"): `)) || name
      while (catalog.characters.some((character) =>
        normalizeMudaeIdentity(character.name) === normalizeMudaeIdentity(finalName)
      )) {
        console.log(`Ya existe un personaje llamado "${finalName}" en el catálogo.`)
        const replacement = normalizeMudaeLabel(await prompt.question('Escribe otro nombre (Enter omite este personaje): '))
        if (!replacement) {
          finalName = ''
          break
        }
        finalName = replacement
      }
      if (!finalName) {
        skipped += 1
        continue
      }

      const id = makeCharacterId(album, finalName)
      if (catalog.deletedCharacterIds.includes(id)) {
        skipped += 1
        console.log(`"${finalName}" ya fue eliminado del catálogo; omitido.`)
        continue
      }

      try {
        const normalizedAlbum = ensureAlbum(catalog, album)
        const uploadKey = `${makeCharacterIdentity(normalizedAlbum, finalName)}\n${sourceImage}`
        const webp = preparedImages.get(index) || await prepareWebp(sourceImage)
        const uploaded = await uploadRemoteMudaeImage(sourceImage, uploadKey, webp)
        const addedAt = Date.now()
        catalog.characters.push({
          id,
          name: finalName,
          album: normalizedAlbum,
          value: MUDAE_CONFIG.DEFAULT_CHARACTER_VALUE,
          imageUrl: uploaded.imageUrl,
          cloudinaryPublicId: uploaded.cloudinaryPublicId,
          localMediaPath: uploaded.localMediaPath,
          mediaType: 'image',
          isGift: false,
          createdAt: addedAt,
          addedAt,
          addedBy,
        })
        await writeJsonAtomic(catalogFile, catalog)
        imported += 1
        console.log(`Agregado como "${finalName}" con imagen WebP propia: ${uploaded.imageUrl}`)
      } catch (error) {
        failed += 1
        console.error(`No se pudo agregar ${finalName}: ${error?.message || error}`)
      }
    }
  }
} finally {
  prompt.close()
}

console.log(`\nListo. Agregados ${imported}; omitidos ${skipped}; fallidos ${failed}; total en catálogo ${catalog.characters.length}.`)
