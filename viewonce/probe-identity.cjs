// Diagnóstico: imprime el userAgent exacto que Baileys manda en el handshake.
const fs = require("node:fs");
const b = require("@whiskeysockets/baileys");

const PRESETS = {
  chrome: ["Android", "Chrome", "13"],
  android: ["Android", "Android", "13"],
  android13: ["Android", "Android 13", "13"],
  ubuntu: ["Ubuntu", "Chrome", "22.04.4"],
};

const name = process.argv[2] || "android";
const browser = PRESETS[name];
if (!browser) {
  console.error("Presets:", Object.keys(PRESETS).join(", "));
  process.exit(1);
}

const authDir = "probe-auth";
fs.rmSync(authDir, { recursive: true, force: true });

console.log("PRESET:", name, JSON.stringify(browser));
console.log("PLATFORM ENUM:", JSON.stringify(b.proto.ClientPayload.UserAgent.Platform));

const original = b.proto.ClientPayload.encode;
b.proto.ClientPayload.encode = function (m, w) {
  console.log("--- PAYLOAD ---");
  console.log("userAgent:", JSON.stringify(m.userAgent));
  console.log("webInfo:", JSON.stringify(m.webInfo));
  console.log("passive:", m.passive, "connectType:", m.connectType);
  return original.call(this, m, w);
};

(async () => {
  const { state, saveCreds } = await b.useMultiFileAuthState(authDir);
  const sock = b.makeWASocket({
    browser,
    version: [2, 3000, 1059530740],
    auth: state,
    logger: require("pino")({ level: "silent" }),
  });
  sock.ev.on("creds.update", saveCreds);
  sock.ev.on("connection.update", (u) => {
    if (u.qr) console.log(">>> QR emitido: handshake ACEPTADO");
    if (u.connection === "close") {
      console.log(">>> CLOSE:", u.lastDisconnect?.error?.message, u.lastDisconnect?.error?.output?.statusCode);
      setTimeout(() => process.exit(0), 300);
    }
  });
  setTimeout(() => {
    console.log(">>> 15s sin cierre: handshake OK");
    process.exit(0);
  }, 15000);
})();
const orig = b.proto.ClientPayload.encode;
b.proto.ClientPayload.encode = function (m, w) {
  m.userAgent.platform = 0;
  m.userAgent.device = "Android";
  m.userAgent.osVersion = "13";
  delete m.webInfo;
  console.log("userAgent:", JSON.stringify(m.userAgent), "webInfo:", JSON.stringify(m.webInfo));
  return orig.call(this, m, w);
};