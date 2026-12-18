import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { normalizeMessageContent } from "@whiskeysockets/baileys";
import type { WAMessage, WASocket } from "@whiskeysockets/baileys";

import log from "../logger.js";
import { ensureBaseDirs } from "./paths.js";
import { downloadResilient, isDownloadable } from "./viewonceFetch.js";
import { getCachedVivoEntry } from "./vivoCache.js";
import type { BotContext } from "../types/index.js";
import type { MediaResult, SaveMode } from "../types/index.js";

const MEDIA_TYPES = ["imageMessage", "videoMessage", "audioMessage", "documentMessage", "stickerMessage"] as const;
type MediaType = (typeof MEDIA_TYPES)[number];

const EXT_BY_TYPE: Record<string, string> = {
  imageMessage: "jpg",
  videoMessage: "mp4",
  audioMessage: "ogg",
  documentMessage: "bin",
  stickerMessage: "webp",
};

const SEND_KEY_BY_TYPE: Record<string, string> = {
  imageMessage: "image",
  videoMessage: "video",
  audioMessage: "audio",
  documentMessage: "document",
  stickerMessage: "sticker",
};

// ─── Texto ────────────────────────────────────────────────────────────────────

export function getTextMessage(msg: any): string {
  if (!msg) return "";
  const direct = msg.text ?? msg.body;
  if (typeof direct === "string" && direct.trim()) return direct.trim();

  let content = msg.message ?? msg.msg;
  if (!content) return "";

  for (let depth = 0; depth < 6 && content; depth++) {
    content =
      content.ephemeralMessage?.message ??
      content.viewOnceMessage?.message ??
      content.viewOnceMessageV2?.message ??
      content.viewOnceMessageV2Extension?.message ??
      content.documentWithCaptionMessage?.message ??
      content.editedMessage?.message ??
      content;
    if (content.conversation) return String(content.conversation).trim();
    if (content.extendedTextMessage?.text) return String(content.extendedTextMessage.text).trim();
    if (content.imageMessage?.caption) return String(content.imageMessage.caption).trim();
    if (content.videoMessage?.caption) return String(content.videoMessage.caption).trim();
    if (content.documentMessage?.caption) return String(content.documentMessage.caption).trim();
    if (content.buttonsResponseMessage?.selectedDisplayText) return String(content.buttonsResponseMessage.selectedDisplayText).trim();
    if (content.listResponseMessage?.title) return String(content.listResponseMessage.title).trim();
    if (content.templateButtonReplyMessage?.selectedDisplayText) return String(content.templateButtonReplyMessage.selectedDisplayText).trim();
    break;
  }
  return "";
}

// ─── ViewOnce / media ─────────────────────────────────────────────────────────

export function unwrapViewOnce(input: any): any | null {
  const seen = new Set<any>();
  const visit = (current: any, inheritedViewOnce = false): any | null => {
    if (!current || typeof current !== "object" || seen.has(current)) return null;
    seen.add(current);
    const currentViewOnce = inheritedViewOnce || current.viewOnce === true;

    for (const key of ["viewOnceMessage", "viewOnceMessageV2", "viewOnceMessageV2Extension", "ephemeralMessage"]) {
      const nested = current[key]?.message;
      const result = visit(nested, currentViewOnce || key !== "ephemeralMessage");
      if (result) return result;
    }

    const directType = MEDIA_TYPES.find((candidate) => current[candidate]?.viewOnce === true);
    if (directType) return { [directType]: current[directType] };

    const type = MEDIA_TYPES.find((candidate) => current[candidate]);
    if (type && currentViewOnce) return current;

    for (const value of Object.values(current)) {
      const result = visit(value, currentViewOnce);
      if (result) return result;
    }
    return null;
  };
  return visit(input?.message ?? input?.msg ?? input);
}

export function getViewOnceMediaFromMessage(message: any): { type: MediaType; media: any } | null {
  for (const candidate of [message?.message, message?.msg, message?.vM?.message, message?.mediaMessage, message]) {
    const unwrapped = unwrapViewOnce(candidate);
    if (!unwrapped) continue;
    const type = MEDIA_TYPES.find((t) => unwrapped[t]);
    if (type) return { type, media: unwrapped[type] };
  }
  return null;
}

export function getQuotedInfo(message: any): { quotedMessage: any; key: { id?: string; remoteJid?: string; participant?: string } } | null {
  const context = message?.message?.extendedTextMessage?.contextInfo;
  if (!context?.quotedMessage) return null;
  return {
    quotedMessage: context.quotedMessage,
    key: { id: context.stanzaId, remoteJid: message?.key?.remoteJid, participant: context.participant },
  };
}

export function findAnyMedia(input: any): MediaResult | null {
  const content = normalizeMessageContent(input) as any;
  if (!content) return null;
  const types: Array<[string, MediaResult["type"]]> = [
    ["imageMessage", "image"], ["videoMessage", "video"], ["audioMessage", "audio"],
  ];
  for (const [key, type] of types) if (content[key]) return { type, message: content[key] };
  return null;
}

