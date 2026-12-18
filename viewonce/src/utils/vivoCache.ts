import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import type { WAMessage, WASocket } from "@whiskeysockets/baileys";

import log from "../logger.js";
import { downloadResilient, hasCred, isDownloadable } from "./viewonceFetch.js";
import { getViewOnceMediaFromMessage } from "./media.js";

const RAM_TTL_MS = 5 * 60 * 1000;
const DISK_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_MEDIA_BYTES = 25 * 1024 * 1024;
const MAX_DISK_BYTES = 512 * 1024 * 1024;
const MAX_RAM_ENTRIES = 500;

const CACHE_DIR = path.join(process.cwd(), ".runtime", "vivo-cache");
const ram = new Map<string, { message: WAMessage; type: string; buffer: Buffer | null; caption?: string; expiresAt: number }>();
const pending = new Map<string, Promise<unknown>>();

const keyOf = (chat: string, id: string) => `${chat}|${id}`;
const hashOf = (key: string) => crypto.createHash("sha256").update(key).digest("hex");
const mediaPath = (key: string) => path.join(CACHE_DIR, `${hashOf(key)}.bin`);
const metaPath = (key: string) => path.join(CACHE_DIR, `${hashOf(key)}.json`);

export function rememberVivoMessage(message: WAMessage): void {
  const chat = message?.key?.remoteJid;
  const id = message?.key?.id;
  if (!chat || !id) return;
  const key = keyOf(chat, id);
  ram.delete(key);
  ram.set(key, { message, type: "", buffer: null, expiresAt: Date.now() + RAM_TTL_MS });
  while (ram.size > MAX_RAM_ENTRIES) ram.delete(ram.keys().next().value!);
}

export function getVivoMessage(chat: string, id: string): { message: WAMessage } | null {
  if (!chat || !id) return null;
  const entry = ram.get(keyOf(chat, id));
  if (entry && entry.expiresAt > Date.now()) return { message: entry.message };
  if (entry) ram.delete(keyOf(chat, id));

  const meta = metaPath(keyOf(chat, id));
  try {
    const stat = fs.statSync(meta);
    if (Date.now() - stat.mtimeMs > DISK_TTL_MS) {
      fs.rmSync(meta, { force: true });
      return null;
    }
    const message = JSON.parse(fs.readFileSync(meta, "utf8")) as WAMessage;
    return { message };
  } catch {
    return null;
  }
}

export async function getCachedVivoEntry(
  chat: string,
  id: string,
): Promise<{ type: string; buffer: Buffer; caption?: string } | null> {
  if (!chat || !id) return null;
  const key = keyOf(chat, id);

  const entry = ram.get(key);
  if (entry?.buffer?.length && entry.expiresAt > Date.now()) {
    return { type: entry.type, buffer: entry.buffer, caption: entry.caption };
  }

  try {
    const stat = await fsp.stat(mediaPath(key));
    if (!stat.size || stat.size > MAX_MEDIA_BYTES || Date.now() - stat.mtimeMs > DISK_TTL_MS) {
      await fsp.rm(mediaPath(key), { force: true });
      return null;
    }
    const buffer = await fsp.readFile(mediaPath(key));
    const meta = JSON.parse(await fsp.readFile(metaPath(key), "utf8").catch(() => "{}"));
    return { type: meta.type ?? "", buffer, caption: meta.caption };
  } catch {
    return null;
  }
}

async function pruneDisk(): Promise<void> {
  const names = await fsp.readdir(CACHE_DIR).catch(() => [] as string[]);
  const entries: { file: string; mtime: number; size: number }[] = [];
  let total = 0;

  for (const name of names) {
    if (!name.endsWith(".bin")) continue;
    const file = path.join(CACHE_DIR, name);
    try {
      const stat = await fsp.stat(file);
      if (Date.now() - stat.mtimeMs > DISK_TTL_MS) {
        await fsp.rm(file, { force: true });
        await fsp.rm(file.replace(/\.bin$/, ".json"), { force: true });
        continue;
      }
      entries.push({ file, mtime: stat.mtimeMs, size: stat.size });
      total += stat.size;
    } catch { /* ignorar */ }
  }

  entries.sort((a, b) => a.mtime - b.mtime);
  for (const entry of entries) {
    if (total <= MAX_DISK_BYTES) break;
    await fsp.rm(entry.file, { force: true });
    await fsp.rm(entry.file.replace(/\.bin$/, ".json"), { force: true });
    total -= entry.size;
  }
}

/**
 * Descarga y persiste el view-once apenas llega, para que vv funcione
 * aunque WhatsApp después no entregue el archivo o el bot se reinicie.
 */
export async function persistVivoMessage(sock: WASocket, message: WAMessage): Promise<void> {
  const chat = message?.key?.remoteJid;
  const id = message?.key?.id;
  if (!chat || !id) return;

  const detected = getViewOnceMediaFromMessage(message);
  if (!detected) return;
  if (!isDownloadable(detected.media) && !hasCred(detected.media?.mediaKey)) return;

  const key = keyOf(chat, id);
  if (pending.has(key)) return;

  const task = (async () => {
    try {
      const buffer = await downloadResilient(sock, message, detected.media, detected.type);
      if (!buffer.length || buffer.length > MAX_MEDIA_BYTES) return;

      const entry = ram.get(key);
      if (entry) {
        entry.type = detected.type;
        entry.buffer = buffer;
        entry.caption = detected.media?.caption;
        entry.expiresAt = Date.now() + RAM_TTL_MS;
      } else {
        ram.set(key, {
          message,
          type: detected.type,
          buffer,
          caption: detected.media?.caption,
          expiresAt: Date.now() + RAM_TTL_MS,
        });
      }

      await fsp.mkdir(CACHE_DIR, { recursive: true, mode: 0o700 });
      await fsp.writeFile(mediaPath(key), buffer, { mode: 0o600 });
      await fsp.writeFile(
        metaPath(key),
        JSON.stringify({ message, type: detected.type, caption: detected.media?.caption ?? "" }),
        { mode: 0o600 },
      );
      await pruneDisk();
      log.ok(`ViewOnce precargado (${buffer.length} bytes, id ${id})`);
    } catch (error) {
      log.warn(`No se pudo precargar ${id}:`, (error as Error)?.message ?? error);
    } finally {
      pending.delete(key);
    }
  })();

  pending.set(key, task);
}