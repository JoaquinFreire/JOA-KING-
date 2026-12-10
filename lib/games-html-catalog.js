import { fileURLToPath } from 'node:url'

const htmlGames = [
  ['ajedrez', 'ajedrez.txt', 'Ajedrez'],
  ['arkanoid2', 'arkanoid2.txt', 'Arkanoid 2'],
  ['astajump', 'asta jump.txt', 'Asta Jump'],
  ['bomberman', 'BOMBERMAN.txt', 'Bomberman'],
  ['colorrush', 'colorrush.txt', 'Color Rush'],
  ['dinorunner', 'dinno runner.txt', 'Dino Runner'],
  ['flappy2', 'flappy2.txt', 'Flappy 2'],
  ['golfito', 'golfito.txt', 'Golfito'],
  ['kartrush', 'kart rush.txt', 'Kart Rush'],
  ['mario', 'Mario.txt', 'Mario'],
  ['memoria', 'memoria.html', 'Memoria'],
  ['memoria2', 'memorama.txt', 'Memoria 2', ['memorama']],
  ['memoria3', 'memoria3.html', 'Memoria 3'],
  ['neondodge', 'neon dodge.txt', 'Neon Dodge'],
  ['poupenales', 'pou penales.txt', 'Pou Penales'],
  ['snake', 'snake.txt', 'Snake'],
  ['tateti', 'tateti.txt', 'Tateti'],
  ['tatetipro', 'tatetipro.txt', 'Tateti Pro'],
  ['torresalien', 'Torres alien.txt', 'Torres Alien'],
  ['viborita', 'víborita.txt', 'Viborita'],
].map(([command, file, title, aliases = []]) => ({
  command,
  title,
  aliases,
  file: fileURLToPath(new URL(`./games-html/${file}`, import.meta.url)),
}))

export const GAME_HTML_CATALOG = Object.freeze([
  ...htmlGames,
  { command: 'flappy', title: 'Flappy Bird', file: fileURLToPath(new URL('./flappy.html', import.meta.url)) },
  { command: 'arkanoid', title: 'Arkanoid', file: fileURLToPath(new URL('./arkanoid.html', import.meta.url)) },
])
