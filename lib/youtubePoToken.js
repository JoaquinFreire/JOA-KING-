import { BotGuardClient, getChallenge } from 'bgutils-js/botguard'
import { buildURL, getHeaders, USER_AGENT } from 'bgutils-js/utils'
import { WebPoMinter } from 'bgutils-js/webpo'
import { JSDOM } from 'jsdom'

const REQUEST_KEY = 'O43z0dpjhgX20SCx4KAo'
let minterPromise
let mintQueue = Promise.resolve()
const tokenCache = new Map()

function installBrowserGlobals(dom) {
  const names = ['window', 'document', 'location', 'origin', 'navigator']
  const previous = new Map()

  for (const name of names) {
    previous.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    const value = name === 'origin' ? dom.window.origin : dom.window[name]
    try {
      Object.defineProperty(globalThis, name, {
        configurable: true,
        enumerable: true,
        writable: true,
        value,
      })
    } catch {
      // A runtime may expose non-configurable browser-like globals.
    }
  }

  return () => {
    for (const [name, descriptor] of previous) {
      try {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor)
        else delete globalThis[name]
      } catch {
        // Keep the runtime's original descriptor if it cannot be restored.
      }
    }
  }
}

async function createMinter() {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
    url: 'https://www.youtube.com/',
    referrer: 'https://www.youtube.com/',
    userAgent: USER_AGENT,
  })
  const restoreGlobals = installBrowserGlobals(dom)

  try {
    const challenge = await getChallenge({ fetchFunction: fetch, requestKey: REQUEST_KEY })
    const interpreter = challenge.interpreterJavascript?.privateDoNotAccessOrElseSafeScriptWrappedValue
    if (!interpreter) throw new Error('YouTube no devolvió el JavaScript de BotGuard.')

    new Function(interpreter)()
    const botGuardClient = await BotGuardClient.create({
      program: challenge.program,
      globalName: challenge.globalName,
      globalObject: globalThis,
    })
    const webPoSignalOutput = []
    const botguardResponse = await botGuardClient.snapshot({ webPoSignalOutput })
    const response = await fetch(buildURL('GenerateIT', true), {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify([REQUEST_KEY, botguardResponse]),
    })

    if (!response.ok) throw new Error(`YouTube GenerateIT respondió HTTP ${response.status}.`)
    const [integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken] = await response.json()
    if (!integrityToken) throw new Error('YouTube no devolvió un integrity token.')

    const minter = await WebPoMinter.create({
      integrityToken,
      estimatedTtlSecs,
      mintRefreshThreshold,
      websafeFallbackToken,
    }, webPoSignalOutput)
    return { minter, dom }
  } finally {
    restoreGlobals()
  }
}

export async function getWebPoToken(videoId) {
  const id = String(videoId || '').trim()
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) throw new Error('ID de video no valido para generar el PO token.')

  const cached = tokenCache.get(id)
  if (cached && cached.expiresAt > Date.now()) return cached.token

  minterPromise ||= createMinter().catch((error) => {
    minterPromise = null
    throw error
  })

  const { minter, dom } = await minterPromise
  const mint = mintQueue.then(async () => {
    const restoreGlobals = installBrowserGlobals(dom)
    try {
      return await minter.mintAsWebsafeString(id)
    } finally {
      restoreGlobals()
    }
  })
  mintQueue = mint.catch(() => {})
  const token = await mint
  if (!token) throw new Error('BgUtils no genero un PO token para el video.')

  tokenCache.set(id, { token, expiresAt: Date.now() + 6 * 60 * 60 * 1000 })
  return token
}
