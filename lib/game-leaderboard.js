import { randomBytes } from 'node:crypto'

const SESSION_TTL = 2 * 60 * 60 * 1000
const MAX_ACTIVE_SESSIONS = 500
const locksKey = Symbol.for('joa-king.game-leaderboard.locks')

export const gameTitles = {
  ajedrez: 'Ajedrez',
  arkanoid: 'Arkanoid',
  arkanoid2: 'Arkanoid 2',
  astajump: 'Asta Jump',
  bomberman: 'Bomberman',
  colorrush: 'Color Rush',
  dinorunner: 'Dino Runner',
  flappy: 'Flappy Bird',
  flappy2: 'Flappy 2',
  golfito: 'Golfito',
  kartrush: 'Kart Rush',
  mario: 'Mario',
  memoria: 'Memoria',
  memoria2: 'Memoria 2',
  memoria3: 'Memoria 3',
  neondodge: 'Neon Dodge',
  poupenales: 'Pou Penales',
  snake: 'Snake',
  tateti: 'Tateti',
  tatetipro: 'Tateti Pro',
  torresalien: 'Torres Alien',
  viborita: 'Viborita',
}

export const gameScoreConfigs = {
  arkanoid: { selectors: ['#score'] },
  arkanoid2: { selectors: ['#aSc'] },
  astajump: { selectors: ['#score'] },
  bomberman: { callback: true },
  colorrush: { selectors: ['#s'] },
  dinorunner: { selectors: ['#score'] },
  flappy: { selectors: ['#score'] },
  flappy2: { selectors: ['#score'] },
  golfito: { selectors: ['#t'], lowerIsBetter: true },
  kartrush: { selectors: ['#score'] },
  memoria: { selectors: ['#score'] },
  memoria2: { selectors: ['#pScore'] },
  memoria3: { selectors: ['#score'] },
  neondodge: { selectors: ['#s'] },
  poupenales: { selectors: ['#score'] },
  snake: { selectors: ['#score'] },
  tateti: { selectors: ['#pScore'] },
  tatetipro: { callback: true },
  torresalien: { selectors: ['#best'] },
  viborita: { selectors: ['#score'] },
}

const normalizeJid = (jid) => String(jid || '').trim().replace(/:\d+(?=@)/, '').toLowerCase()
const normalizeChat = (chat) => String(chat || '').trim().toLowerCase()
const ensureDatabase = () => {
  if (!global.db?.data || typeof global.db.write !== 'function') {
    throw new Error('La base de datos del bot todavía no está disponible.')
  }
  const data = global.db.data
  const state = data.gameLeaderboard && typeof data.gameLeaderboard === 'object'
    ? data.gameLeaderboard
    : (data.gameLeaderboard = {})
  if (!state.records || typeof state.records !== 'object') state.records = {}
  if (!state.sessions || typeof state.sessions !== 'object') state.sessions = {}
  return state
}

const currentDatabase = () => {
  const state = global.db?.data?.gameLeaderboard
  if (!state || typeof state !== 'object') return { records: {}, sessions: {} }
  return {
    records: state.records && typeof state.records === 'object' ? state.records : {},
    sessions: state.sessions && typeof state.sessions === 'object' ? state.sessions : {},
  }
}

const getLocks = () => {
  if (!(global[locksKey] instanceof Map)) global[locksKey] = new Map()
  return global[locksKey]
}

const withGameLock = async (game, operation) => {
  const locks = getLocks()
  const previous = locks.get(game) || Promise.resolve()
  let release
  const current = new Promise((resolve) => { release = resolve })
  const tail = previous.catch(() => {}).then(() => current)
  locks.set(game, tail)
  await previous.catch(() => {})
  try {
    return await operation()
  } finally {
    release()
    if (locks.get(game) === tail) locks.delete(game)
  }
}

const pruneSessions = (sessions) => {
  const now = Date.now()
  for (const [ticket, session] of Object.entries(sessions)) {
    if (!session || Number(session.expiresAt) <= now || session.status === 'used') delete sessions[ticket]
  }
  const active = Object.entries(sessions).sort((left, right) => Number(right[1].createdAt) - Number(left[1].createdAt))
  for (const [ticket] of active.slice(MAX_ACTIVE_SESSIONS)) delete sessions[ticket]
}

const normalizeScore = (score) => {
  const value = Number(score)
  if (!Number.isFinite(value) || value < 0 || value > 1_000_000_000) {
    throw new Error('El puntaje enviado no es válido.')
  }
  return Math.floor(value)
}

const normalizeName = (name) => {
  const value = String(name || '').normalize('NFC').replace(/\s+/g, ' ').trim()
  if (!value || /[^\p{L}\p{N}_. -]/u.test(value) || [...value].length > 10) {
    throw new Error('El nombre debe tener entre 1 y 10 caracteres; solo letras, números, espacios, punto, guion o guion bajo.')
  }
  return value
}

