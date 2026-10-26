import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const source = '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Mini app</title></head><body><main>Mini app</main></body></html>'
const replies = []
const conn = {
  async reply(chat, text) {
    replies.push(text)
    return text
  },
}
const message = {
  chat: '120363000000000001@g.us',
  quoted: {
    mtype: 'documentMessage',
    mediaMessage: {
      documentMessage: {
        mimetype: 'text/plain',
        fileName: 'codigo.txt',
      },
    },
    async download() {
      return Buffer.from(source, 'utf8')
    },
  },
}

const originalCwd = process.cwd()
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'joa-king-intcode-'))
try {
  await fs.mkdir(path.join(tempDir, 'lib'), { recursive: true })
  process.chdir(tempDir)
  const { default: handler } = await import(new URL('../plugins/tools-codi.js', import.meta.url))
  await handler(message, {
    conn,
    command: 'intcode',
    text: 'testapp + fun + prueba de lectura',
    usedPrefix: '%',
    isOwner: true,
    isROwner: false,
  })

  assert.match(replies.at(-1), /Mini app \*testapp\* registrada/i, 'intcode debe integrar el HTML del documento citado')
  const registry = JSON.parse(await fs.readFile(path.join(tempDir, 'lib', 'custom-html-apps.json'), 'utf8'))
  assert.equal(registry.apps[0].name, 'testapp')
  assert.match(registry.apps[0].html, /<main>Mini app<\/main>/)
} finally {
  process.chdir(originalCwd)
  await fs.rm(tempDir, { recursive: true, force: true })
}

console.log('Todos los tests de herramientas codi pasaron')
