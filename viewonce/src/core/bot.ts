// ╔══════════════════════════════════════════════════════════════╗
// ║              GhostSaver — Bot Principal v2.0                ║
// ╚══════════════════════════════════════════════════════════════╝

import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  normalizeMessageContent,
} from "ultra-baileys";
import qrcode from "qrcode-terminal";
import type { WAMessage } from "ultra-baileys";
import pino from "pino";

import config from "../config.js";
import log from "../logger.js";
import { MessageQueue } from "./queue.js";
import {
  isOwner,
  isPrivateChat,
  isSuperOwner,
  normalizeBotJid,
  extractOwnerFromJid,
  getSenderJid,
} from "./guardian.js";
import { loadCommands, setupAutoReload } from "./loader.js";
import {
  getOwnerNumber,
  loadAuthState,
  clearSession,
  printConnectedBanner,
} from "./session.js";
import { registerAntiDelete } from "../plugins/antiDelete.js";
import { initSettings, saveSettings as persistSettings } from "../utils/settings.js";
import { ensureBaseDirs } from "../utils/paths.js";
import {
  findViewOnceMedia,
  getRealSender,
  getTextMessage,
  normalizeJidToNumber,
  processViewOnce,
} from "../utils/media.js";
import type { BotContext, BotSettings } from "../types/index.js";
import { getVivoMessage, persistVivoMessage, rememberVivoMessage } from "../utils/vivoCache.js";

// ─── Cooldowns ────────────────────────────────────────────────────────────────
const cooldowns = new Map<string, number>();
function isOnCooldown(name: string, ms: number): boolean {
  const last = cooldowns.get(name);
  return last ? Date.now() - last < ms : false;
}
function setCooldown(name: string): void { cooldowns.set(name, Date.now()); }

let sessionRetries = 0;
let startPromise: Promise<void> | undefined;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
let activeSocket: ReturnType<typeof makeWASocket> | undefined;

function startBot(): Promise<void> {
  if (startPromise) return startPromise;
  startPromise = connectBot().finally(() => { startPromise = undefined; });
  return startPromise;
}

function scheduleReconnect(delayMs: number): void {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = undefined;
    void startBot();
  }, delayMs);
}

