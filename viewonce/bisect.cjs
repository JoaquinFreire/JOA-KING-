// Aísla qué rompe el handshake: opciones del socket y/o parche de identidad.
const fs = require("node:fs");
const b = require("@whiskeysockets/baileys");
const pino = require("pino");

const VERSION = [2, 3000, 1059530740];
let hooked = false;

const originalEncode = b.proto.ClientPayload.encode;
b.proto.ClientPayload.encode = function (m, w) {
  if (hooked && m) {
    try {
      if (m.userAgent) {
        m.userAgent.platform = 0;
        m.userAgent.device = "Android";
        m.userAgent.osVersion = "13";
        m.userAgent.osBuildNumber = "TQ3A.230805.001";
      }
      delete m.webInfo;
    } catch {}
  }
  console.log("   payload:", JSON.stringify(m?.userAgent), "webInfo:", JSON.stringify(m?.webInfo));
  return originalEncode.call(this, m, w);
};

const combos = [
  { name: "A  minimal  sin parche", opts: "min" },
  { name: "B  opciones del bot  sin parche", opts: "bot" },
  { name: "C  minimal  CON parche", opts: "min", hook: true },
  { name: "D  opciones del bot  CON parche", opts: "bot", hook: true },
];

async function run(combo) {
  if (combo.hook) hooked = true;
  const dir = "bisect-auth";
  fs.rmSync(dir, { recursive: true, force: true });

  const { state, saveCreds } = await b.useMultiFileAuthState(dir);
  const logger = pino({ level: "silent" });
  const cfg = { browser: ["Android", "Android", "13"], version: VERSION, logger, printQRInTerminal: false };

  if (combo.opts === "bot") {
    cfg.auth = { creds: state.creds, keys: b.makeCacheableSignalKeyStore(state.keys, logger) };
    cfg.connectTimeoutMs = 60000;
    cfg.defaultQueryTimeoutMs = 45000;
    cfg.keepAliveIntervalMs = 30000;
    cfg.emitOwnEvents = true;
    cfg.retryRequestDelayMs = 250;
    cfg.getMessage = async () => undefined;
  } else {
    cfg.auth = state;
  }

  return new Promise((resolve) => {
    let done = false;
    const finish = (r) => {
      if (done) return;
      done = true;
      try { sock.end(undefined); } catch {}
      resolve(r);
    };
    const sock = b.makeWASocket(cfg);
    sock.ev.on("creds.update", saveCreds);
    sock.ev.on("connection.update", (u) => {
      if (u.qr) console.log("   -> QR emitido");
      if (u.connection === "close") {
        const e = u.lastDisconnect?.error;
        finish(`FALLA ${e?.output?.statusCode ?? "?"} ${e?.message ?? ""}`);
      }
    });
    setTimeout(() => finish("OK (10s sin cierre)"), 10000);
  });
}

(async () => {
  const results = [];
  for (const c of combos) {
    console.log(`\n=== ${c.name} ===`);
    const r = await run(c);
    console.log(`   RESULTADO: ${r}`);
    results.push(`${c.name} -> ${r}`);
    await new Promise((res) => setTimeout(res, 3000));
  }
  console.log("\n===== RESUMEN =====");
  for (const line of results) console.log(line);
  process.exit(0);
})();