export function findViewOnceMedia(input: any): MediaResult | null {
  const found = getViewOnceMediaFromMessage(input);
  if (!found) return null;
  const type = found.type.replace("Message", "") as MediaResult["type"];
  return { type, message: found.media };
}

export async function resolveSenderNumber(sock: WASocket, candidates: Array<string | undefined | null>, chatJid = ""): Promise<string> {
  for (const candidate of candidates) {
    if (!candidate || candidate.endsWith("@g.us") || candidate.endsWith("@broadcast")) continue;
    const jid = String(candidate);
    if (/@(?:s\.whatsapp\.net|c\.us)$/.test(jid)) {
      const number = normalizeJidToNumber(jid);
      if (number) return number;
    }
    if (jid.endsWith("@lid")) {
      try {
        const mapped = await (sock as any)?.signalRepository?.lidMapping?.getPNForLID?.(jid);
        const number = normalizeJidToNumber(mapped);
        if (number) return number;
      } catch { /* puede no existir un mapeo local */ }
    }
  }
  if (chatJid.endsWith("@g.us")) {
    try {
      const metadata = await sock.groupMetadata(chatJid);
      for (const candidate of candidates) {
        const participant = metadata.participants.find((entry: any) => entry.lid === candidate || entry.id === candidate);
        const number = normalizeJidToNumber(participant?.phoneNumber ?? participant?.id ?? "");
        if (number) return number;
      }
    } catch { /* metadata del grupo no disponible */ }
  }
  return "";
}

export function getQuotedMediaFromMessage(message: any): { type: MediaType; media: any } | null {
  const content = normalizeMessageContent(message?.message ?? message?.msg ?? message);
  if (!content) return null;
  const type = MEDIA_TYPES.find((candidate) => (content as any)[candidate]);
  return type ? { type, media: (content as any)[type] } : null;
}

export function getViewOnceText(message: any): string {
  const media = getViewOnceMediaFromMessage(message);
  const caption = media?.media?.caption;
  return typeof caption === "string" ? caption.trim() : "";
}

// ─── Identidad ────────────────────────────────────────────────────────────────

export function normalizeJidToNumber(jid?: string | null): string {
  if (!jid) return "";
  const bare = String(jid).split("@")[0].split(":")[0];
  const digits = bare.replace(/\D/g, "");
  return digits.length >= 7 ? digits : "";
}

export function getRealSender(msg: any, sock?: WASocket): string {
  const candidates = [
    msg?.key?.senderPn,
    msg?.key?.participantAlt,
    msg?.key?.participant,
    msg?.sender,
    msg?.key?.remoteJid?.endsWith("@g.us") ? null : msg?.key?.remoteJid,
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    const decoded = (sock as any)?.decodeJid?.(String(candidate).split(":")[0]) ?? candidate;
    const number = normalizeJidToNumber(decoded);
    if (number) return number;
  }
  return "desconocido";
}

// ─── Guardado ─────────────────────────────────────────────────────────────────

