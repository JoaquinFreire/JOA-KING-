// ╔══════════════════════════════════════════════════════════════╗
// ║              GhostSaver — Bot Principal v2.6                ║
// ╚══════════════════════════════════════════════════════════════╝

import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  makeCacheableSignalKeyStore,
  proto,
} from "@whiskeysockets/baileys";
import dns from "node:dns";
import net from "node:net";
import { createInterface } from "node:readline/promises";
import qrcode from "qrcode-terminal";
import type { WAMessage } from "@whiskeysockets/baileys";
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
  clearSession,
  getOwnerNumber,
  loadAuthState,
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

// ─── Identidad de dispositivo ─────────────────────────────────────────────────
// Esta versión de Baileys solo toma browser[0] para `platform`; `device` y
// `osVersion` van hardcodeados a "Desktop" y "0.1" (verificado con
// probe-identity.cjs). WhatsApp muestra browser[1] como dispositivo, así que
// hay que reescribir el userAgent antes de encodear. Es el mismo criterio que
// usa el fork de JOA-KING para mostrar "Android 13".
const ANDROID_OS_VERSION = (process.env.WA_ANDROID_VERSION ?? "13").trim();
const ANDROID_OS_BUILD = (process.env.WA_ANDROID_BUILD ?? "TQ3A.230805.001").trim();
const ANDROID_BROWSER: [string, string, string] = ["Android", "Android", ANDROID_OS_VERSION];

function installAndroidIdentity(): void {
  const clientPayload = (proto as unknown as { ClientPayload?: Record<string, unknown> })
    ?.ClientPayload as (Record<string, any> & { encode?: (...a: any[]) => any; __gsAndroid?: boolean }) | undefined;
  if (!clientPayload || typeof clientPayload.encode !== "function" || clientPayload.__gsAndroid) return;

  const original = clientPayload.encode;
  clientPayload.encode = function (this: unknown, message: any, writer: any) {
    try {
      const ua = message?.userAgent;
      if (ua) {
        ua.platform = 0; // ClientPayload.UserAgent.Platform.ANDROID
        ua.device = "Android";
        ua.osVersion = ANDROID_OS_VERSION;
        ua.osBuildNumber = ANDROID_OS_BUILD;
        ua.releaseChannel = "RELEASE";
      }
      // Un companion Android real no manda webInfo.
      if (message) delete message.webInfo;
    } catch {
      // nunca bloquear el handshake por esto
    }
    return original.call(this, message, writer);
  };

  clientPayload.__gsAndroid = true;
}

installAndroidIdentity();

// ─── Cooldowns ────────────────────────────────────────────────────────────────
const cooldowns = new Map<string, number>();
function isOnCooldown(name: string, ms: number): boolean {
  const last = cooldowns.get(name);
  return last ? Date.now() - last < ms : false;
}
function setCooldown(name: string): void { cooldowns.set(name, Date.now()); }

// Igual que Sweetie Fox: evita esperas/fallos por rutas IPv6 incompletas en VPS.
net.setDefaultAutoSelectFamily(false);
dns.setDefaultResultOrder("ipv4first");

const VERSION_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const FALLBACK_WA_VERSION: [number, number, number] = [2, 3000, 1059530740];
type LinkMethod = "qr" | "code";

let cachedWaVersion: [number, number, number] | undefined;
let lastVersionFetchAt = 0;
let startInProgress = false;
let reconnectTimer: NodeJS.Timeout | undefined;
let stableTimer: NodeJS.Timeout | undefined;
let reconnectAttempts = 0;
let activeSocket: ReturnType<typeof makeWASocket> | undefined;
let authActionRequired = false;
let pairingRequested = false;
let selectedLinkConfig: { linkMethod: LinkMethod; phoneDigits: string } | null = null;

