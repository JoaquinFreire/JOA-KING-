import { randomUUID } from 'node:crypto'
import { AIRich } from '@yudzxml/baileys/lib/MessageBuilder/index.js'
import { checkHtmlApp } from '@yudzxml/baileys/lib/Utils/html-app.js'
import { htmlSection } from '@yudzxml/baileys/lib/MessageBuilder/extras.js'
import { prepareHtmlApp } from './html-app-runtime.js'

export const toEmbeddedHtml = (documentHtml) => {
  const source = String(documentHtml || '')
  const viewport = /<meta\s+name=["']viewport["'][^>]*>/i.exec(source)?.[0]
    || '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">'
  const colorScheme = /<meta\s+name=["']color-scheme["'][^>]*>/i.exec(source)?.[0]
  const styles = [...source.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi)].map(([style]) => style)
  const bodyOpen = /<body\b([^>]*)>/i.exec(source)
  let bodyHtml = source
  if (bodyOpen) {
    const bodyStart = bodyOpen.index + bodyOpen[0].length
    const closeMatch = /<\/body\s*>/i.exec(source.slice(bodyStart))
    bodyHtml = source.slice(bodyStart, closeMatch ? bodyStart + closeMatch.index : source.length)
    const bodyStyle = /\bstyle\s*=\s*(["'])(.*?)\1/is.exec(bodyOpen[1])?.[2]
    if (bodyStyle) styles.push(`<style>html,body{${bodyStyle}}</style>`)
  } else {
    bodyHtml = bodyHtml
      .replace(/<!doctype\s+html[^>]*>/gi, '')
      .replace(/<html\b[^>]*>|<\/html\s*>/gi, '')
      .replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/gi, '')
      .replace(/<meta\s+name=["']viewport["'][^>]*>/gi, '')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
  }
  bodyHtml = bodyHtml.trim()
  return [viewport, colorScheme, ...styles, bodyHtml].filter(Boolean).join('\n')
}

// Mantiene la misma estructura AIRich de las hojas de juegos Go:
// progress-status como texto visible y HTML en FOAIDNixelButtonSheets.
export const sendAIRichGame = async (conn, chat, documentHtml, { title, label, url, trustedSources } = {}) => {
  if (!conn || !chat) throw new TypeError('Falta la conexión o el chat para enviar el juego.')
  const html = toEmbeddedHtml(prepareHtmlApp(documentHtml))
  const report = checkHtmlApp(html, { maxBytes: 256 * 1024 })
  const networkProblems = report.problems.filter((problem) =>
    problem.startsWith('a call over the HTTP stack') || problem.includes('remote subresource')
  )
  const origins = [...new Set([...html.matchAll(/https:\/\/[a-z\d.-]+(?::\d+)?/gi)].map(([origin]) => new URL(origin).origin))]
  const insecureRemoteResource = /\b(?:src|href)\s*=\s*["']?http:\/\//i.test(html)
  const canUseNetwork = networkProblems.length > 0 && origins.length > 0 && !insecureRemoteResource
  const problems = report.problems.filter((problem) => !canUseNetwork || !networkProblems.includes(problem))
  if (problems.length) throw new Error(problems.slice(0, 4).join('\n'))
  const baseUrl = url || origins[0] || 'https://whatsapp.com'
  const trusted = trustedSources || (canUseNetwork ? origins.map((origin) => new URL(origin).hostname) : ['example.com'])

  const responseId = randomUUID()
  const rich = (typeof conn.createAIRich === 'function'
    ? conn.createAIRich({ dynamic: false })
    : new AIRich(conn, { dynamic: false }))
    .setResponseId(responseId)
    .setTitle(title)
    .addSection({
      __typename: 'GenAIUnifiedResponseSection',
      view_model: {
        __typename: 'GenAISingleLayoutViewModel',
        primitive: {
          __typename: 'GenAIBotProgressStatusPrimitive',
          is_in_progress: true,
          title: label,
        },
      },
    }, { text: label })
    .addEmbeddedScreen({
      title,
      content: [{
        __typename: 'FOAIDNixelButtonSheets',
        tabs: [{
          id: 'tab_0',
          tab_header: title,
          sections: [htmlSection(html, { trustedSources: trusted, url: baseUrl })],
        }],
      }],
    })

  return rich.send(chat, { bypassDownload: true })
}
