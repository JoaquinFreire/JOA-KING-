import { randomUUID } from 'node:crypto'
import { AIRich } from '@yudzxml/baileys/lib/MessageBuilder/index.js'
import { checkHtmlApp } from '@yudzxml/baileys/lib/Utils/html-app.js'
import { htmlSection } from '@yudzxml/baileys/lib/MessageBuilder/extras.js'

const MAX_HTML_BYTES = 256 * 1024

const unwrapCodeFence = (value) => String(value || '').replace(/^```(?:html)?\s*\n?([\s\S]*?)\n?```$/i, '$1').trim()

const prepareAppHtml = (source) => {
  let html = unwrapCodeFence(source)
  if (!/<html\b/i.test(html) && !/<body\b/i.test(html)) {
    return `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">${html}`
  }
  if (!/<meta\s+name=["']viewport["']/i.test(html)) {
    html = html.replace(/<head\b[^>]*>/i, '$&<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">')
  }
  return html
}

const toEmbeddedHtml = (documentHtml) => {
  const source = prepareAppHtml(documentHtml)
  const viewport = /<meta\s+name=["']viewport["'][^>]*>/i.exec(source)?.[0]
    || '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">'
  const styles = [...source.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi)].map(([style]) => style)
  const headScripts = [...(source.match(/<head\b[^>]*>([\s\S]*?)<\/head\s*>/i)?.[1] || '').matchAll(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi)].map(([script]) => script)
  const bodyOpen = /<body\b[^>]*>/i.exec(source)
  let body = source
  let bodyStyle = ''
  if (bodyOpen) {
    const start = bodyOpen.index + bodyOpen[0].length
    const close = /<\/body\s*>/i.exec(source.slice(start))
    body = source.slice(start, close ? start + close.index : source.length)
    bodyStyle = /\bstyle\s*=\s*(["'])(.*?)\1/is.exec(bodyOpen[0])?.[2] || ''
  } else {
    body = body.replace(/<!doctype\s+html[^>]*>/gi, '').replace(/<html\b[^>]*>|<\/html\s*>/gi, '')
      .replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/gi, '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
  }
  if (bodyStyle) styles.push(`<style>html,body{${bodyStyle}}</style>`)
  return [viewport, ...styles, ...headScripts, body.trim()].filter(Boolean).join('\n')
}

const sendFullScreenHtml = async (conn, chat, source, title) => {
  const html = toEmbeddedHtml(source)
  const report = checkHtmlApp(html, { maxBytes: MAX_HTML_BYTES })
  const networkProblems = report.problems.filter((problem) =>
    problem.startsWith('a call over the HTTP stack') || problem.includes('remote subresource')
  )
  const origins = [...new Set([...html.matchAll(/https:\/\/[a-z\d.-]+(?::\d+)?/gi)].map(([origin]) => new URL(origin).origin))]
  const insecure = /\b(?:src|href)\s*=\s*["']?http:\/\//i.test(html)
  const canUseNetwork = networkProblems.length > 0 && origins.length > 0 && !insecure
  const problems = report.problems.filter((problem) => !canUseNetwork || !networkProblems.includes(problem))
  if (problems.length) throw new Error(problems.slice(0, 4).join('\n'))

  const rich = (typeof conn.createAIRich === 'function'
    ? conn.createAIRich({ dynamic: false })
    : new AIRich(conn, { dynamic: false }))
    .setResponseId(randomUUID())
    .setTitle(title)
    .addSection({
      __typename: 'GenAIUnifiedResponseSection',
      view_model: {
        __typename: 'GenAISingleLayoutViewModel',
        primitive: { __typename: 'GenAIBotProgressStatusPrimitive', is_in_progress: true, title: `Toca aquí para abrir ${title}` },
      },
    }, { text: `Toca aquí para abrir ${title}` })
    .addEmbeddedScreen({
      title,
      content: [{
        __typename: 'FOAIDNixelButtonSheets',
        tabs: [{
          id: 'tab_0',
          tab_header: title,
          sections: [htmlSection(html, {
            trustedSources: canUseNetwork ? origins.map((origin) => new URL(origin).hostname) : ['example.com'],
            url: origins[0] || 'https://whatsapp.com',
          })],
        }],
      }],
    })
  return rich.send(chat, { bypassDownload: true })
}

const handler = async (m, { conn, text = '' }) => {
  let source = typeof m.quoted?.text === 'string' ? m.quoted.text : ''
  if (!source && m.quoted?.download) {
    const file = await m.quoted.download()
    if (file) source = Buffer.from(file).toString('utf8')
  }
  if (!source) source = text
  if (!source || !/<(?:!doctype\s+html|html\b|body\b|canvas\b)/i.test(source)) {
    return conn.reply(m.chat, 'Envía un archivo .html y respóndelo con %airichhtml, o responde a un mensaje que contenga el HTML.', m)
  }
  const title = /<title[^>]*>([^<]+)<\/title>/i.exec(source)?.[1]?.trim() || 'Mini juego HTML'
  try {
    await sendFullScreenHtml(conn, m.chat, source, title.slice(0, 80))
  } catch (error) {
    await conn.reply(m.chat, `No pude abrir este HTML como mini-app: ${error?.message || error}`, m)
  }
}

handler.help = ['airichhtml (responde a un archivo HTML para abrirlo a pantalla completa)']
handler.tags = ['tools']
handler.command = ['airichhtml']

export default handler
