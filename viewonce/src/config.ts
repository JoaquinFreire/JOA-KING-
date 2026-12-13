// ╔══════════════════════════════════════════════════════════════╗
// ║              GhostSaver — Config v2.0                       ║
// ║              Edita aquí sin tocar el resto del código        ║
// ╚══════════════════════════════════════════════════════════════╝

import path from "node:path";

const androidCompanion = process.env.WHATSAPP_DEVICE?.trim().toLowerCase() === "android";
const webSessionDir = "./auth_info";
const androidSessionDir = process.env.WHATSAPP_ANDROID_SESSION_PATH?.trim() || "./auth_info_android";

if (androidCompanion && path.resolve(androidSessionDir) === path.resolve(webSessionDir)) {
  throw new Error("WHATSAPP_ANDROID_SESSION_PATH debe ser distinto de ./auth_info para conservar la sesión Web.");
}

const config = {
  superOwnerJid: "",

  // ── Prefijo de comandos ──────────────────────────────────────────────────────
  // Carácter de prefijo (usado cuando prefix está ON)
  prefix: ".",

  // ── Sesión ───────────────────────────────────────────────────────────────────
  sessionDir:   androidCompanion ? androidSessionDir : webSessionDir,
  sessionFile:  "./session.json",
  settingsFile: "./settings.json",

  // Para probar Android: WHATSAPP_DEVICE=android. Es experimental y puede dar 516.
  // Usa una carpeta de sesión separada de Web para no mezclar identidades.
  androidCompanion,

  // ── Comandos ─────────────────────────────────────────────────────────────────
  commandsDir: "./src/commands",

  // ── Anti-ban: cola de mensajes ───────────────────────────────────────────────
  queueDelay: 1200,

  // ── Cooldowns ────────────────────────────────────────────────────────────────
  defaultCooldown: 3000,

  // ── Auto-reload ──────────────────────────────────────────────────────────────
  reloadDebounce: 500,

  // ── Almacenamiento de mensajes para AntiDelete ────────────────────────────────
  msgStoreLimit: 200,

  // ── Reconexión ────────────────────────────────────────────────────────────────
  maxSessionRetries: 3,
} as const;

export default config;