const getRecord = (records, game) => {
  const record = records[game]
  if (!record || !Number.isFinite(Number(record.score)) || typeof record.name !== 'string') return null
  return record
}

const isBetter = (game, score, record) => {
  if (!record) return score > 0
  return gameScoreConfigs[game]?.lowerIsBetter
    ? score < Number(record.score)
    : score > Number(record.score)
}

export const getGameScoreConfig = (game, allowGeneric = false) => {
  const id = String(game || '').toLowerCase()
  return gameScoreConfigs[id] || (allowGeneric ? { selectors: ['#score', '#points', '#puntos', '#s'] } : null)
}

export const getGameLeaderboardRecord = (game) => getRecord(currentDatabase().records, String(game || '').toLowerCase())

export const getGameLeaderboardRecords = () => currentDatabase().records

export const getGameLeaderboardBadges = (jid) => {
  const target = normalizeJid(jid)
  return Object.entries(currentDatabase().records)
    .filter(([, record]) => record && normalizeJid(record.jid) === target)
    .map(([game, record]) => ({ game, title: gameTitles[game] || game, ...record }))
    .sort((left, right) => left.title.localeCompare(right.title, 'es'))
}

export const createGameScoreSession = async ({ game, jid, chat, allowGeneric = false }) => {
  const id = String(game || '').toLowerCase()
  if (!getGameScoreConfig(id, allowGeneric)) return { ticket: '', record: getGameLeaderboardRecord(id) }
  const user = normalizeJid(jid)
  const chatId = normalizeChat(chat)
  if (!user || !chatId) throw new Error('No se pudo asociar la partida con una persona y un chat.')

  const state = ensureDatabase()
  pruneSessions(state.sessions)
  const ticket = randomBytes(18).toString('base64url')
  state.sessions[ticket] = {
    game: id,
    jid: user,
    chat: chatId,
    status: 'open',
    claims: {},
    createdAt: Date.now(),
    expiresAt: Date.now() + SESSION_TTL,
  }
  await global.db.write()
  return { ticket, record: getRecord(state.records, id) }
}

const escapeJsonForHtml = (value) => JSON.stringify(value).replace(/</g, '\\u003c')

const instrumentScoreUpdates = (game, html) => {
  if (game === 'bomberman') {
    return html
      .replace(/\bscore\+\+/g, 'score++;window.JoaKingScore?.(score)')
      .replace(/\bscore\+=([^;]+);/g, 'score+=$1;window.JoaKingScore?.(score);')
  }
  if (game === 'tatetipro') {
    return html.replace('wins[p]++;say(', "wins[p]++;if(p==='h')window.JoaKingScore?.(wins.h);say(")
  }
  return html
}