async function promptInteractiveLinkConfig(): Promise<{ linkMethod: LinkMethod; phoneDigits: string }> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log("\nSelecciona el método de vinculación:");
    console.log("  [1] Código QR");
    console.log("  [2] Código de emparejamiento (número de teléfono)");
    const choice = (await rl.question("Opción (1/2) [1]: ")).trim().toLowerCase();

    if (choice === "2" || choice === "code") {
      const rawPhone = await rl.question(
        "Número con código de país (solo dígitos, sin + ni espacios, ej: 573001234567): "
      );
      const phoneDigits = rawPhone.replace(/\D/g, "");
      if (phoneDigits.length >= 8 && phoneDigits.length <= 15) {
        return { linkMethod: "code", phoneDigits };
      }
      log.warn("Número inválido (8-15 dígitos). Degradando a \"qr\".");
    }
    return { linkMethod: "qr", phoneDigits: "" };
  } catch (err) {
    log.warn("No se pudo leer la selección interactiva; usando \"qr\":", (err as Error)?.message ?? err);
    return { linkMethod: "qr", phoneDigits: "" };
  } finally {
    rl.close();
  }
}

async function resolveLinkConfig(registered: boolean): Promise<{ linkMethod: LinkMethod; phoneDigits: string }> {
  if (selectedLinkConfig) return selectedLinkConfig;

  const raw = process.env.WA_LINK_METHOD?.trim().toLowerCase();
  let linkMethod: LinkMethod = "qr";
  let phoneDigits = (process.env.PHONE_NUMBER ?? "").replace(/\D/g, "");

  if (raw === "code") {
    linkMethod = "code";
    if (phoneDigits.length < 8 || phoneDigits.length > 15) {
      log.warn(
        'WA_LINK_METHOD="code" sin PHONE_NUMBER válido (solo dígitos con código de país, sin + ni espacios). Degradando a "qr".'
      );
      linkMethod = "qr";
    }
  } else if (raw === "qr") {
    linkMethod = "qr";
  } else if (raw) {
    log.warn(`WA_LINK_METHOD inválido ("${raw}"); usando "qr" por defecto.`);
  } else if (!registered && process.stdin.isTTY) {
    ({ linkMethod, phoneDigits } = await promptInteractiveLinkConfig());
  } else if (!registered) {
    log.warn('WA_LINK_METHOD no definido en entorno no interactivo; usando "qr" por defecto.');
  }

  if (linkMethod === "code") {
    log.info(`Método de vinculación: code (número ****${phoneDigits.slice(-4)})`);
    log.info("Aviso: en cuentas WhatsApp Business el código suele rebotar (SMB_ANDROID). Si falla, usá QR.");
  } else {
    log.info("Método de vinculación: qr");
  }

  selectedLinkConfig = { linkMethod, phoneDigits };
  return selectedLinkConfig;
}

async function getWaVersion(): Promise<[number, number, number]> {
  if (cachedWaVersion && Date.now() - lastVersionFetchAt < VERSION_CACHE_TTL_MS) {
    return cachedWaVersion;
  }

  try {
    const latest = await fetchLatestWaWebVersion();
    if (Array.isArray(latest?.version) && latest.version.length >= 3) {
      cachedWaVersion = latest.version as [number, number, number];
      lastVersionFetchAt = Date.now();
      return cachedWaVersion;
    }
  } catch (error) {
    log.warn("Consulta directa de versión no disponible:", (error as Error)?.message ?? error);
  }

  try {
    const result = await fetchLatestBaileysVersion();
    if (Array.isArray(result.version) && result.version.length >= 3) {
      cachedWaVersion = result.version as [number, number, number];
      lastVersionFetchAt = Date.now();
      return cachedWaVersion;
    }
  } catch (error) {
    log.warn("No se pudo consultar la versión de Baileys:", (error as Error).message);
  }

  return cachedWaVersion ?? FALLBACK_WA_VERSION;
}

function scheduleReconnect(reason: string, immediate = false): void {
  if (authActionRequired || reconnectTimer) return;
  reconnectAttempts++;
  const capMs = 60_000;
  const exponentialMs = Math.min(capMs, 2_000 * 2 ** Math.min(reconnectAttempts - 1, 5));
  const delayMs = immediate ? 1_000 : Math.round(exponentialMs * (0.75 + Math.random() * 0.5));
  log.warn(`Reintento ${reconnectAttempts} en ${delayMs}ms (${reason}).`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = undefined;
    void startBot();
  }, delayMs);
}

