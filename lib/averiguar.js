import { access } from 'node:fs/promises'
import { join } from 'node:path'
import puppeteer from 'puppeteer-core'

const URL = 'https://informes.nosis.com/'
const timeoutMs = Number(process.env.AVERIGUAR_TIMEOUT_MS) || 120000
const provinces = new Set([
  'capital federal', 'buenos aires', 'catamarca', 'chaco', 'chubut',
  'cordoba', 'corrientes', 'entre rios', 'formosa', 'jujuy', 'la pampa',
  'la rioja', 'mendoza', 'misiones', 'neuquen', 'rio negro', 'salta',
  'san juan', 'san luis', 'santa cruz', 'santa fe', 'santiago del estero',
  'tierra del fuego', 'tucuman',
])

const clean = value => String(value ?? '').trim().replace(/\s+/g, ' ')
const normalize = value => clean(value).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))

export const isCuitQuery = query => /^\d{2}-?\d{8}-?\d$/.test(String(query).trim())

export function parseAge(age) {
  const value = String(age ?? '').trim()
  if (!value) return null

  const parts = value.includes('-') ? value.split('-', 2) : [value]
  const isInteger = part => /^[+-]?\d+$/.test(part.trim())
  if (parts.some(part => !isInteger(part))) throw new Error('Edad inválida. Ejemplo: 20-25')

  const from = Number(parts[0].trim())
  const to = Number((parts[1] ?? parts[0]).trim())
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) {
    throw new Error('Edad inválida. Ejemplo: 20-25')
  }
  return { from, to }
}

