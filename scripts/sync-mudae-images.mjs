import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

const root = process.cwd()
const dataDirectory = path.join(root, 'data', 'mudae')
const catalogFile = process.env.MUDAE_CATALOG_FILE
  ? path.resolve(root, process.env.MUDAE_CATALOG_FILE)
  : path.join(dataDirectory, 'catalog.json')
const imageDirectory = path.join(dataDirectory, 'images')
const workers = Math.max(1, Math.min(12, Number(process.env.MUDAE_IMAGE_SYNC_WORKERS) || 6))
const catalog = JSON.parse(await fs.readFile(catalogFile, 'utf8'))
if (!Array.isArray(catalog.characters)) throw new Error('El catálogo de Mudae no contiene una lista de personajes válida.')
await fs.mkdir(imageDirectory, { recursive: true })

const filenameFor = (character) => `${String(character.id || '').replace(/[^a-zA-Z0-9_-]/g, '_')}.${character.mediaType === 'video' || character.isGift ? 'mp4' : 'webp'}`
const pending = catalog.characters.filter((character) => character.imageUrl && !character.localMediaPath)
let completed = 0
let failed = 0
let writeQueue = Promise.resolve()
const saveCatalog = async () => {
  const temporary = `${catalogFile}.${process.pid}.tmp`
  await fs.writeFile(temporary, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8')
  await fs.rename(temporary, catalogFile)
}

const syncCharacter = async (character) => {
  const filename = filenameFor(character)
  const destination = path.join(imageDirectory, filename)
  const mediaType = character.mediaType === 'video' || character.isGift ? 'video' : 'image'
  try {
    await fs.access(destination)
  } catch {
    const response = await fetch(character.imageUrl, { signal: AbortSignal.timeout(45000) })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const buffer = Buffer.from(await response.arrayBuffer())
    if (!buffer.length) throw new Error('Cloudinary devolvió un archivo vacío')
    const output = mediaType === 'video'
      ? buffer
      : await sharp(buffer, { animated: false }).rotate().resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true }).webp({ quality: 84, effort: 5 }).toBuffer()
    await fs.writeFile(destination, output)
  }
  character.localMediaPath = `images/${filename}`
}

let nextIndex = 0
const runWorker = async () => {
  while (nextIndex < pending.length) {
    const character = pending[nextIndex++]
    try {
      await syncCharacter(character)
      completed++
    } catch (error) {
      failed++
      console.error(`Falló ${character.name} (${character.id}): ${error?.message || error}`)
    }
    if ((completed + failed) % 25 === 0 || completed + failed === pending.length) {
      writeQueue = writeQueue.then(saveCatalog)
      await writeQueue
      console.log(`Sincronizados ${completed + failed}/${pending.length}; errores: ${failed}.`)
    }
  }
}

console.log(`Sincronizando ${pending.length} medios a ${imageDirectory} con ${workers} descargas simultáneas.`)
await Promise.all(Array.from({ length: workers }, runWorker))
if (pending.length === 0) console.log('Todas las imágenes ya tienen una ruta local.')
if (failed) process.exitCode = 1
else console.log('Sincronización local completa. Revisa y versiona data/mudae/catalog.json y data/mudae/images/.')
