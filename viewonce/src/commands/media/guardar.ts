import fs from "fs";
import path from "path";
import { downloadMediaMessage, normalizeMessageContent } from "@whiskeysockets/baileys";
import type { WASocket, WAMessage } from "@whiskeysockets/baileys";
import type { BotContext, Command } from "../../types/index.js";
import { getQuotedInfo, findAnyMedia, findViewOnceMedia, resolveSenderNumber } from "../../utils/media.js";
import { generatePremiumName, getMediaFolder } from "../../utils/paths.js";
import log from "../../logger.js";

const command: Command = {
  name: "guardar",
  aliases: ["savephoto", "foto"],
  cooldown: 1000,

  async run(sock: WASocket, msg: WAMessage, _args: string[], ctx: BotContext): Promise<void> {
    const quoted = getQuotedInfo(msg);
    if (!quoted) {
      log.warn("[guardar] Respondé a una foto normal con guardar.");
      return;
    }

    const normalized = normalizeMessageContent(quoted.quotedMessage) as Record<string, unknown> | null;
    if (!normalized || findViewOnceMedia(quoted.quotedMessage) || findViewOnceMedia(normalized)) {
      log.warn("[guardar] Solo guarda fotos normales, no contenido de una sola vista.");
      return;
    }

    const media = findAnyMedia(normalized);
    if (!media || media.type !== "image") {
      log.warn("[guardar] El mensaje citado no contiene una foto normal.");
      return;
    }

    const context = (msg.message?.extendedTextMessage as {
      contextInfo?: { participant?: string };
    } | undefined)?.contextInfo;
    const senderNumber = await resolveSenderNumber(
      sock,
      [quoted.key.participant, context?.participant, quoted.key.remoteJid],
      msg.key.remoteJid ?? ""
    );
    const senderJid = senderNumber ? `${senderNumber}@s.whatsapp.net` : "desconocido@s.whatsapp.net";

    try {
      const fakeMessage = {
        key: quoted.key,
        message: quoted.quotedMessage,
      } as WAMessage;
      const buffer = await downloadMediaMessage(
        fakeMessage,
        "buffer",
        {},
        { logger: log as any, reuploadRequest: sock.updateMediaMessage }
      ) as Buffer;

      if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        log.warn("[guardar] La descarga de la foto llegó vacía.");
        return;
      }

      const folder = getMediaFolder(senderJid, "image", ctx.settings.downloadDir);
      const fileName = generatePremiumName(folder, "image");
      const filePath = path.join(folder, fileName);
      fs.writeFileSync(filePath, buffer);
      await sock.sendMessage(ctx.botJid, {
        text: `Foto guardada en disco: ${path.relative(process.cwd(), filePath)}`,
      });
    } catch (error) {
      log.error("[guardar] No se pudo descargar o escribir la foto:", (error as Error).message);
    }
  },
};

export default command;
