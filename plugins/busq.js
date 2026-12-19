import axios from 'axios'
import cheerio from 'cheerio'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

const cooldowns = new Map()
const COOLDOWN_MS = 60 * 1000
const MAX_RESULTS = 3

const handler = async (m, { conn, text, usedPrefix, command, isOwner, isROwner }) => {
  if (!text || !text.trim()) {
    return conn.reply(m.chat, `❀ Uso:\n*${usedPrefix}busq <búsqueda>* — Busca en varios motores hasta encontrar resultados\n*${usedPrefix}busqy <búsqueda>* — Busca solo en Yandex (sin censura)\nEjemplo: *${usedPrefix}busq gatitos lindos*`, m)
  }

  const isBotOwner = isOwner || isROwner || (global.owner?.some(o => m.sender.includes(o.replace(/\D/g, ''))))

  if (!isBotOwner) {
    const now = Date.now()
    const last = cooldowns.get(m.sender) || 0
    if (now - last < COOLDOWN_MS) {
      const remaining = Math.ceil((COOLDOWN_MS - (now - last)) / 1000)
      return conn.reply(m.chat, `⏳ Esperá ${remaining}s antes de hacer otra búsqueda de imágenes.`, m)
    }
    cooldowns.set(m.sender, now)
  }

  const query = text.trim()
  const isYandexOnly = command === 'busqy'
  await m.react('🔍')

  try {
    let candidates = []

    if (isYandexOnly) {
      candidates = await yandexImages(query, MAX_RESULTS * 3)
    } else {
      candidates = await searchImages(query, MAX_RESULTS * 3)
    }

    if (!candidates.length) {
      await m.react('✖️')
      return conn.reply(m.chat, `✧ No se encontraron imágenes ni videos para: *${query}*`, m)
    }

    const valid = []
    for (const item of candidates) {
      if (valid.length >= MAX_RESULTS) break
      let lastErr = null
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const isVideo = item.type === 'video' || /\.(mp4|webm|mov|avi|mkv)(\?|$)/i.test(item.url)
          const parsedUrl = new URL(item.url)
          const res = await axios.get(item.url, {
            responseType: 'arraybuffer',
            timeout: 15000,
            maxContentLength: 15 * 1024 * 1024,
            headers: {
              'User-Agent': UA,
              'Accept': isVideo ? 'video/*,*/*;q=0.8' : 'image/avif,image/webp,image/apng,image/png,image/svg+xml,image/*,*/*;q=0.8',
              'Referer': parsedUrl.origin + '/',
              'Origin': parsedUrl.origin,
              'Accept-Language': 'es-ES,es;q=0.9',
              'Accept-Encoding': 'gzip, deflate, br',
              'Cache-Control': 'no-cache',
              'Sec-Fetch-Dest': isVideo ? 'video' : 'image',
              'Sec-Fetch-Mode': 'no-cors',
              'Sec-Fetch-Site': 'cross-site'
            }
          })
          const ct = (res.headers['content-type'] || '').toLowerCase()
          const isImage = ct.startsWith('image/')
          const isVideoCt = ct.startsWith('video/')
          const minBytes = isVideo ? 5000 : 1500
          if ((isImage || isVideoCt || isVideo) && res.data && res.data.length > minBytes) {
            valid.push({ type: isVideo || isVideoCt ? 'video' : 'image', data: { url: item.url } })
            break
          } else {
            console.warn(`[BUSQ] Descargado pero no válido (${ct}, ${res.data?.length || 0} bytes): ${item.url}`)
            break
          }
        } catch (err) {
          lastErr = err
          if (attempt === 0) {
            console.warn(`[BUSQ] Reintentando descarga (${err.response?.status || err.message}): ${item.url}`)
            await new Promise(r => setTimeout(r, 1000))
          } else {
            console.warn(`[BUSQ] Elemento descartado (${err.response?.status || err.message}): ${item.url}`)
          }
        }
      }
    }

    if (!valid.length) {
      await m.react('✖️')
      return conn.reply(m.chat, `✧ No se pudieron cargar resultados válidos para: *${query}*`, m)
    }

    const caption = `❀ Buscador de imágenes\n✧ Búsqueda: *${query}*\n✐ Resultados: ${valid.length}`

    if (valid.length >= 2) {
      await conn.sendSylphy(m.chat, valid, { caption, quoted: m })
    } else {
      const first = valid[0]
      if (first.type === 'video') {
        await conn.sendMessage(m.chat, { video: { url: first.data.url }, caption }, { quoted: m })
      } else {
        await conn.sendMessage(m.chat, { image: { url: first.data.url }, caption }, { quoted: m })
      }
    }

    await m.react('✔️')
  } catch (error) {
    await m.react('✖️')
    console.error('[BUSQ]', error)
    conn.reply(m.chat, `⚠︎ Error buscando imágenes:\n${error.message}`, m)
  }
}

