import assert from 'node:assert/strict'
import sharp from 'sharp'
import webp from 'node-webpmux'
import { addExif, getStickerMetadata, makeStickerFilter } from '../lib/sticker.js'
import { parseStickerOptions } from '../plugins/tools-sticker.js'

const sender = '5491111111111@s.whatsapp.net'
global.db = { data: { users: {} } }
global.packsticker = 'JOA-KING\nᰔᩚ Usuario: Nombre de otro mensaje\n✦ Fecha: hoy'
global.packsticker2 = 'Autor del bot'

const metadata = await getStickerMetadata(
  { sender, pushName: 'Nombre correcto' },
  { getName: async () => 'Nombre alternativo' }
)
assert.match(metadata.packname, /Usuario: Nombre correcto/)
assert.doesNotMatch(metadata.packname, /Nombre de otro mensaje/)
assert.equal(metadata.author, 'Autor del bot')

global.db.data.users[sender] = { text1: 'Pack personal', text2: 'Autor personal' }
assert.deepEqual(
  await getStickerMetadata({ sender, pushName: 'Nombre correcto' }, {}),
  { packname: 'Pack personal', author: 'Autor personal' }
)

const normalFilter = makeStickerFilter(100)
const smallFilter = makeStickerFilter(40)
const zoomFilter = makeStickerFilter(200)
assert.match(normalFilter, /scale=512:512/)
assert.match(smallFilter, /scale=iw\*0\.4:ih\*0\.4/)
assert.match(zoomFilter, /scale=iw\*2:ih\*2/)
assert.match(zoomFilter, /crop=.*512/)
assert.match(normalFilter, /pad=512:512/)

for (let zoom = 20; zoom <= 200; zoom += 20) {
  assert.deepEqual(parseStickerOptions([`${zoom}%`, 'metadata']), {
    zoom,
    text: 'metadata',
  })
}
assert.equal(parseStickerOptions(['100']).zoom, 100)
assert.throws(() => parseStickerOptions(['220%']), /El zoom debe ser/)

const image = await sharp({
  create: { width: 64, height: 64, channels: 4, background: '#ff0000' },
}).webp().toBuffer()
const taggedImage = await addExif(image, metadata.packname, metadata.author)
const parsedSticker = new webp.Image()
await parsedSticker.load(taggedImage)
const exifText = parsedSticker.exif.toString('utf8')
assert.match(exifText, /Nombre correcto/)
assert.match(exifText, /Autor del bot/)

console.log('Sticker metadata and zoom tests passed')
