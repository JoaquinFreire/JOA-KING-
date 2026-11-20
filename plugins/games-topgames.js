import fs from 'node:fs/promises'
import path from 'node:path'
import {
  gameScoreConfigs,
  gameTitles,
  getGameLeaderboardRecord,
  submitGameScore,
} from '../lib/game-leaderboard.js'

const customAppsPath = path.resolve('lib/custom-html-apps.json')

const normalizeGameQuery = (value) => String(value || '')
  .normalize('NFD')
  .replace(/\p{Diacritic}/gu, '')
  .toLowerCase()
  .replace(/[\s_-]+/g, '')

const findGame = (query, games, titles) => {
  const normalized = normalizeGameQuery(query)
  return games.find((game) =>
    normalizeGameQuery(game) === normalized || normalizeGameQuery(titles[game] || gameTitles[game] || game) === normalized
  )
}

const formatScore = (game, score) => {
  const formatted = Number(score).toLocaleString('es-AR')
  return game === 'golfito' ? `${formatted} golpes` : `${formatted} puntos`
}

const formatRecord = (game, record, title = gameTitles[game] || game) => {
  if (!record) return `👑 *${title}*: todavía no tiene un récord registrado.`
  return `👑 *${title}*: *${record.name}* — ${formatScore(game, record.score)}.`
}

const readCustomGames = async () => {
  const contents = await fs.readFile(customAppsPath, 'utf8').catch((error) => {
    if (error.code === 'ENOENT') return '{"apps":[]}'
    throw error
  })
  const registry = JSON.parse(contents)
  const apps = Array.isArray(registry.apps) ? registry.apps : []
  return apps.filter((app) =>
    app && typeof app.name === 'string' &&
    ['game', 'games'].includes(String(app.section || '').toLowerCase()) &&
    /^[a-z][a-z0-9_-]{1,31}$/.test(app.name) &&
    !gameScoreConfigs[app.name]
  )
}

const handler = async (m, { conn, text = '', usedPrefix = '%' }) => {
  const input = String(text).trim()
  if (/^validar\b/i.test(input)) {
    const match = input.match(/^validar\s+(\S+)\s+(\d+)\s+\+\s+(.+)$/iu)
    if (!match) {
      return conn.reply(m.chat, `Formato: *${usedPrefix}topgames validar CÓDIGO PUNTAJE + NOMBRE*`, m)
    }

    try {
      const result = await submitGameScore({
        ticket: match[1],
        score: match[2],
        name: match[3],
        jid: m.sender,
        chat: m.chat,
      })
      if (!result.accepted) {
        return conn.reply(
          m.chat,
          `No se guardó porque el récord cambió antes de recibir el código. ${formatRecord(result.game, result.previous)}`,
          m
        )
      }
      return conn.reply(
        m.chat,
        `🏆 ¡Récord guardado! *${result.record.name}* queda Top 1 en *${gameTitles[result.record.game] || result.record.game}* con ${formatScore(result.record.game, result.record.score)}.`,
        m
      )
    } catch (error) {
      return conn.reply(m.chat, `No se pudo validar el puntaje: ${error.message}`, m)
    }
  }

  if (/^confirmar\b/i.test(input)) {
    return conn.reply(m.chat, `Ya no hace falta una segunda confirmación. Reenvía el primer comando que copiaste del juego (el que empieza con *validar*) y el récord se guardará en el momento.`, m)
  }

  let customGames
  try {
    customGames = await readCustomGames()
  } catch (error) {
    console.error('[TOPGAMES] No se pudieron leer los juegos personalizados:', error?.stack || error)
    return conn.reply(m.chat, `No pude cargar el catálogo de juegos: ${error.message}`, m)
  }
  const customTitles = Object.fromEntries(customGames.map((app) => [app.name, app.name]))
  const supportedGames = [...Object.keys(gameScoreConfigs), ...customGames.map((app) => app.name)]
  const requestedGame = input ? findGame(input, supportedGames, customTitles) : null
  if (input && !requestedGame) {
    return conn.reply(
      m.chat,
      `No reconozco ese juego. Opciones: ${supportedGames.map((game) => `*${game}*`).join(', ')}.`,
      m
    )
  }

  const games = requestedGame ? [requestedGame] : supportedGames
  const lines = games.map((game) =>
    formatRecord(game, getGameLeaderboardRecord(game), customTitles[game] || gameTitles[game] || game)
  )
  const intro = requestedGame
    ? `*TOP 1 · ${customTitles[requestedGame] || gameTitles[requestedGame] || requestedGame}*`
    : '*TOP 1 · GAMES*'
  return conn.reply(m.chat, `${intro}\n\n${lines.join('\n')}${requestedGame ? '' : `\n\nConsultá uno: *${usedPrefix}topgames flappy2*`}`, m)
}

handler.help = ['topgames [juego]']
handler.tags = ['games']
handler.command = ['topgames']

export default handler