// ─── Bot principal ────────────────────────────────────────────────────────────
async function connectBot(): Promise<void> {
  const OWNER_NUMBER = await getOwnerNumber();

  let state: Awaited<ReturnType<typeof loadAuthState>>["state"];
  let saveCreds: Awaited<ReturnType<typeof loadAuthState>>["saveCreds"];

  try {
    ({ state, saveCreds } = await loadAuthState());
  } catch (e) {
    log.error("Sesión corrupta:", (e as Error).message);
    if (sessionRetries < config.maxSessionRetries) {
      sessionRetries++;
      log.warn(`Auto-reparando (${sessionRetries}/${config.maxSessionRetries})...`);
      clearSession();
      scheduleReconnect(2000);
    } else {
      log.error("Demasiados intentos. Borra auth_info manualmente.");
    }
    return;
  }

  const settings: BotSettings = initSettings();
  ensureBaseDirs(settings.downloadDir);

  const commands = await loadCommands();
  log.div();
  const cmdNames = [...new Set([...commands.values()].map((c) => c.name))];
  log.ok(`${cmdNames.length} comandos →`, cmdNames.join("  ·  "));
  log.div();
  setupAutoReload(commands);

  const { version } = await fetchLatestBaileysVersion();
  log.info("WA version:", version.join("."));

  const logger = pino({ level: "silent" });
  (logger as unknown as { child: () => typeof logger }).child = () => logger;

  const msgStore = new Map<string, WAMessage>();
  const queue    = new MessageQueue();
  const browser: [string, string, string] = config.androidCompanion
    ? ["13", "Android", ""]
    : ["Mac OS", "Chrome", "14.4.1"];

  const sock = makeWASocket({
    version,
    browser,
    logger,
    auth: state,
    printQRInTerminal: false,
    connectTimeoutMs: 60000,
    defaultQueryTimeoutMs: 0,
    keepAliveIntervalMs: 10000,
    emitOwnEvents: true,
    retryRequestDelayMs: 250,
    getMessage: async (key) => {
      const cached = key.id && key.remoteJid ? getVivoMessage(key.remoteJid, key.id) : null;
      return cached?.message.message ?? msgStore.get(key.id!)?.message ?? { conversation: "" };
    },
  });
  activeSocket = sock;

  // El emparejamiento emite credenciales nuevas antes de reiniciar el socket.
  // Serializamos el guardado y esperamos su finalización antes de reconectar.
  let pendingCredentialSave = Promise.resolve();
  sock.ev.on("creds.update", () => {
    pendingCredentialSave = pendingCredentialSave
      .then(saveCreds)
      .catch((error) => log.error("No se pudieron guardar las credenciales:", (error as Error).message));
  });

  // ── Conexión ──────────────────────────────────────────────────────────────────
  let lastQr = "";
  sock.ev.on("connection.update", async (update) => {
    if (sock !== activeSocket) return;
    const { connection, lastDisconnect, qr } = update;

    if (qr && !state.creds.registered && qr !== lastQr) {
      lastQr = qr;
      log.warn("Vinculación obligatoria por QR: WhatsApp → Dispositivos vinculados → Vincular un dispositivo.");
      qrcode.generate(qr, { small: true });
    }

    if (connection === "connecting") { log.info("Conectando..."); return; }

    if (connection === "open") {
      sessionRetries = 0;
      const ownerNum = extractOwnerFromJid(sock.user?.id ?? OWNER_NUMBER);
      await printConnectedBanner(ownerNum, settings.prefixEnabled);
      registerAntiDelete(sock, msgStore, settings);

      // (Sin aviso molesto de superOwnerJid en consola)
      return;
    }

    if (connection === "close") {
      await pendingCredentialSave;
      if (sock !== activeSocket) return;
      const code        = (lastDisconnect?.error as { output?: { statusCode?: number } })?.output?.statusCode;
      const isLoggedOut  = code === DisconnectReason.loggedOut;
      const isBadSession = code === DisconnectReason.badSession;
      const isConflict   = code === DisconnectReason.connectionReplaced;

      // WhatsApp está rechazando el emparejamiento en el servidor. Reintentar
      // inmediatamente provoca un 401 con esas credenciales y genera otro QR.
      if (code === 516) {
        log.error("WhatsApp rechazó el vínculo (516). Se detiene la reconexión automática para evitar un ciclo de QR; espera antes de volver a intentar.");
        return;
      }

      if (isLoggedOut || isBadSession) {
        log.warn(`Sesión inválida (${code}). Reconectando...`);
        clearSession();
        if (sessionRetries < config.maxSessionRetries) {
          sessionRetries++;
          scheduleReconnect(3000);
        } else {
          log.error("Reinicia manualmente.");
        }
      } else if (isConflict) {
        log.warn("Bot abierto en otro dispositivo. Cerrando instancia.");
      } else {
        log.warn(`Conexión cerrada (${code}). Reconectando en 3s...`);
        scheduleReconnect(3000);
      }
    }
  });

  // ══════════════════════════════════════════════════════════════════════════════
  //  LISTENER PRINCIPAL
  // ══════════════════════════════════════════════════════════════════════════════
  sock.ev.on("messages.upsert", async ({ messages }) => {
    for (const incoming of messages) {
      if (!incoming?.message) continue;
      rememberVivoMessage(incoming);
      persistVivoMessage(sock, incoming);
    }

    const msg = messages[0];
    if (!msg?.message) return;

    // ── Almacenar para AntiDelete ─────────────────────────────────────────────
    const stanzaId = msg?.key?.id;
    if (stanzaId) {
      msgStore.set(stanzaId, msg);
      if (msgStore.size > config.msgStoreLimit)
        msgStore.delete(msgStore.keys().next().value!);
    }

    const botJid = normalizeBotJid(sock.user?.id ?? "");

    // (El bloque automático de ViewOnce fue removido porque ultra-baileys no retiene la etiqueta en los mensajes entrantes. Todo se maneja vía comando manual .vv)

    // ── BLOQUE 2: Comandos ────────────────────────────────────────────────────
    // Regla: solo responder si...
    //   A) el remitente es el propio bot (fromMe) sin importar si es grupo o privado
    //   B) el remitente es el superOwnerJid sin importar si es grupo o privado
    const senderJid  = getSenderJid(msg);
    const superOwner = isSuperOwner(msg, config.superOwnerJid);
    const fromMe     = msg?.key?.fromMe === true;
    const authorized = superOwner || fromMe;

    if (!authorized) return;

    const body = getTextMessage(msg).trim();
    if (!body)   return;

    // ── Parsing con o sin prefijo ─────────────────────────────────────────────
    let text = "";
    if (settings.prefixEnabled) {
      if (!body.startsWith(config.prefix)) return;
      text = body.slice(config.prefix.length).trim();
    } else {
      text = body.trim();
    }
    if (!text) return;

    const [rawCmd, ...args] = text.split(/\s+/);
    const commandName       = rawCmd?.toLowerCase();
    if (!commandName) return;

    let command = commands.get(commandName);

    // Fallback: Si no lo encuentra, verificar si es un alias dinámico de 'vv'
    if (!command && settings.vvAliases.includes(commandName)) {
      command = commands.get("vv");
    }

    if (!command) return;

    const cooldownMs = command.cooldown ?? config.defaultCooldown;
    if (isOnCooldown(commandName, cooldownMs)) {
      const last = cooldowns.get(commandName)!;
      const rem  = ((cooldownMs - (Date.now() - last)) / 1000).toFixed(1);
      log.warn(`Cooldown "${commandName}": ${rem}s`);
      return;
    }
    setCooldown(commandName);

    const ctx: BotContext = {
      ownerNumber:   extractOwnerFromJid(sock.user?.id ?? OWNER_NUMBER),
      superOwnerJid: config.superOwnerJid,
      botJid,
      settings,
      saveSettings: () => persistSettings(settings),
    };

    queue.enqueue(async () => {
      const pfx = settings.prefixEnabled ? config.prefix : "";
      log.cmd(`${pfx}${commandName}`);
      try {
        await command.run(sock, msg, args, ctx);
      } catch (e) {
        log.error(`${commandName}:`, (e as Error)?.message ?? e);
      }
    });
  });
}

startBot();
