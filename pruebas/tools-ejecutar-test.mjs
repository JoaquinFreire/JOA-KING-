import assert from 'node:assert/strict'

const screens = []
const builder = {
  setResponseId() { return this },
  setTitle() { return this },
  addSection() { return this },
  addEmbeddedScreen(screen) {
    screens.push(screen)
    return this
  },
  async send() { return null },
}
const replies = []
const conn = {
  createAIRich() { return builder },
  async reply(chat, text) { replies.push(text) },
}
const message = {
  chat: '120363000000000001@g.us',
  quoted: { text: '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{color:white}</style></head><body><main>Ejecutar AIRich</main></body></html>' },
}
const { default: handler } = await import('../plugins/tools-ejecutar.js')
await handler(message, {
  conn,
  command: 'ejecutar2',
  usedPrefix: '%',
  isOwner: true,
  isROwner: false,
})

assert.ok(handler.command.includes('ejecutar2'))
assert.equal(screens.length, 1, 'ejecutar2 debe enviar una pantalla AIRich')
assert.equal(screens[0].content[0].__typename, 'FOAIDNixelButtonSheets')
assert.deepEqual(replies, [])

console.log('El comando ejecutar2 envía la mini-app en formato AIRich')
