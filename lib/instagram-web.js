import { readFile } from 'node:fs/promises'
import { load } from 'cheerio'

export const INSTAGRAM_ORIGIN = 'https://www.instagram.com'
const sessionPath = new URL('../instagramarchivos/igdata/session.json', import.meta.url)
const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const pageHeaders = {
  Accept: 'text/html',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
}

async function loadSession() {
  const cookie = process.env.INSTAGRAM_COOKIE?.trim()
  if (cookie) return { cookie }
  try {
    return JSON.parse(await readFile(sessionPath, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw new Error('No se pudo leer la sesión local de Instagram. Revisá INSTAGRAM_COOKIE en el .env del bot.')
  }
}

export async function createInstagramWeb({ fetchImpl = fetch, timeoutMs = 25000, session } = {}) {
  const account = session === undefined ? await loadSession() : session
  const cookie = account?.cookie || Object.entries({
    ...account?.authorization_data,
    ...account?.cookies,
  }).filter(([, value]) => value).map(([name, value]) => name + '=' + value).join('; ')
  const authenticated = /(?:^|;\s*)sessionid=[^;]+/.test(cookie)
  const csrfToken = cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/)?.[1]
  const signal = AbortSignal.timeout(timeoutMs)

  const request = (path, options = {}, signed = false) => {
    const url = new URL(path, INSTAGRAM_ORIGIN)
    if (url.origin !== INSTAGRAM_ORIGIN || url.username || url.password) {
      throw new Error('La consulta de Instagram devolvió una dirección inesperada.')
    }
    return fetchImpl(url, {
      ...options,
      redirect: 'manual',
      headers: {
        'Accept-Language': 'es-AR,es;q=0.9,en;q=0.8',
        'User-Agent': account?.user_agent || userAgent,
        ...(signed && authenticated ? { Cookie: cookie } : {}),
        ...options.headers,
      },
      signal,
    })
  }

  const page = async (path, signed = false) => {
    const response = await request(path, { headers: pageHeaders }, signed)
    const html = await response.text()
    return { status: response.status, html: response.ok ? html : '', redirect: response.headers.get('location') }
  }

  const query = async ({ docId, name, variables, referer, html = '' }) => {
    if (!authenticated || !csrfToken) return {}
    let tokens = readWebTokens(html)
    if (!tokens) tokens = readWebTokens((await page('/', true)).html)
    if (!tokens) return {}

    const response = await request('/api/graphql', {
      method: 'POST',
      headers: {
        Accept: '*/*',
        Origin: INSTAGRAM_ORIGIN,
        Referer: referer,
        'Sec-Fetch-Dest': 'empty',
        'Sec-Fetch-Mode': 'cors',
        'Sec-Fetch-Site': 'same-origin',
        'X-FB-Friendly-Name': name,
        'X-FB-LSD': tokens.lsd,
        'X-CSRFToken': csrfToken,
        'X-IG-App-ID': '936619743392459',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: new URLSearchParams({
        ...tokens,
        doc_id: docId,
        fb_api_caller_class: 'RelayModern',
        fb_api_req_friendly_name: name,
        server_timestamps: 'true',
        variables: JSON.stringify(variables),
      }),
    }, true)
    const source = await response.text()
    let payload
    try { payload = JSON.parse(source.replace(/^\s*for\s*\(\s*;\s*;\s*\);\s*/, '')) } catch {}
    return { status: response.status, data: payload?.data }
  }

  return { authenticated, page, query }
}

function readWebTokens(html) {
  const lsd = html.match(/"LSD",\s*\[\],\s*\{[^{}]*"token"\s*:\s*"([^"]+)"/)?.[1]
  const fbDtsg = html.match(/"DTSGInitialData",\s*\[\],\s*\{[^{}]*"token"\s*:\s*"([^"]+)"/)?.[1]
  const viewerId = html.match(/"IG_USER_EIMU"\s*:\s*"?(\d+)/)?.[1]
  if (lsd && fbDtsg && viewerId) return { lsd, fb_dtsg: fbDtsg, av: viewerId }
}

export function* findInstagramPageData(html, key) {
  if (!html.includes(key)) return
  const $ = load(html)
  for (const script of $('script[type="application/json"]').toArray()) {
    const source = $(script).text()
    if (!source.includes(key)) continue
    let payload
    try { payload = JSON.parse(source) } catch { continue }
    const pending = [payload]
    while (pending.length) {
      const item = pending.pop()
      if (!item || typeof item !== 'object') continue
      if (Object.hasOwn(item, key) && item[key]) yield item[key]
      for (const value of Object.values(item)) {
        if (value && typeof value === 'object') pending.push(value)
      }
    }
  }
}