handler.help = ['busq', 'busqy']
handler.tags = ['buscador']
handler.command = ['busq', 'busqy', 'buscar', 'imagenes']

export default handler

async function searchImages(query, limit = 9) {
  const urls = []
  const sources = [
    { name: 'Bing', fn: () => bingImages(query, limit) },
    { name: 'DuckDuckGo', fn: () => duckDuckGoImages(query, limit) },
    { name: 'Yahoo', fn: () => yahooImages(query, limit) },
    { name: 'Yandex', fn: () => yandexImages(query, limit) },
    { name: 'Sogou', fn: () => sogouImages(query, limit) }
  ]

  for (const source of sources) {
    if (urls.length >= limit) break
    try {
      const found = await source.fn()
      for (const u of found) {
        if (urls.length >= limit) break
        if (u.url && u.url.startsWith('http') && !urls.some(x => x.url === u.url)) {
          urls.push(u)
        }
      }
      console.log(`[BUSQ] ${source.name}: ${found.length} resultados (total: ${urls.length})`)
    } catch (e) {
      console.warn(`[BUSQ] ${source.name} falló:`, e.message)
    }
  }

  return urls
}

async function bingImages(query, limit) {
  const urls = []
  const bing = await axios.get('https://www.bing.com/images/search', {
    params: { q: query, form: 'HDRSC2', first: '1', count: '30', cw: '1177', ch: '733' },
    headers: {
      'User-Agent': UA,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
      'Accept-Language': 'es-ES,es;q=0.9',
      'Accept-Encoding': 'gzip, deflate, br',
      'Referer': 'https://www.bing.com/',
      'Cache-Control': 'no-cache',
      'Upgrade-Insecure-Requests': '1',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'same-origin',
      'Sec-Fetch-User': '?1'
    },
    timeout: 20000,
    maxRedirects: 5
  })

  const $ = cheerio.load(bing.data)
  $('a.iusc').each((i, el) => {
    if (urls.length >= limit) return false
    const mAttr = $(el).attr('m')
    if (mAttr) {
      try {
        const parsed = JSON.parse(mAttr)
        if (parsed.murl && parsed.murl.startsWith('http')) {
          urls.push({ type: 'image', url: parsed.murl })
        }
      } catch {}
    }
  })

  if (urls.length === 0) {
    const imgMatches = bing.data.match(/murl&quot;:&quot;(https?:[^&]+)&quot;/g) || []
    for (const match of imgMatches) {
      if (urls.length >= limit) break
      const decoded = match.replace(/murl&quot;:&quot;/g, '').replace(/&quot;$/, '').replace(/\\u0026/g, '&')
      if (decoded.startsWith('http') && !urls.some(x => x.url === decoded)) {
        urls.push({ type: 'image', url: decoded })
      }
    }
  }

  return urls
}

async function duckDuckGoImages(query, limit) {
  const urls = []
  const ddgHome = await axios.get('https://duckduckgo.com/', {
    params: { q: query },
    headers: {
      'User-Agent': UA,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'es-ES,es;q=0.9',
      'Referer': 'https://duckduckgo.com/'
    },
    timeout: 15000
  })

  const vqdMatch = ddgHome.data.match(/vqd=([\d-]+)/) || ddgHome.data.match(/vqd='([\d-]+)'/) || ddgHome.data.match(/vqd:\s*'([\d-]+)'/)
  if (!vqdMatch) return urls

  const vqd = vqdMatch[1]
  const ddg = await axios.get('https://duckduckgo.com/i.js', {
    params: { l: 'es-es', o: 'json', q: query, vqd, f: ',,,', p: '1' },
    headers: {
      'User-Agent': UA,
      'Accept': 'application/json, text/javascript, */*; q=0.01',
      'Referer': 'https://duckduckgo.com/',
      'X-Requested-With': 'XMLHttpRequest'
    },
    timeout: 15000
  })

  const data = ddg.data
  if (data && Array.isArray(data.results)) {
    for (const result of data.results) {
      if (urls.length >= limit) break
      if (result.image && result.image.startsWith('http')) {
        urls.push({ type: 'image', url: result.image })
      }
    }
  }

  return urls
}

