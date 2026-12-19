import axios from 'axios'
import cheerio from 'cheerio'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

const handler = async (m, { conn, text, usedPrefix, command }) => {
  if (!text || !text.trim()) {
    return conn.reply(m.chat, `❀ Uso: *${usedPrefix}busq <búsqueda>*\nEjemplo: *${usedPrefix}busq gatitos lindos*`, m)
  }

  const query = text.trim()
  await m.react('🔍')

  try {
    const candidates = await searchImages(query, 24)

    if (!candidates.length) {
      await m.react('✖️')
      return conn.reply(m.chat, `✧ No se encontraron imágenes para: *${query}*`, m)
    }

    const valid = []
    for (const url of candidates) {
      if (valid.length >= 6) break
      try {
        const res = await axios.get(url, {
          responseType: 'arraybuffer',
          timeout: 15000,
          maxContentLength: 10 * 1024 * 1024,
          headers: {
            'User-Agent': UA,
            'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
            'Referer': 'https://www.google.com/',
            'Accept-Language': 'es-ES,es;q=0.9',
            'Cache-Control': 'no-cache'
          }
        })
        const ct = (res.headers['content-type'] || '').toLowerCase()
        if (ct.startsWith('image/') && res.data && res.data.length > 1500) {
          valid.push({ type: 'image', data: { url } })
        } else {
          console.warn(`[BUSQ] No es imagen válida (${ct}, ${res.data?.length || 0} bytes): ${url}`)
        }
      } catch (err) {
        console.warn(`[BUSQ] Imagen descartada (${err.response?.status || err.message}): ${url}`)
        continue
      }
    }

    if (!valid.length) {
      await m.react('✖️')
      return conn.reply(m.chat, `✧ No se pudieron cargar imágenes válidas para: *${query}*`, m)
    }

    const caption = `❀ Buscador de imágenes\n✧ Búsqueda: *${query}*\n✐ Resultados: ${valid.length}`

    if (valid.length >= 2) {
      await conn.sendSylphy(m.chat, valid, { caption, quoted: m })
    } else {
      await conn.sendMessage(m.chat, { image: { url: valid[0].data.url }, caption }, { quoted: m })
    }

    await m.react('✔️')
  } catch (error) {
    await m.react('✖️')
    console.error('[BUSQ]', error)
    conn.reply(m.chat, `⚠︎ Error buscando imágenes:\n${error.message}`, m)
  }
}

handler.help = ['busq']
handler.tags = ['buscador']
handler.command = ['busq', 'buscar', 'imagenes']

export default handler

async function searchImages(query, limit = 24) {
  const urls = []

  // --- Fuente 1: Bing Images (headers reales para evitar 403) ---
  try {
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
          if (parsed.murl && parsed.murl.startsWith('http') && !urls.includes(parsed.murl)) {
            urls.push(parsed.murl)
          }
        } catch {}
      }
    })

    if (urls.length === 0) {
      const imgMatches = bing.data.match(/murl&quot;:&quot;(https?:[^&]+)&quot;/g) || []
      for (const match of imgMatches) {
        if (urls.length >= limit) break
        const decoded = match.replace(/murl&quot;:&quot;/g, '').replace(/&quot;$/, '').replace(/\\u0026/g, '&')
        if (decoded.startsWith('http') && !urls.includes(decoded)) {
          urls.push(decoded)
        }
      }
    }
  } catch (e) {
    console.warn('[BUSQ] Bing falló:', e.message)
  }

  // --- Fuente 2: DuckDuckGo Images ---
  if (urls.length < limit) {
    try {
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
      if (vqdMatch) {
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
            if (result.image && result.image.startsWith('http') && !urls.includes(result.image)) {
              urls.push(result.image)
            }
          }
        }
      }
    } catch (e) {
      console.warn('[BUSQ] DuckDuckGo falló:', e.message)
    }
  }

  // --- Fuente 3: Yahoo Images ---
  if (urls.length < limit) {
    try {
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
        if (src && src.startsWith('http') && !src.includes('yahoo.com') && !src.includes('s.yimg.com') && !urls.includes(src)) {
          urls.push(src)
        }
      })
    } catch (e) {
      console.warn('[BUSQ] Yahoo falló:', e.message)
    }
  }

  return urls
}