// ─── Bot principal ────────────────────────────────────────────────────────────
async function startBot(): Promise<void> {
  if (startInProgress || activeSocket || authActionRequired) return;
  startInProgress = true;
  try {
    const OWNER_NUMBER = await getOwnerNumber();

    let state: Awaited<ReturnType<typeof loadAuthState>>["state"];
    let saveCreds: Awaited<ReturnType<typeof loadAuthState>>["saveCreds"];

    try {
      ({ state, saveCreds } = await loadAuthState());
    } catch (e) {
      log.error("Sesión corrupta:", (e as Error).message);
      authActionRequired = true;
      log.error("No borraré auth_info automáticamente. Haz una copia y revincula la sesión manualmente.");
      return;
    }

    const registered = Boolean(state.creds.registered);
    const { linkMethod, phoneDigits } = await resolveLinkConfig(registered);

    const settings: BotSettings = initSettings();
    ensureBaseDirs(settings.downloadDir);

    const commands = await loadCommands();
    log.div();
    const cmdNames = [...new Set([...commands.values()].map((c) => c.name))];
    log.ok(`${cmdNames.length} comandos →`, cmdNames.join("  ·  "));
    log.div();
    setupAutoReload(commands);

    const version = await getWaVersion();
    log.info("WA version:", version.join("."));
    log.info("Identidad:", `Android ${ANDROID_OS_VERSION} (payload forzado: platform ANDROID, device Android)`);

    const logger = pino({ level: "silent" });
    (logger as unknown as { child: () => typeof logger }).child = () => logger;

    const msgStore = new Map<string, WAMessage>();
    const queue    = new MessageQueue();

    const sock = makeWASocket({
      version,
      browser: ANDROID_BROWSER,
      logger,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, logger),
      },
      printQRInTerminal: false,
      connectTimeoutMs: 60000,
      defaultQueryTimeoutMs: 45000,
      keepAliveIntervalMs: 30000,
      emitOwnEvents: true,
      retryRequestDelayMs: 250,
      getMessage: async (key) => {
        const cached = key.id && key.remoteJid ? getVivoMessage(key.remoteJid, key.id) : null;
        const stored = key.id ? msgStore.get(key.id) : undefined;
        // undefined (no { conversation: "" }) para que Baileys reintente el placeholder
        return cached?.message.message ?? stored?.message ?? undefined;
      },
    });
    activeSocket = sock;

    sock.ev.on("creds.update", saveCreds);

    if (linkMethod === "code" && !sock.authState.creds.registered && !pairingRequested) {
      pairingRequested = true;
      void (async () => {
        try {
          await new Promise((resolve) => setTimeout(resolve, 2000));
          if (activeSocket !== sock || sock.authState.creds.registered) {
            if (!sock.authState.creds.registered) pairingRequested = false;
            return;
          }
          const rawCode = await sock.requestPairingCode(phoneDigits);
          const formatted = rawCode.match(/.{1,4}/g)?.join("-") ?? rawCode;
          log.ok(`Código de vinculación: ${formatted}`);
          log.info("WhatsApp → Dispositivos vinculados → Vincular un dispositivo → Vincular con el número de teléfono.");
        } catch (err) {
          pairingRequested = false;
          log.error("Error al solicitar código de vinculación:", (err as Error)?.message ?? err);
        }
      })();
    }

    // ── Conexión ──────────────────────────────────────────────────────────────
    let lastQr = "";
    sock.ev.on("connection.update", async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (linkMethod === "qr" && qr && !state.creds.registered && qr !== lastQr) {
        lastQr = qr;
        log.warn("Vinculación obligatoria por QR: WhatsApp → Dispositivos vinculados → Vincular un dispositivo.");
        qrcode.generate(qr, { small: true });
      }

      if (connection === "connecting") { log.info("Conectando..."); return; }

      if (connection === "open") {
        try {
          if (state.creds.account && state.creds.platform !== "android") {
            state.creds.platform = "android";
            await saveCreds();
          }
        } catch (err) {
          log.warn("No se pudo guardar creds.platform:", (err as Error).message);
        }
        if (stableTimer) clearTimeout(stableTimer);
        stableTimer = setTimeout(() => {
          if (activeSocket === sock) reconnectAttempts = 0;
        }, 3 * 60 * 1000);
        const ownerNum = extractOwnerFromJid(sock.user?.id ?? OWNER_NUMBER);
        await printConnectedBanner(ownerNum, settings.prefixEnabled);
        registerAntiDelete(sock, msgStore, settings);
        return;
      }

      if (connection === "close") {
        if (activeSocket !== sock) return;
        activeSocket = undefined;
        if (stableTimer) {
          clearTimeout(stableTimer);
          stableTimer = undefined;
        }
        const code        = (lastDisconnect?.error as { output?: { statusCode?: number } })?.output?.statusCode;
        const disconnectMessage = (lastDisconnect?.error as Error)?.message ?? "sin detalle";
        const streamErrored = /stream errored|connection failure/i.test(disconnectMessage);
        const isLoggedOut  = code === DisconnectReason.loggedOut;
        const isBadSession = code === DisconnectReason.badSession;
        const isConflict   = code === DisconnectReason.connectionReplaced;

        // Antes de registrar, el 401 / Stream Errored deja creds a medio escribir.
        // Reusarlas repite el error en bucle: se limpia la sesión y se reintenta.
        if (!registered && (isLoggedOut || isBadSession || streamErrored || code === 401)) {
          clearSession();
          log.warn(`Handshake rechazado antes de registrar (${code ?? "sin código"}): ${disconnectMessage}. Sesión limpiada, reintento con QR nuevo.`);
          scheduleReconnect("handshake sin registrar", reconnectAttempts < 2);
          return;
        }

        if (isLoggedOut || isBadSession || code === 401) {
          authActionRequired = true;
          log.error(`WhatsApp rechazó la sesión (${code}: ${disconnectMessage}). Credenciales preservadas; respalda auth_info y revincula manualmente.`);
        } else if (isConflict) {
          authActionRequired = true;
          log.error("La sesión está abierta por otra instancia. Detengo la reconexión para evitar que ambos sockets se expulsen; revisa procesos duplicados.");
        } else {
          scheduleReconnect(`cierre ${code ?? "sin código"}: ${disconnectMessage}`, code === DisconnectReason.restartRequired);
        }
      }
    });

    // ══════════════════════════════════════════════════════════════════════════
    //  LISTENER PRINCIPAL
    // ══════════════════════════════════════════════════════════════════════════
    sock.ev.on("messages.upsert", async ({ messages }) => {
      for (const incoming of messages) {
        if (!incoming?.key?.id) continue;

        const stanzaId = incoming.key.id;
        msgStore.set(stanzaId, incoming);
        if (msgStore.size > config.msgStoreLimit) {
          msgStore.delete(msgStore.keys().next().value!);
        }

        if (!incoming.message && incoming.key.isViewOnce) {
          const unavailable = (incoming.messageStubParameters ?? []).includes("view_once_unavailable");
          log.warn(
            unavailable
              ? `ViewOnce NO entregado (view_once_unavailable, id ${stanzaId}). Abrí el mensaje en el teléfono vinculado y reintentá con vv.`
              : `ViewOnce sin contenido (stub ${(incoming.messageStubParameters ?? []).join(",") || "sin detalle"}, id ${stanzaId}).`
          );
          continue;
        }

        if (!incoming.message) continue;
        rememberVivoMessage(incoming);
        persistVivoMessage(sock, incoming);
      }

      const msg = messages[0];
      if (!msg?.message) return;

      const botJid = normalizeBotJid(sock.user?.id ?? "");

      const senderJid  = getSenderJid(msg);
      const superOwner = isSuperOwner(msg, config.superOwnerJid);
      const fromMe     = msg?.key?.fromMe === true;
      const authorized = superOwner || fromMe;

      if (!authorized) return;

      const body = getTextMessage(msg).trim();
      if (!body)   return;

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
  } catch (error) {
    try { activeSocket?.end?.(undefined); } catch { /* socket parcial */ }
    try { activeSocket?.ws?.close(); } catch { /* socket parcial */ }
    activeSocket = undefined;
    log.error("Falló el inicio del socket:", (error as Error)?.message ?? error);
    scheduleReconnect("error al iniciar");
  } finally {
    startInProgress = false;
  }
}

startBot();