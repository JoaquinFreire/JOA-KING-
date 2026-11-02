import { dirname } from "path";
import { fileURLToPath } from "url";
import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import fluent_ffmpeg from "fluent-ffmpeg";
import { fileTypeFromBuffer } from "file-type";
import webp from "node-webpmux";
import fetch from "node-fetch";
const __dirname = dirname(fileURLToPath(import.meta.url));

const normalizeZoom = (value) => {
    const zoom = Number(value);
    return Number.isFinite(zoom) && zoom >= 20 && zoom <= 200 ? zoom / 100 : 1;
};

const makeStickerFilter = (zoom, canvasSize = 512, fps = 15) => {
    const factor = normalizeZoom(zoom);
    const fit = [
        `scale=${canvasSize}:${canvasSize}:force_original_aspect_ratio=decrease`,
        `scale=iw*${factor}:ih*${factor}`,
        `crop=w='min(iw,${canvasSize})':h='min(ih,${canvasSize})':x=(iw-ow)/2:y=(ih-oh)/2`,
        `pad=${canvasSize}:${canvasSize}:(ow-iw)/2:(oh-ih)/2:color=black@0`,
        "setsar=1",
        `fps=${fps}`,
    ].join(",");
    return `${fit},split[a][b];[a]palettegen=reserve_transparent=on:transparency_color=ffffff[p];[b][p]paletteuse`;
};
export { makeStickerFilter };

function sticker6(img, url, packname, author, categories, extra = {}) {
    return new Promise(async (resolve, reject) => {
        if (url) {
            const res = await fetch(url);
            if (res.status !== 200) throw await res.text();
            img = await res.buffer();
        }
        const type = (await fileTypeFromBuffer(img)) || {
            mime: "application/octet-stream",
            ext: "bin",
        };
        if (type.ext == "bin") reject(img);
        const tmp = path.join(__dirname, `../tmp/${+new Date()}.${type.ext}`);
        const out = path.join(tmp + ".webp");
        await fs.promises.writeFile(tmp, img);
        const Fffmpeg = /video/i.test(type.mime)
            ? fluent_ffmpeg(tmp).inputFormat(type.ext)
            : fluent_ffmpeg(tmp).input(tmp);
        Fffmpeg.on("error", function (err) {
            console.error(err);
            fs.promises.unlink(tmp);
            reject(img);
        })
            .on("end", async function () {
                fs.promises.unlink(tmp);
                let resultSticker = await fs.promises.readFile(out);
                
                if (resultSticker.length > 1000000) {
                    resultSticker = await sticker6_compress(img, null, extra);
                }

                resolve(resultSticker);
            })
            .addOutputOptions([
                `-vcodec`,
                `libwebp`,
                `-filter_complex`,
                makeStickerFilter(extra.zoom),
            ])
            .toFormat("webp")
            .save(out);
    });
}

function sticker6_compress(img, url, extra = {}) {
    return new Promise(async (resolve, reject) => {
        if (url) {
            const res = await fetch(url);
            if (res.status !== 200) throw await res.text();
            img = await res.buffer();
        }
        const type = (await fileTypeFromBuffer(img)) || {
            mime: "application/octet-stream",
            ext: "bin",
        };
        if (type.ext == "bin") reject(img);
        const tmp = path.join(__dirname, `../tmp/${+new Date()}.${type.ext}`);
        const out = path.join(tmp + ".webp");
        await fs.promises.writeFile(tmp, img);
        const Fffmpeg = /video/i.test(type.mime)
            ? fluent_ffmpeg(tmp).inputFormat(type.ext)
            : fluent_ffmpeg(tmp).input(tmp);
        Fffmpeg.on("error", function (err) {
            console.error(err);
            fs.promises.unlink(tmp);
            reject(img);
        })
            .on("end", async function () {
                fs.promises.unlink(tmp);
                resolve(await fs.promises.readFile(out));
            })
            .addOutputOptions([
                `-vcodec`,
                `libwebp`,
                `-filter_complex`,
                makeStickerFilter(extra.zoom, 512, 10),
                `-quality`,
                `50`,
                `-compression_level`,
                `6`,
            ])
            .toFormat("webp")
            .save(out);
    });
}

async function sticker5(
    img,
    url,
    packname,
    author,
    categories = [""],
    extra = {},
  ) {
    const { Sticker } = await import("wa-sticker-formatter");

    const buffer = await new Sticker(img ? img : url)
      .setPack(packname)
      .setAuthor(author)
      .setQuality(10)
      .toBuffer();
    return buffer;
  }

async function addExif(
    webpSticker,
    packname,
    author,
    categories = [""],
    extra = {}
) {
    const img = new webp.Image();
    const stickerPackId = crypto.randomBytes(32).toString("hex");
    const json = {
        "sticker-pack-id": stickerPackId,
        "sticker-pack-name": packname,
        "sticker-pack-publisher": author,
        emojis: categories,
        ...extra,
    };
    const exifAttr = Buffer.from([
        0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57,
        0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
    ]);
    const jsonBuffer = Buffer.from(JSON.stringify(json), "utf8");
    const exif = Buffer.concat([exifAttr, jsonBuffer]);
    exif.writeUIntLE(jsonBuffer.length, 14, 4);
    await img.load(webpSticker);
    img.exif = exif;
    return await img.save(null);
}

async function getStickerMetadata(m, conn) {
    const sender = m.sender || m.key?.participant || m.key?.senderPn || "";
    const user = global.db?.data?.users?.[sender] || {};
    let displayName = String(m.pushName || "").trim();
    if (!displayName && sender) {
        try {
            displayName = String(await conn.getName?.(sender) || "").trim();
        } catch (error) {
            console.warn(`[STICKER] No se pudo resolver el nombre de ${sender}:`, error?.message || error);
        }
    }
    displayName ||= sender.split("@")[0] || "Anónimo";
    const defaultPack = String(global.packsticker || "JOA-KING");
    const packname = user.text1 || (
        /Usuario:\s*[^\r\n]*/i.test(defaultPack)
            ? defaultPack.replace(/(Usuario:\s*)[^\r\n]*/i, (_match, prefix) => `${prefix}${displayName}`)
            : `${defaultPack}\nUsuario: ${displayName}`
    );
    const author = user.text2 || global.packsticker2 || global.dev || "JOA-KING";
    return { packname, author };
}

async function sticker(img, url, ...args) {
    let lastError;
    let stiker;
    for (const func of [
        global.support.ffmpeg && sticker6, sticker5
    ].filter((f) => f)) {
        try {
            console.log(`En sticker.js metodo en ejecucion: ${func.name}`);
            stiker = await func(img, url, ...args);
            if (stiker.includes("html")) continue;
            if (stiker.includes("WEBP")) {
                try {
                    return await addExif(stiker, ...args);
                } catch (e) {
                    console.error(e);
                    return stiker;
                }
            }
            throw stiker.toString();
        } catch (err) {
            lastError = err;
            continue;
        }
    }
    console.error(lastError);
    return lastError;
}

const support = {
    ffmpeg: true,
    ffprobe: true,
    ffmpegWebp: true,
    convert: true,
    magick: false,
    gm: false,
    find: false,
};

export { sticker, sticker6, addExif, getStickerMetadata, support };