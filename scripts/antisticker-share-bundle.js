import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export async function buildAntiStickerShareBundle() {
  const source = await readFile(path.join(root, 'sharecodes', 'antisticker.js'), 'utf8')
  return Buffer.from(source, 'utf8')
}
