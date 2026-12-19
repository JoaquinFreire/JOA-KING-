import axios from 'axios'
import cheerio from 'cheerio'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

const handler = async (m, { conn, text, usedPrefix, command }) => {
  if (!text || !text.trim()) {
    return conn.reply(m.chat, `❀ Uso: *${usedPrefix}busq <búsqueda>*\nEjemplo: *${usedPrefix}busq gatitos lindos*`, m)
  }

  const query = text.trim()
  await m.react('🔍')

  try {
    const candidates = await searchImages(query, 18)

    if (!candidates.length) {
      await m.react('✖️')
      return conn.reply(m.chat, `✧ No se encontraron imágenes para: *${query}*`, m)
    }

    // Validar y tomar hasta 6 imágenes que realmente sean descargables
    const valid = []
    for (const url of candidates) {
      if (valid.length >= 6) break
      try {
        const res = await axios.get(url, {
          responseType: 'arraybuffer',
          timeout: 12000,
          maxContentLength: 8 * 1024 * 1024,
          headers: {
            'User-Agent': UA,
            'Accept': 'image/avif,image/webp,image/*,*/*;q=0.8',
            'Referer': 'https://www.google.com/'
          }
        })
        const ct = (res.headers['content-type'] || '').toLowerCase()
        if (ct.startsWith('image/') && res.data && res.data.length > 1000) {
          valid.push({ type: 'image', data: { url } })
        }
      } catch (err) {
        // Si falla esta imagen, pasamos a la siguiente (como pediste)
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

async function searchImages(query, limit = 18) {
  const urls = []

  // --- Fuente 1: Bing Images ---
  try {
    const bing = await axios.get('https://www.bing.com/images/search', {
      params: { q: query, form: 'HDRSC2', first: '1', count: '30' },
      headers: { 'User-Agent': UA, 'Accept-Language': 'es-ES,es;q=0.9' },
      timeout: 15000
    })

    const $ = cheerio.load(bing.data)
    $('a.iusc').each((i, el) => {
      if (urls.length >= limit) return false
      const mAttr = $(el).attr('m')
      if (mAttr) {
        try {
          const parsed = JSON.parse(mAttr)
          if (parsed.murl && parsed.murl.startsWith('http')) {
            urls.push(parsed.murl)
          }
        } catch {}
      }
    })
  } catch (e) {
    console.warn('[BUSQ] Bing falló:', e.message)
  }

  // --- Fuente 2: DuckDuckGo Images (fallback) ---
  if (urls.length < limit) {
    try {
      const ddgHome = await axios.get('https://duckduckgo.com/', {
        params: { q: query },
        headers: { 'User-Agent': UA },
        timeout: 15000
      })

      const vqdMatch = ddgHome.data.match(/vqd=([\d-]+)/) || ddgHome.data.match(/vqd='([\d-]+)'/)
      if (vqdMatch) {
        const vqd = vqdMatch[1]
        const ddg = await axios.get('https://duckduckgo.com/i.js', {
          params: { l: 'es-es', o: 'json', q: query, vqd, f: ',,,', p: '1' },
          headers: { 'User-Agent': UA, 'Referer': 'https://duckduckgo.com/' },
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

  return urls
}