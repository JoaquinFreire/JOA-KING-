import type { WASocket, WAMessage } from "@whiskeysockets/baileys";
import { normalizeMessageContent } from "@whiskeysockets/baileys";
import type { Command, BotContext } from "../../types/index.js";
import {
  findAnyMedia,
  findViewOnceMedia,
  getQuotedInfo,
  processViewOnce,
  resolveSenderNumber,
} from "../../utils/media.js";
import { getVivoMessage } from "../../utils/vivoCache.js";
import log from "../../logger.js";

const command: Command = {
  name: "vv",
  aliases: ["viewonce", "vo", "ver"],
  cooldown: 0,

  async run(sock: WASocket, msg: WAMessage, _args: string[], ctx: BotContext): Promise<void> {
    const quotedInfo = getQuotedInfo(msg);
    if (!quotedInfo) {
      log.warn("[vv] Respondé al mensaje de una sola vista con vv.");
      return;
    }

    const chatJid = msg.key.remoteJid ?? "";
    const cached = getVivoMessage(chatJid, quotedInfo.key.id ?? "");
    const sourceMessage =
      cached?.message ?? ({ key: quotedInfo.key, message: quotedInfo.quotedMessage } as WAMessage);

    const normalized = normalizeMessageContent(sourceMessage.message) as Record<string, unknown> | null;
    const media =
      findViewOnceMedia(normalized) ??
      findViewOnceMedia(quotedInfo.quotedMessage) ??
      findAnyMedia(normalized) ??
      findAnyMedia(quotedInfo.quotedMessage);

    if (!media) {
      await sock.sendMessage(ctx.botJid, {
        text: "El mensaje citado no tiene foto, video ni audio recuperable.",
      });
      return;
    }

    const quotedContext = (msg.message?.extendedTextMessage as {
      contextInfo?: { participant?: string };
    } | undefined)?.contextInfo;

    const senderNumber = await resolveSenderNumber(
      sock,
      [
        (sourceMessage.key as any).senderPn,
        sourceMessage.key.participantAlt,
        sourceMessage.key.participant,
        quotedContext?.participant,
        chatJid.endsWith("@g.us") ? undefined : sourceMessage.key.remoteJid,
      ],
      chatJid
    );

    const senderJid = senderNumber ? `${senderNumber}@s.whatsapp.net` : "";

    const result = await processViewOnce(
      sock,
      sourceMessage,
      media,
      senderJid,
      ctx.botJid,
      ctx.settings.saveMode,
      ctx.settings.downloadDir
    );

    if (!result) {
      log.warn("[vv] No se pudo procesar el view-once.");
      await sock.sendMessage(ctx.botJid, {
        text: "No pude recuperar ese view-once. Revisá el log para ver el motivo (si es view_once_unavailable, abrilo en el teléfono vinculado y reintentá).",
      });
      return;
    }

    await sock.sendMessage(ctx.botJid, {
      text: typeof result === "string"
        ? `Guardado: ${result}`
        : "ViewOnce recuperado.",
    });
  },
};

export default command;