async function nextIndex(dir: string): Promise<number> {
  const names = await fsp.readdir(dir).catch(() => [] as string[]);
  let max = 0;
  for (const name of names) {
    const match = name.match(/^GhostSaver_(\d+)\./);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return max + 1;
}

async function saveToDisk(
  baseDir: string,
  type: string,
  buffer: Buffer,
  senderNumber: string,
): Promise<string> {
  const folder = type === "imageMessage" ? "fotos" : type === "videoMessage" ? "videos" : "audios";
  const dir = path.join(baseDir, senderNumber, folder);
  ensureBaseDirs(dir);
  await fsp.mkdir(dir, { recursive: true });

  const index = await nextIndex(dir);
  const file = path.join(dir, `GhostSaver_${String(index).padStart(2, "0")}.${EXT_BY_TYPE[type] ?? "bin"}`);
  await fsp.writeFile(file, buffer);
  return file;
}

async function forwardToBot(sock: WASocket, ctx: BotContext, type: string, buffer: Buffer, caption?: string): Promise<void> {
  const key = SEND_KEY_BY_TYPE[type] ?? "document";
  const payload: Record<string, unknown> = { [key]: buffer };
  if (type === "documentMessage") {
    payload.fileName = `GhostSaver.${EXT_BY_TYPE[type]}`;
    payload.mimetype = "application/octet-stream";
  } else if (type === "audioMessage") {
    payload.mimetype = "audio/ogg; codecs=opus";
    payload.ptt = true;
  }
  if (caption && (type === "imageMessage" || type === "videoMessage")) payload.caption = caption;
  await sock.sendMessage(ctx.botJid, payload as any, {});
}

// ─── Flujo del comando vv ─────────────────────────────────────────────────────

function buildSyntheticMessage(msg: any, quoted: any): WAMessage {
  return {
    key: {
      remoteJid: msg.key.remoteJid,
      fromMe: false,
      id: quoted?.key?.id ?? msg.message?.extendedTextMessage?.contextInfo?.stanzaId ?? "",
      participant: msg.message?.extendedTextMessage?.contextInfo?.participant,
    },
    message: quoted,
    messageTimestamp: msg.messageTimestamp,
    pushName: msg.pushName,
  } as unknown as WAMessage;
}

export async function downloadViewOnceMedia(
  media: any,
  type: string,
  conn: WASocket,
  source: WAMessage,
): Promise<Buffer> {
  return downloadResilient(conn, source, media, type);
}

export const downloadQuotedMedia = downloadViewOnceMedia;

export async function processViewOnce(sock: WASocket, msg: any, ctx: BotContext): Promise<void>;
export async function processViewOnce(
  sock: WASocket,
  source: WAMessage,
  media: MediaResult,
  senderJid: string,
  botJid: string,
  saveMode: SaveMode,
  downloadDir: string,
): Promise<boolean>;
export async function processViewOnce(
  sock: WASocket,
  msg: any,
  ctxOrMedia: BotContext | MediaResult,
  senderJid?: string,
  botJid?: string,
  saveMode?: SaveMode,
  downloadDir?: string,
): Promise<void | boolean> {
  if ("message" in ctxOrMedia && "type" in ctxOrMedia) {
    const media = ctxOrMedia;
    const type = `${media.type}Message`;
    try {
      const buffer = await downloadResilient(sock, msg, media.message, type);
      const number = normalizeJidToNumber(senderJid);
      const ctx: BotContext = {
        ownerNumber: "", superOwnerJid: "", botJid: botJid!,
        settings: { saveMode: saveMode!, antiDelete: false, downloadDir: downloadDir!, vvAliases: [], prefixEnabled: false },
        saveSettings: () => {},
      };
      await deliver(sock, ctx, msg, msg.key?.remoteJid ?? senderJid!, number, type, buffer, (media.message as any)?.caption);
      return true;
    } catch (error) {
      log.error("vv:", (error as Error)?.message ?? error);
      return false;
    }
  }
  const ctx = ctxOrMedia as BotContext;
  const contextInfo = msg.message?.extendedTextMessage?.contextInfo;
  const quoted = contextInfo?.quotedMessage;
  const chat = msg.key.remoteJid!;

  if (!quoted) {
    await sock.sendMessage(chat, { text: "↩️ Respondé al mensaje de una sola vista con *vv*." }, { quoted: msg });
    return;
  }

  const quotedId = contextInfo?.stanzaId ?? "";
  const senderNumber = getRealSender({ ...msg, key: { ...msg.key, participant: contextInfo?.participant } }, sock);

  // 1) Caché de rescate: el mensaje ya lo tenemos guardado de cuando llegó.
  const cached = await getCachedVivoEntry(chat, quotedId);
  if (cached?.buffer?.length) {
    await deliver(sock, ctx, msg, chat, senderNumber, cached.type, cached.buffer, cached.caption);
    return;
  }

  // 2) Descarga normal / con reupload.
  const source = buildSyntheticMessage(msg, quoted);
  const detected = getViewOnceMediaFromMessage(source) ?? getQuotedMediaFromMessage(source);

  if (!detected) {
    await sock.sendMessage(chat, { text: "❌ Ese mensaje no tiene foto, video ni audio recuperable." }, { quoted: msg });
    return;
  }

  if (!isDownloadable(detected.media)) {
    await sock.sendMessage(chat, { text: "⏳ Pidiéndole el archivo al teléfono vinculado..." }, { quoted: msg });
  }

  let buffer: Buffer;
  try {
    buffer = await downloadResilient(sock, source, detected.media, detected.type);
  } catch (error) {
    const reason = (error as Error)?.message ?? "desconocido";
    log.error("vv:", reason);
    if (/view_once_unavailable|mediaKey/i.test(reason)) {
      await sock.sendMessage(chat, {
        text: "⚠️ Ese view-once no se entregó al bot. Abrilo en el teléfono vinculado y reintentá con *vv* en unos segundos.",
      }, { quoted: msg });
      return;
    }
    await sock.sendMessage(chat, { text: "❌ No se pudo descargar el archivo." }, { quoted: msg });
    return;
  }

  await deliver(sock, ctx, msg, chat, senderNumber, detected.type, buffer, detected.media?.caption);
}

async function deliver(
  sock: WASocket,
  ctx: BotContext,
  msg: any,
  chat: string,
  senderNumber: string,
  type: string,
  buffer: Buffer,
  caption?: string,
): Promise<void> {
  const mode = ctx.settings.saveMode;
  const lines: string[] = [];

  if (mode === "storage" || mode === "forward") {
    try {
      const file = await saveToDisk(ctx.settings.downloadDir, type, buffer, senderNumber);
      lines.push(`💾 ${path.basename(file)}`);
    } catch (error) {
      log.error("No se pudo guardar en disco:", (error as Error).message);
      lines.push("⚠️ Falló el guardado en disco");
    }
  }

  if (mode === "forward" || mode === "chat") {
    try {
      await forwardToBot(sock, ctx, type, buffer, caption);
      lines.push("📤 Reenviado a tu chat");
    } catch (error) {
      log.error("No se pudo reenviar:", (error as Error).message);
      lines.push("⚠️ Falló el reenvío");
    }
  }

  await sock.sendMessage(chat, {
    text: [`✅ ViewOnce recuperado de +${senderNumber}`, ...lines].join("\n"),
  }, { quoted: msg });
}
