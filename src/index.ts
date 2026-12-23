import { createServer } from "node:http";
import { webhookCallback } from "grammy";
import { AturanExtractor } from "./aturan.ts";
import { buatBot } from "./bot.ts";
import { bacaConfig } from "./config.ts";
import { ClaudeExtractor } from "./ekstraktor.ts";
import { buatKlienSheets, SheetsPenyimpanan } from "./sheets.ts";

const config = bacaConfig(process.env);
const bot = buatBot({
  token: config.TELEGRAM_BOT_TOKEN,
  allowedChatId: config.ALLOWED_CHAT_ID,
  penyimpanan: new SheetsPenyimpanan(buatKlienSheets(), config.SPREADSHEET_ID),
  ekstraktor: config.PAKAI_AI === "ya" ? new ClaudeExtractor() : new AturanExtractor(),
});

if (config.ALLOWED_CHAT_ID === undefined) {
  console.warn("ALLOWED_CHAT_ID belum diisi. Kirim /id di grup, isi .env, lalu jalankan ulang.");
}
await bot.init();
await bot.api.setMyCommands([
  { command: "ringkasan", description: "Total sejak gajian terakhir" },
  { command: "anggaran", description: "Sisa anggaran per kategori" },
  { command: "alokasi", description: "Pembagian gaji dan status transfer" },
  { command: "aset", description: "Daftar aset per lokasi" },
  { command: "bantuan", description: "Contoh cara mencatat" },
]);

const allowed_updates = ["message", "callback_query"] as const;
if (config.WEBHOOK_URL) {
  const tangani = webhookCallback(bot, "http", {
    secretToken: config.WEBHOOK_SECRET!,
    timeoutMilliseconds: 55_000,
  });
  const server = createServer((req, res) => {
    if (req.method === "POST" && req.url === "/telegram") {
      tangani(req, res).catch((e: unknown) => {
        console.error("Webhook gagal:", e);
        if (!res.headersSent) res.writeHead(500).end();
      });
    } else res.writeHead(req.url === "/" ? 200 : 404).end();
  });
  server.listen(config.PORT, async () => {
    await bot.api.setWebhook(new URL("/telegram", config.WEBHOOK_URL).href, {
      secret_token: config.WEBHOOK_SECRET!,
      allowed_updates,
      max_connections: 5,
    });
    console.log(`Bot @${bot.botInfo.username} aktif lewat webhook di port ${config.PORT}`);
  });
  process.once("SIGTERM", () => server.close());
} else {
  for (const s of ["SIGINT", "SIGTERM"] as const) process.once(s, () => void bot.stop());
  await bot.start({ allowed_updates, onStart: (i) => console.log(`Bot @${i.username} aktif. Tekan Ctrl+C untuk berhenti.`) });
}