async function yandexImages(query, limit) {
  const urls = []
  let browser
  try {
    const puppeteer = require('puppeteer-core')
    const executablePath = await findChromeExecutable()
    browser = await puppeteer.launch({
      headless: true,
      executablePath,
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-blink-features=AutomationControlled']
    })
    const page = await browser.newPage()
    await page.setUserAgent(UA)
    await page.setExtraHTTPHeaders({
      'Accept-Language': 'es-ES,es;q=0.9',
      'Referer': 'https://yandex.com/'
    })
    const searchUrl = new URL('https://yandex.com/images/search')
    searchUrl.searchParams.set('text', query)
    await page.goto(searchUrl.href, { waitUntil: 'domcontentloaded', timeout: 30000 })

    // Esperar a que carguen los resultados
    await page.waitForTimeout(3000)

    const results = await page.evaluate(() => {
      const items = []
      const seen = new Set()
      // Buscar imágenes en los resultados de Yandex
      const imgs = document.querySelectorAll('img[src*="http"]')
      for (const img of imgs) {
        if (items.length >= 30) break
        const src = img.src
        if (src && src.startsWith('http') && !src.includes('yandex') && !src.includes('yastatic') && !src.includes('captcha') && !seen.has(src)) {
          seen.add(src)
          items.push({ type: 'image', url: src })
        }
      }
      // Buscar en data-src
      const dataImgs = document.querySelectorAll('[data-src*="http"]')
      for (const img of dataImgs) {
        if (items.length >= 30) break
        const src = img.getAttribute('data-src')
        if (src && src.startsWith('http') && !src.includes('yandex') && !src.includes('yastatic') && !src.includes('captcha') && !seen.has(src)) {
          seen.add(src)
          items.push({ type: 'image', url: src })
        }
      }
      return items
    })

    for (const item of results) {
      if (urls.length >= limit) break
      urls.push(item)
    }
  } catch (e) {
    console.warn('[BUSQ] Yandex falló:', e.message)
  } finally {
    if (browser) {
      try { await browser.close() } catch {}
    }
  }

  return urls
}

async function findChromeExecutable() {
  const { access } = await import('node:fs/promises')
  const path = await import('node:path')
  const candidates = [
    process.env.GOOGLE_CHROME_PATH,
    process.env.CHROME_PATH,
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    process.env['PROGRAMFILES(X86)'] && path.join(process.env['PROGRAMFILES(X86)'], 'Google', 'Chrome', 'Application', 'chrome.exe'),
    process.env['PROGRAMFILES(X86)'] && path.join(process.env['PROGRAMFILES(X86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
    '/opt/google/chrome/chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
  ].filter(Boolean)

  for (const candidate of candidates) {
    try {
      await access(candidate)
      return candidate
    } catch {}
  }
  throw new Error('No encontré Google Chrome ni Microsoft Edge. Instala uno o configura GOOGLE_CHROME_PATH.')
}

async function sogouImages(query, limit) {
  const urls = []
  const sogou = await axios.get('https://pic.sogou.com/pic', {
    params: { query: query, ie: 'utf-8' },
    headers: {
      'User-Agent': UA,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'es-ES,es;q=0.9',
      'Referer': 'https://pic.sogou.com/'
    },
    timeout: 15000
  })

  const html = sogou.data
  const matches = html.match(/["'](https?:[^"']+\.(?:jpg|jpeg|png|webp|gif))["']/gi) || []
  for (const m of matches) {
    if (urls.length >= limit) break
    const u = m.replace(/["']/g, '')
    if (u.startsWith('http') && !urls.some(x => x.url === u)) {
      urls.push({ type: 'image', url: u })
    }
  }

  return urls
}

async function yahooImages(query, limit) {
  const urls = []
  const yahoo = await axios.get('https://search.yahoo.com/images/search', {
    params: { p: query },
    headers: {
      'User-Agent': UA,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'es-ES,es;q=0.9',
      'Referer': 'https://search.yahoo.com/'
    },
    timeout: 15000
  })

  const $ = cheerio.load(yahoo.data)
  $('img').each((i, el) => {
    if (urls.length >= limit) return false
    const src = $(el).attr('src') || $(el).attr('data-src')
    if (src && src.startsWith('http') && !src.includes('yahoo.com') && !src.includes('s.yimg.com') && !urls.some(x => x.url === src)) {
      urls.push({ type: 'image', url: src })
    }
  })

  return urls
}