export function parseResults(text) {
  const pattern = /(\d{2}-\d{8}-\d)\s+([A-Za-zÁÉÍÓÚáéíóúÑñÜü'\-. ]+?)\s+Actividad:\s*(.*?)\s+Provincia:\s*([A-Za-zÁÉÍÓÚáéíóúÑñÜü ]+?)\s+Consultar Informe/gisu
  const results = []

  for (const match of String(text ?? '').matchAll(pattern)) {
    results.push({
      cuit: clean(match[1]),
      nombre: clean(match[2]),
      actividad: clean(match[3]),
      provincia: clean(match[4]),
    })
  }
  return results.slice(0, 10)
}

async function findChromeExecutable() {
  const candidates = [
    process.env.GOOGLE_CHROME_PATH,
    process.env.CHROME_PATH,
    process.env.PROGRAMFILES && join(process.env.PROGRAMFILES, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    process.env['PROGRAMFILES(X86)'] && join(process.env['PROGRAMFILES(X86)'], 'Google', 'Chrome', 'Application', 'chrome.exe'),
    process.env['PROGRAMFILES(X86)'] && join(process.env['PROGRAMFILES(X86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
    '/opt/google/chrome/chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ].filter(Boolean)

  for (const candidate of candidates) {
    try {
      await access(candidate)
      return candidate
    } catch {}
  }
  throw new Error('No encontré Google Chrome ni Microsoft Edge. Configura GOOGLE_CHROME_PATH con la ruta del navegador.')
}

async function visibleElements(page, selector) {
  const elements = await page.$$(selector)
  const visible = []
  for (const element of elements) {
    const isVisible = await element.evaluate(node => {
      const style = window.getComputedStyle(node)
      return style.visibility !== 'hidden' && style.display !== 'none' && node.getClientRects().length > 0
    })
    if (isVisible) visible.push(element)
    else await element.dispose()
  }
  return visible
}

async function visibleBodyText(page) {
  return page.$eval('body', body => body.innerText)
}

async function setSelectValue(page, select, option) {
  await page.evaluate((element, value) => {
    element.value = value
    element.dispatchEvent(new Event('input', { bubbles: true }))
    element.dispatchEvent(new Event('change', { bubbles: true }))
  }, select, option.value)
}

async function setOptionByLabel(page, select, label) {
  const value = await page.evaluate((element, requestedLabel) => {
    const option = [...element.options].find(item => item.textContent.trim() === requestedLabel)
    return option ? option.value : null
  }, select, String(label))
  if (value === null) return false
  await setSelectValue(page, select, { value })
  return true
}

async function applyFilters(page, age, province, locality) {
  const selects = await visibleElements(page, 'select')
  const optionData = await Promise.all(selects.map(select => select.evaluate(element => ({
    values: [...element.options].map(option => ({
      value: option.value,
      text: option.textContent.trim(),
    })),
  }))))

  const personIndex = optionData.findIndex(({ values }) => {
    const labels = values.map(option => normalize(option.text))
    return labels.includes('personas') && labels.includes('empresas')
  })
  if (personIndex >= 0) {
    const option = optionData[personIndex].values.find(item => normalize(item.text) === 'personas')
    if (option) await setSelectValue(page, selects[personIndex], option)
  }

  if (age) {
    const ageSelects = optionData.map(({ values }, index) => ({
      index,
      ages: new Set(values.filter(option => /^\d+$/.test(option.text))
        .map(option => Number(option.text))
        .filter(value => value >= 18 && value <= 100)),
    })).filter(({ ages }) => ages.size >= 70)

    if (ageSelects.length >= 2) {
      await setOptionByLabel(page, selects[ageSelects[0].index], age.from)
      await setOptionByLabel(page, selects[ageSelects[1].index], age.to)
    }
  }

  if (province) {
    const provinceIndex = optionData.findIndex(({ values }) =>
      values.filter(option => provinces.has(normalize(option.text))).length >= 15)
    if (provinceIndex >= 0) {
      const option = optionData[provinceIndex].values.find(item => normalize(item.text) === normalize(province))
      if (option) await setSelectValue(page, selects[provinceIndex], option)
    }
  }

  if (locality) {
    const inputs = await visibleElements(page, 'input')
    let target
    for (const input of inputs) {
      const isLocality = await input.evaluate(element => {
        const normalizeText = value => String(value || '').trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
        return [
          element.getAttribute('placeholder'),
          element.getAttribute('name'),
          element.id,
        ].some(value => normalizeText(value).includes('localidad'))
      })
      if (isLocality) {
        target = input
        break
      }
    }
    if (target) await target.evaluate((element, value) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(element, value)
      element.dispatchEvent(new Event('input', { bubbles: true }))
      element.dispatchEvent(new Event('change', { bubbles: true }))
    }, locality)
  }

  const buttons = await visibleElements(page, 'button, input[type="button"], input[type="submit"]')
  let button
  for (const candidate of buttons) {
    const isApply = await candidate.evaluate(element => {
      const value = element.tagName === 'BUTTON' ? element.innerText : element.value
      return String(value || '').trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '') === 'aplicar'
    })
    if (isApply) {
      button = candidate
      break
    }
  }
  if (!button) return false

  await button.click()
  await sleep(5000)
  return true
}

function isCaptcha(text) {
  const normalized = normalize(text)
  return normalized.includes('captcha') ||
    normalized.includes('no soy un robot') ||
    normalized.includes('verificacion de seguridad')
}

async function searchInNosis(query, age, province, locality, onBrowser) {
  const browser = await puppeteer.launch({
    headless: true,
    executablePath: await findChromeExecutable(),
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=es-AR'],
  })
  onBrowser(browser)

  try {
    const page = await browser.newPage()
    await page.setViewport({ width: 1366, height: 900 })
    await page.setExtraHTTPHeaders({ 'Accept-Language': 'es-AR,es;q=0.9' })
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36')
    page.setDefaultNavigationTimeout(60000)

    await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 })
    await sleep(3000)

    const inputs = await visibleElements(page, 'input[type="text"]')
    if (!inputs.length) throw new Error('No encontré el campo de búsqueda.')
    await inputs[0].evaluate((element, value) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(element, value)
      element.dispatchEvent(new Event('input', { bubbles: true }))
      element.dispatchEvent(new Event('change', { bubbles: true }))
    }, query)

    const searchButtons = await visibleElements(page, 'button, input[type="submit"]')
    let button
    for (const candidate of searchButtons) {
      const isSearch = await candidate.evaluate(element => {
        const label = element.tagName === 'BUTTON' ? element.innerText : element.value
        return String(label || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').includes('buscar informe')
      })
      if (isSearch) {
        button = candidate
        break
      }
    }
    if (!button) throw new Error('No encontré Buscar Informe.')

    await button.click()
    await sleep(5000)

    let text = await visibleBodyText(page)
    if (isCaptcha(text)) throw new Error('El sitio solicitó una verificación CAPTCHA.')

    if (normalize(text).includes('mas de 10 resultados')) {
      if (!age && !province && !locality) {
        throw new Error('La búsqueda tiene más de 10 resultados. Agregá el nombre completo o una provincia.')
      }
      if (!await applyFilters(page, age, province, locality)) return []
      await sleep(5000)

      text = await visibleBodyText(page)
      if (isCaptcha(text)) throw new Error('El sitio solicitó una verificación CAPTCHA.')
    }

    const normalizedText = normalize(text)
    if (normalizedText.includes('unicodeencodeerror') || normalizedText.includes('traceback')) {
      throw new Error('El proceso de consulta no pudo procesar la respuesta del sitio.')
    }
    return parseResults(text)
  } catch (error) {
    const message = normalize(error.message)
    if (message.includes('captcha') ||
      message.includes('la busqueda tiene mas de 10 resultados') ||
      message.includes('el proceso de consulta no pudo procesar la respuesta del sitio')) {
      throw error
    }
    if (message.includes('unicodeencodeerror') || message.includes('traceback')) {
      throw new Error('El proceso de consulta no pudo procesar la respuesta del sitio.')
    }
    return []
  } finally {
    await browser.close()
  }
}

export async function searchRecords(query, age = '', province = '', locality = '') {
  const search = clean(query)
  if (!search) return []

  let parsedAge
  try {
    parsedAge = parseAge(age)
  } catch {
    return []
  }
  const filters = {
    age: parsedAge,
    province: clean(province),
    locality: clean(locality),
  }

  let timer
  let browser
  let timedOut = false
  try {
    return await Promise.race([
      searchInNosis(search, filters.age, filters.province, filters.locality, instance => {
        browser = instance
        if (timedOut) instance.close().catch(() => {})
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          timedOut = true
          browser?.close().catch(() => {})
          reject(new Error('La consulta tardó demasiado y fue cancelada.'))
        }, timeoutMs)
      }),
    ])
  } finally {
    clearTimeout(timer)
    if (browser) await browser.close().catch(() => {})
  }
}