const makeOverlayScript = ({ game, ticket, record, usedPrefix, allowGeneric }) => {
  const scoreConfig = getGameScoreConfig(game, allowGeneric)
  if (!ticket || !scoreConfig) return ''
  const config = {
    game,
    ticket,
    prefix: String(usedPrefix || '%'),
    top: record ? { name: record.name, score: Number(record.score) } : null,
    selectors: scoreConfig.selectors || [],
    callback: Boolean(scoreConfig.callback),
    lower: Boolean(scoreConfig.lowerIsBetter),
  }
  return `(()=>{const C=${escapeJsonForHtml(config)};const better=(a,b)=>b===null?a>0:C.lower?a<b:a>b;let value=0,candidate=null;const start=()=>{if(!document.body)return;const style=document.createElement('style');style.textContent='#joa-game-top{position:fixed;z-index:2147483646;top:5px;right:5px;max-width:min(210px,68vw);padding:6px 8px;border:1px solid #facc1570;border-radius:10px;background:#101827eF;color:#f8fafc;font:600 11px/1.35 system-ui,sans-serif;box-shadow:0 3px 14px #0006}#joa-game-top button{font:inherit;color:#101827;background:#facc15;border:0;border-radius:6px;padding:4px 7px;font-weight:800}#joa-game-top input,#joa-game-top textarea{box-sizing:border-box;width:100%;margin-top:5px;border:1px solid #64748b;border-radius:6px;padding:5px;background:#0b1220;color:#fff;font:inherit}#joa-game-top [hidden]{display:none!important}#joa-game-top .joa-row{display:flex;gap:5px;align-items:center;margin-top:5px}#joa-game-top .joa-hint{display:block;color:#cbd5e1;font-size:10px;margin-top:4px}';document.head.appendChild(style);const root=document.createElement('aside');root.id='joa-game-top';root.innerHTML='<div id=\"joa-current\"></div><button id=\"joa-claim\" type=\"button\" hidden>🏆 Superaste el Top 1</button><div id=\"joa-form\" hidden><label for=\"joa-name\">Tu nombre (máx. 10)</label><input id=\"joa-name\" maxlength=\"10\" autocomplete=\"off\"><div class=\"joa-row\"><button id=\"joa-copy\" type=\"button\">Copiar comando</button></div><textarea id=\"joa-code\" rows=\"2\" readonly hidden></textarea><small class=\"joa-hint\">El bot comprobará otra vez el récord vigente al recibirlo.</small></div>';document.body.appendChild(root);const current=root.querySelector('#joa-current'),claim=root.querySelector('#joa-claim'),form=root.querySelector('#joa-form'),name=root.querySelector('#joa-name'),copy=root.querySelector('#joa-copy'),code=root.querySelector('#joa-code');const topText=()=>C.top?'👑 '+C.top.name+' · '+C.top.score.toLocaleString('es-AR'):'👑 Todavía no hay Top 1';current.textContent=topText();const consider=n=>{if(!Number.isFinite(n)||n<0)return;value=Math.floor(n);if(better(value,C.top?.score??null)&&(!candidate||better(value,candidate)))candidate=value;claim.hidden=!candidate};window.JoaKingScore=n=>consider(Number(n));const read=()=>{if(C.callback)return;for(const selector of C.selectors){const node=document.querySelector(selector);if(!node)continue;const match=String(node.textContent||'').replace(/\\s/g,'').match(/-?\\d+/);if(match){consider(Number(match[0]));return}}};read();new MutationObserver(read).observe(document.body,{subtree:true,childList:true,characterData:true});window.setInterval(read,500);claim.addEventListener('click',()=>{form.hidden=false;name.focus()});copy.addEventListener('click',async()=>{const player=Array.from(name.value.normalize('NFC').replace(/\\s+/g,' ').trim()).slice(0,10).join('');if(!player||/[^\\p{L}\\p{N}_. -]/u.test(player)){name.focus();return}code.value=C.prefix+'topgames validar '+C.ticket+' '+candidate+' + '+player;code.hidden=false;code.focus();code.select();let copied=false;try{copied=await navigator.clipboard.writeText(code.value).then(()=>true,()=>false)}catch{}if(!copied){try{copied=document.execCommand('copy')}catch{}}copy.textContent=copied?'¡Copiado!':'Selecciona y copia el comando';claim.disabled=true})};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start()})();`
}

export const prepareGameScoreHtml = (html, options) => {
  const source = instrumentScoreUpdates(options.game, String(html || ''))
  const script = makeOverlayScript(options)
  if (!script) return source
  const injection = `<script>${script}</script>`
  const scriptStart = source.search(/<script\b/i)
  if (scriptStart >= 0) return `${source.slice(0, scriptStart)}${injection}${source.slice(scriptStart)}`
  const bodyEnd = source.search(/<\/body\s*>/i)
  return bodyEnd >= 0
    ? `${source.slice(0, bodyEnd)}${injection}${source.slice(bodyEnd)}`
    : `${injection}${source}`
}

const getSession = (ticket) => {
  const session = currentDatabase().sessions[ticket]
  if (!session || Number(session.expiresAt) <= Date.now()) throw new Error('La sesión de juego venció. Abre el juego de nuevo y vuelve a intentar.')
  return session
}

export const submitGameScore = async ({ ticket, score, name, jid, chat }) => {
  const session = getSession(String(ticket || ''))
  return withGameLock(session.game, async () => {
    const state = ensureDatabase()
    const active = state.sessions[String(ticket)]
    if (!active || !['open', 'pending'].includes(active.status)) {
      throw new Error('Este código de partida ya fue utilizado.')
    }
    if (active.chat !== normalizeChat(chat)) {
      throw new Error('Este código solo puede usarse desde la persona y el chat donde se abrió el juego.')
    }

    const points = normalizeScore(score)
    const playerName = normalizeName(name)
    const claimant = normalizeJid(jid)
    active.claims ||= {}
    if (active.claims[claimant]) {
      throw new Error('Ya enviaste un récord con esta partida. Abre el juego de nuevo para reclamar otro.')
    }
    if (active.status === 'pending' &&
      (active.claim?.score !== points || active.claim?.name !== playerName)) {
      throw new Error('Este reclamo ya estaba pendiente; reenvía el mismo código que copiaste del juego.')
    }
    const current = getRecord(state.records, active.game)
    if (!isBetter(active.game, points, current)) {
      active.claims[claimant] = { score: points, name: playerName, accepted: false, claimedAt: Date.now() }
      await global.db.write()
      return { accepted: false, game: active.game, previous: current }
    }

    const record = {
      game: active.game,
      name: playerName,
      score: points,
      jid: claimant,
      chat: active.chat,
      updatedAt: Date.now(),
    }
    state.records[active.game] = record
    active.claims[claimant] = { score: points, name: playerName, accepted: true, claimedAt: Date.now() }
    await global.db.write()
    return { accepted: true, record, previous: current }
  })
}

