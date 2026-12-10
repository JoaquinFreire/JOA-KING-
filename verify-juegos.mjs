import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { checkHtmlApp } from '@yudzxml/baileys/lib/Utils/html-app.js'
import { prepareHtmlApp } from './lib/html-app-runtime.js'
import { toEmbeddedHtml } from './lib/airich-game.js'
import { getGameScoreConfig, prepareGameScoreHtml } from './lib/game-leaderboard.js'
import gamesHandler from './plugins/games-html.js'

const scoreGameByFile = new Map([
  ['arkanoid2.txt', 'arkanoid2'],
  ['asta jump.txt', 'astajump'],
  ['BOMBERMAN.txt', 'bomberman'],
  ['colorrush.txt', 'colorrush'],
  ['dinno runner.txt', 'dinorunner'],
  ['flappy2.txt', 'flappy2'],
  ['golfito.txt', 'golfito'],
  ['kart rush.txt', 'kartrush'],
  ['memoria.html', 'memoria'],
  ['memorama.txt', 'memorama'],
  ['neon dodge.txt', 'neondodge'],
  ['pou penales.txt', 'poupenales'],
  ['snake.txt', 'snake'],
  ['tateti.txt', 'tateti'],
  ['tatetipro.txt', 'tatetipro'],
  ['Torres alien.txt', 'torresalien'],
  ['víborita.txt', 'viborita'],
])
const files = [
  ...[
    'ajedrez.txt', 'arkanoid2.txt', 'asta jump.txt', 'BOMBERMAN.txt', 'colorrush.txt', 'dinno runner.txt',
    'flappy2.txt', 'golfito.txt', 'kart rush.txt', 'Mario.txt', 'memorama.txt', 'neon dodge.txt',
    'memoria.html', 'pou penales.txt', 'snake.txt', 'tateti.txt', 'tatetipro.txt', 'Torres alien.txt', 'víborita.txt',
  ].map((file) => ({ file, game: scoreGameByFile.get(file), path: `lib/games-html/${file}` })),
  { file: 'arkanoid.html', game: 'arkanoid', path: 'lib/arkanoid.html' },
  { file: 'flappy.html', game: 'flappy', path: 'lib/flappy.html' },
  { file: 'salvapantallas.html', path: 'lib/salvapantallas.html' },
]
let failed = false
if (gamesHandler.tags.length !== 1 || gamesHandler.tags[0] !== 'games' ||
  !['ajedrez', 'arkanoid2', 'flappy2', 'memoria', 'memoria2', 'memorama', 'tatetipro', 'salvapantallas'].every((command) => gamesHandler.command.includes(command))) {
  console.error('Los juegos HTML no están registrados en la categoría Games.')
  failed = true
}
for (const file of files) {
  let source = readFileSync(file.path, 'utf8')
  source = source.replace(/IDKBOT/gi, 'JOA-KING').replace(/IDK BOMBERMAN/gi, 'JOA-KING BOMBERMAN').replace(/(['"])IDK\1/g, '$1JOA$1')
  if (file.game && getGameScoreConfig(file.game)) {
    source = prepareGameScoreHtml(source, {
      game: file.game,
      ticket: 'validation-ticket',
      record: { name: 'Test', score: 100 },
      usedPrefix: '%',
    })
  }
  const html = toEmbeddedHtml(prepareHtmlApp(source))
  const report = checkHtmlApp(html, { maxBytes: 256 * 1024 })
  const script = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((match) => match[1])
  let syntax = ''
  try { for (const code of script) new vm.Script(code) } catch (error) {
    syntax = error.message
  }
  console.log(`${file.file}: ${Buffer.byteLength(html)} bytes; problems=${report.problems.length}; warnings=${report.warnings.length}; js=${syntax || 'ok'}`)
  for (const problem of report.problems) console.log(`  PROBLEM ${problem}`)
  for (const warning of report.warnings) console.log(`  WARNING ${warning}`)
  if (syntax) console.log(`  SYNTAX ${syntax}`)
  if (report.problems.length || syntax || /IDKBOT|IDK BOMBERMAN/i.test(html)) failed = true
}
if (failed) process.exitCode = 1
