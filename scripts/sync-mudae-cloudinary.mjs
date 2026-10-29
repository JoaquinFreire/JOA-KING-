import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { getCloudinaryCredentials, getCloudinaryLocalMediaPath } from '../plugins/mudae.js'

const root = process.cwd()
const imageDirectory = path.join(root, 'data', 'mudae', 'images')
const workers = Math.max(1, Math.min(10, Number(process.env.MUDAE_IMAGE_SYNC_WORKERS) || 5))
const { cloudName, apiKey, apiSecret } = getCloudinaryCredentials()
const authorization = `Basic ${Buffer.from(`${apiKey}:${apiSecret}`).toString('base64')}`
const resources = []

for (const resourceType of ['image', 'video']) {
  let nextCursor = ''
  do {
    const url = new URL(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/resources/${resourceType}/upload`)
    url.searchParams.set('prefix', 'mudae/')
    url.searchParams.set('max_results', '500')
    if (nextCursor) url.searchParams.set('next_cursor', nextCursor)
    const response = await fetch(url, { headers: { Authorization: authorization }, signal: AbortSignal.timeout(30000) })
    const page = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(`Cloudinary no pudo listar medios (${resourceType}, HTTP ${response.status}): ${page.error?.message || 'error de API'}`)
    resources.push(...(page.resources || []).map((asset) => ({ ...asset, resourceType })))
    nextCursor = page.next_cursor || ''
    console.log(`Inventario Cloudinary ${resourceType}: ${resources.filter((asset) => asset.resourceType === resourceType).length}`)
  } while (nextCursor)
}

await fs.mkdir(imageDirectory, { recursive: true })
let completed = 0
let failed = 0
let nextIndex = 0
const syncAsset = async (asset) => {
  const isVideo = asset.resourceType === 'video'
  const relativePath = getCloudinaryLocalMediaPath(asset.public_id, isVideo ? 'video' : 'image')
  const destination = path.resolve(root, 'data', 'mudae', relativePath)
  if (!destination.startsWith(`${path.resolve(imageDirectory)}${path.sep}`)) throw new Error(`Ruta inválida en Cloudinary: ${asset.public_id}`)
  try {
    await fs.access(destination)
    return false
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }

  let sourceUrl = asset.secure_url
  if (isVideo && asset.format && asset.format !== 'mp4') {
    sourceUrl = sourceUrl.replace('/video/upload/', '/video/upload/f_mp4/')
  }
  const response = await fetch(sourceUrl, { signal: AbortSignal.timeout(60000) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const buffer = Buffer.from(await response.arrayBuffer())
  if (!buffer.length) throw new Error('Cloudinary devolvió un archivo vacío')
  const output = isVideo
    ? buffer
    : await sharp(buffer, { animated: false }).rotate().resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true }).webp({ quality: 84, effort: 5 }).toBuffer()
  await fs.mkdir(path.dirname(destination), { recursive: true })
  await fs.writeFile(destination, output)
  return true
}

const runWorker = async () => {
  while (nextIndex < resources.length) {
    const asset = resources[nextIndex++]
    try {
      await syncAsset(asset)
      completed++
    } catch (error) {
      failed++
      console.error(`Falló ${asset.public_id} (${asset.resourceType}): ${error?.message || error}`)
    }
    if (completed % 100 === 0 || completed + failed === resources.length) {
      console.log(`Medios locales listos: ${completed + failed}/${resources.length}; errores: ${failed}.`)
    }
  }
}

console.log(`Descargando ${resources.length} medios de Cloudinary a ${imageDirectory} con ${workers} descargas simultáneas.`)
await Promise.all(Array.from({ length: workers }, runWorker))
if (failed) process.exitCode = 1
else console.log('Caché local de Cloudinary completa. Repite este comando para traer las nuevas subidas.')
