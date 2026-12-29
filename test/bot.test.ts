import { beforeEach, expect, test, vi } from "vitest";
import { createBot } from "../src/bot.ts";
import type { Finding } from "../src/extractor.ts";
import { CATEGORIES, categoryByName, InMemoryStorage, makeBudgetItem } from "./helpers.ts";

const GROUP_ID = -100;
const NOW_SECONDS = Date.UTC(2027, 0, 6, 3) / 1000;
const BOT = { id: 99, is_bot: true, first_name: "Bot", username: "uji_bot" } as any;
let store: InMemoryStorage;
let sent: { method: string; p: any }[];
let aiFindings: Finding[];
let aiInputs: string[];
let isUncertain: boolean;
let bot: ReturnType<typeof createBot>;
let sequence = 0;

const makeFinding = (x: Partial<Finding> = {}): Finding =>
  ({ description: "beli batagor", amount: 10000, category: categoryByName("Food"), date: "2027-01-06", fundSource: "bulanan", warnings: [], ...x });
const makeMessage = (text: string, x: object = {}) => ({
  message_id: ++sequence, date: NOW_SECONDS, chat: { id: GROUP_ID, type: "supergroup", title: "G" },
  from: { id: 1, is_bot: false, first_name: "Ani" }, text,
  ...(text.startsWith("/") ? { entities: [{ type: "bot_command", offset: 0, length: text.length }] } : {}), ...x,
});
const chat = (text: string, x: object = {}) => bot.handleUpdate({ update_id: ++sequence, message: makeMessage(text, x) } as any);
const replyToBot = (repliedText: string, text: string) => chat(text, { reply_to_message: makeMessage(repliedText, { from: BOT }) });
const pressButton = (data: string) => bot.handleUpdate({
  update_id: ++sequence,
  callback_query: { id: "c", chat_instance: "i", data, from: { id: 1, is_bot: false, first_name: "Ani" }, message: makeMessage("kartu", { from: BOT }) },
} as any);
const sentTexts = () => sent.filter((k) => k.method === "sendMessage").map((k) => k.p.text as string);
const lastButtons = () => sent.findLast((k) => k.p.reply_markup?.inline_keyboard)!.p.reply_markup.inline_keyboard.flat() as { text: string; callback_data: string }[];

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  store = new InMemoryStorage();
  sent = []; aiInputs = []; isUncertain = false; aiFindings = [makeFinding()];
  bot = createBot({
    token: "1:a", allowedChatId: GROUP_ID, storage: store, botInfo: BOT,
    extractor: { extract: async (t) => (aiInputs.push(t), { findings: aiFindings, isUncertain }) },
  });
  bot.api.config.use(async (_prev, method, p) => (sent.push({ method, p }), { ok: true, result: true } as any));
});

test("mencatat dan membalas dengan tombol", async () => {
  await chat("10.000 buat beli batagor");
  expect(store.transactions).toMatchObject([{ amount: 10000, type: "pengeluaran", category: "Food", recordedBy: "Ani", date: "2027-01-06" }]);
  expect(sentTexts()[0]).toContain("Rp10.000 · Food");
  expect(lastButtons().map((t) => t.text)).toEqual(["✏️ Ubah", "💳 Sumber", "🗑 Hapus"]);
});

test("beberapa transaksi menjadi beberapa baris dengan id berbeda", async () => {
  aiFindings = [makeFinding(), makeFinding({ description: "parkir", amount: 2000, category: categoryByName("Transportation") })];
  await chat("batagor 10rb, parkir 2rb");
  expect(new Set(store.transactions.map((t) => t.id)).size).toBe(2);
  expect(sentTexts()).toHaveLength(2);
});

test("obrolan biasa tidak dibalas", async () => {
  aiFindings = [];
  await chat("nanti makan di mana?");
  expect(store.transactions).toHaveLength(0);
  expect(sent).toHaveLength(0);
});

test("chat lain diabaikan, kecuali /id", async () => {
  const outsideChat = { chat: { id: 5, type: "private", first_name: "X" } };
  await chat("beli batagor 10rb", outsideChat);
  await chat("/ringkasan", outsideChat);
  expect([aiInputs, sent]).toEqual([[], []]);
  await chat("/id", outsideChat);
  expect(sentTexts()).toEqual(["ID chat ini: 5"]);
});

test("pesan yang dikirim ulang Telegram tidak dicatat dua kali", async () => {
  const u = { update_id: 1, message: makeMessage("batagor 10rb") } as any;
  await bot.handleUpdate(u);
  await bot.handleUpdate(u);
  await Promise.all([bot.handleUpdate(u), bot.handleUpdate(u)]);
  expect(store.transactions).toHaveLength(1);
});

test("nominal kosong ditanyakan, lalu dicatat dari balasan", async () => {
  aiFindings = [makeFinding({ description: "beli buah", amount: null, date: "2027-01-05" })];
  await chat("kemarin beli buah");
  expect(store.transactions).toHaveLength(0);
  const question = sentTexts()[0]!;
  aiFindings = [makeFinding({ description: "beli buah", amount: 25000, date: "2027-01-05" })];
  await replyToBot(question, "25rb");
  expect(aiInputs.at(-1)).toBe("catat beli buah Rp25000 tanggal 2027-01-05");
  expect(store.transactions).toMatchObject([{ amount: 25000, date: "2027-01-05" }]);
  await replyToBot(question, "lupa");
  expect(sentTexts().at(-1)).toContain("tidak terbaca");
});

test("kegagalan menyimpan diberitahukan", async () => {
  store.failOnAdd = true;
  await chat("batagor 10rb");
  expect(sentTexts()).toEqual([expect.stringContaining("belum tercatat")]);
});

test("ubah nominal dan tanggal lewat balasan", async () => {
  await chat("batagor 10rb");
  const id = store.transactions[0]!.id;
  await pressButton(`ubah:${id}`);
  expect(lastButtons().map((t) => t.text)).toContain("Nominal");
  await pressButton(`nominal:${id}`);
  await replyToBot(sentTexts().at(-1)!, "12.500");
  expect(store.transactions[0]!.amount).toBe(12500);
  await pressButton(`tanggal:${id}`);
  await replyToBot(sentTexts().at(-1)!, "kemarin");
  expect(store.transactions[0]!.date).toBe("2027-01-05");
  expect(aiInputs).toHaveLength(1);
});

test("ubah kategori; semua tombol muat 64 byte", async () => {
  await chat("batagor 10rb");
  await pressButton(`pilih:${store.transactions[0]!.id}`);
  const t = lastButtons();
  expect(t).toHaveLength(CATEGORIES.length + 1);
  expect(Math.max(...t.map((x) => Buffer.byteLength(x.callback_data)))).toBeLessThanOrEqual(64);
  await pressButton(t.find((x) => x.text === "Coffee & Hangout")!.callback_data);
  expect(store.transactions[0]!.category).toBe("Coffee & Hangout");
});

test("hapus perlu konfirmasi", async () => {
  await chat("batagor 10rb");
  const id = store.transactions[0]!.id;
  await pressButton(`hapus:${id}`);
  expect(store.transactions).toHaveLength(1);
  await pressButton(`hapusya:${id}`);
  expect(store.transactions).toHaveLength(0);
  await pressButton(`ubah:${id}`);
  expect(sent.at(-1)!.p.text).toContain("sudah tidak ada");
});

test("kategori yang belum pasti langsung ditawari pilihan", async () => {
  aiFindings = [makeFinding({ category: categoryByName("Others"), isCategoryUncertain: true })];
  await chat("beli dkriuk 20rb");
  expect(store.transactions[0]!.category).toBe("Others");
  expect(sentTexts()[0]).toContain("Kategorinya apa?");
  await pressButton(lastButtons().find((x) => x.text === "Food")!.callback_data);
  expect(store.transactions[0]!.category).toBe("Food");
});

test("pesan yang meragukan tidak dicatat, tetapi diberitahukan", async () => {
  aiFindings = []; isUncertain = true;
  await chat("besok beli kulkas 3jt");
  expect(store.transactions).toHaveLength(0);
  expect(sentTexts()[0]).toContain("Belum dicatat");
});

test("/ringkasan", async () => {
  await chat("batagor 10rb");
  await chat("/ringkasan");
  expect(sentTexts().at(-1)).toContain("• Food: Rp10.000");
});

test("/transaksi: hari ini, rentang lewat tombol, dan batas 3 bulan", async () => {
  vi.useFakeTimers({ now: NOW_SECONDS * 1000, toFake: ["Date"] });
  try {
    const command = { entities: [{ type: "bot_command", offset: 0, length: 10 }] };
    aiFindings = [makeFinding(), makeFinding({ amount: 20000, date: "2027-01-04" })];
    await chat("a");
    await chat("/transaksi");
    expect(sentTexts().at(-1)).toContain("Jumlah: 1 transaksi");
    expect(lastButtons().map((x) => x.text)).toEqual(["Hari ini", "3 hari", "7 hari", "30 hari", "3 bulan"]);
    await pressButton(lastButtons()[1]!.callback_data);
    expect(sent.findLast((k) => k.method === "editMessageText")!.p.text).toContain("Jumlah: 2 transaksi");
    await chat("/transaksi 7 hari", command);
    expect(sentTexts().at(-1)).toContain("Transaksi 7 hari terakhir\n31 Des 2026 – 6 Jan 2027");
    await chat("/transaksi 4-5", command);
    expect(sentTexts().at(-1)).toContain("Transaksi 4 Jan 2027 – 5 Jan 2027 (2 hari)\n\nJumlah: 1 transaksi");
    await chat("/transaksi 4 bulan", command);
    expect(sentTexts().at(-1)).toContain("maksimal 3 bulan");
    await chat("/transaksi xyz", command);
    expect(sentTexts().at(-1)).toContain("tidak terbaca");
    expect(store.transactions).toHaveLength(2);

    aiFindings = [makeFinding({ description: "kopi", amount: 30000, category: categoryByName("Coffee & Hangout"), date: "2027-01-05" })];
    await chat("b");
    await chat("/transaksi coffee & hangout 5 januari", command);
    expect(sentTexts().at(-1)).toContain("Transaksi Coffee & Hangout 5 Jan 2027\n\nJumlah: 1 transaksi");
    expect(sentTexts().at(-1)).toContain("• Rp30.000 · kopi");
    expect(Math.max(...lastButtons().map((x) => Buffer.byteLength(x.callback_data)))).toBeLessThanOrEqual(64);
    // Tombol rentang tetap di anggaran yang sama.
    await pressButton(lastButtons()[2]!.callback_data);
    expect(sent.findLast((k) => k.method === "editMessageText")!.p.text).toContain("Transaksi Coffee & Hangout 7 hari terakhir");
    await chat("/transaksi 7 hari", command);
    expect(sentTexts().at(-1)).toContain("Jumlah: 3 transaksi");
    await chat("/transaksi food xyz", command);
    expect(sentTexts().at(-1)).toContain("Rentang waktunya tidak terbaca");
  } finally { vi.useRealTimers(); }
});

test("sumber dana dipilih lewat tombol dan muncul di ringkasan", async () => {
  await chat("batagor 10rb");
  await pressButton(`sumber:${store.transactions[0]!.id}`);
  const t = lastButtons();
  expect(Math.max(...t.map((x) => Buffer.byteLength(x.callback_data)))).toBeLessThanOrEqual(64);
  await pressButton(t.find((x) => x.text === "BNI")!.callback_data);
  expect(store.transactions[0]!.account).toBe("BNI");
  expect(sent.findLast((k) => k.method === "editMessageText")!.p.text).toContain("Dari BNI");
  await chat("/ringkasan");
  expect(sentTexts().at(-1)).toContain("Pengeluaran per sumber dana:\n• BNI: Rp10.000");
});

test("anggaran: diatur, sisanya muncul, dan peringatan hanya sekali", async () => {
  await chat("/anggaran food 100rb", { entities: [{ type: "bot_command", offset: 0, length: 9 }] });
  expect(store.budgetItems).toMatchObject([{ category: "Food", amount: 100000, effectiveFrom: "2026-12-23" }]);
  await chat("a");
  expect(sentTexts().at(-1)).toContain("Sisa Food: Rp90.000 dari Rp100.000");
  aiFindings = [makeFinding({ amount: 75000 }), makeFinding({ amount: 1000 })];
  await chat("b");
  expect(sentTexts().filter((x) => x.includes("sudah terpakai 85%"))).toHaveLength(1);
  expect(sentTexts().at(-1)).not.toContain("terpakai");
  aiFindings = [makeFinding({ amount: 20000 })];
  await chat("c");
  expect(sentTexts().at(-1)).toContain("lewat anggaran Rp6.000\n🚨");
  aiFindings = [makeFinding({ amount: 20000, fundSource: "tabungan" })];
  await chat("d");
  expect(sentTexts().at(-1)).not.toContain("anggaran");
  await chat("/anggaran");
  expect(sentTexts().at(-1)).toContain("🔴 Food: sisa -Rp6.000 (106% terpakai)");
  await chat("/anggaran xyz 5rb", { entities: [{ type: "bot_command", offset: 0, length: 9 }] });
  expect(sentTexts().at(-1)).toContain("tidak terbaca");
});

test("aset dicatat, diperbarui, ditampilkan, dan dihapus", async () => {
  await chat("ada tabungan cash 3jt");
  await chat("tabungan dana ketenangan 5jt di bank BSI");
  await chat("tabungan cash 2,5jt");
  expect(store.transactions).toHaveLength(0);
  expect(sentTexts().at(-1)).toContain("Turun Rp500.000");
  await chat("/aset");
  expect(sentTexts().at(-1)).toContain("Total: Rp7.500.000");
  expect(sentTexts().at(-1)).toContain("• BSI: Rp5.000.000\n• Cash: Rp2.500.000");
  const id = store.assetList[2]!.id;
  await pressButton(`asethapus:${id}`);
  expect(store.assetList).toHaveLength(3);
  await pressButton(`asethapusya:${id}`);
  expect(store.assetList).toHaveLength(2);
  await chat("tabungan nikah 5jt");
  expect(sentTexts().at(-1)).toContain("lokasinya di mana?");
});

test("alokasi: tandai dan batalkan transfer; status kembali kosong di periode berikutnya", async () => {
  vi.useFakeTimers({ now: NOW_SECONDS * 1000, toFake: ["Date"] });
  try {
    store.budgetItems = [
      makeBudgetItem({ category: "Entertainment", item: "vidio", amount: 50000, recipient: "A", rowNumber: 2 }),
      makeBudgetItem({ category: "Entertainment", item: "netflix", amount: 40000, recipient: "B", pocket: "Hiburan", rowNumber: 3 }),
    ];
    await chat("/alokasi");
    expect(sentTexts().at(-1)).toContain("Sudah ditransfer: Rp0 dari Rp90.000");
    expect(sentTexts().at(-1)).toContain("⬜ netflix: Rp40.000 · Hiburan");
    const t = lastButtons();
    expect(Math.max(...t.map((x) => Buffer.byteLength(x.callback_data)))).toBeLessThanOrEqual(64);
    await pressButton(t[1]!.callback_data);
    expect(store.budgetItems.map((p) => p.transfer)).toEqual([null, "2027-01-06"]);
    expect(lastButtons().map((x) => x.text)).toEqual(["⬜ vidio", "✅ netflix"]);
    vi.setSystemTime(Date.UTC(2027, 0, 26));
    await chat("/alokasi", { date: Date.UTC(2027, 0, 26) / 1000 });
    expect(sentTexts().at(-1)).toContain("Rp0 dari");
    vi.setSystemTime(NOW_SECONDS * 1000);
    await pressButton(t[1]!.callback_data);
    expect(store.budgetItems[1]!.transfer).toBeNull();
    store.budgetItems[1]!.item = "lain";
    await pressButton(t[1]!.callback_data);
    expect(sent.at(-1)!.p.text).toContain("sudah berubah");
  } finally { vi.useRealTimers(); }
});

test("/transaksi memuat anggaran yang diset dan sisanya untuk satu periode penuh", async () => {
  const command = { entities: [{ type: "bot_command", offset: 0, length: 10 }] };
  store.budgetItems = [makeBudgetItem({ amount: 100_000 }), makeBudgetItem({ category: "Laundry", amount: 50_000 }), makeBudgetItem({ category: "Emergency Funds", amount: 500_000 })];
  aiFindings = [
    makeFinding({ amount: 30_000 }), makeFinding({ amount: 20_000, date: "2027-01-02" }), makeFinding({ amount: 70_000, fundSource: "tabungan" }),
    makeFinding({ amount: 200_000, category: categoryByName("Emergency Funds") }),
  ];
  await chat("a");
  await chat("/transaksi food", command);
  // Terpakai mencakup tanggal 2, walaupun yang dilihat hanya hari ini; yang dibayar dari tabungan tidak memotong.
  expect(sentTexts().at(-1)).toMatch(/Anggaran Food \(.+\)\nDiset: Rp100\.000\nTerpakai: Rp50\.000 \(50%\)\nSisa: Rp50\.000\n\nRincian:/u);
  await chat("/transaksi");
  expect(sentTexts().at(-1)).toMatch(/Anggaran total .+\nDiset: Rp150\.000\nTerpakai: Rp50\.000 \(33%\)\nSisa: Rp100\.000$/u);
  await chat("/transaksi emergency", command);
  expect(sentTexts().at(-1)).toMatch(/Target Emergency Funds .+\nDiset: Rp500\.000\nTerkumpul: Rp200\.000\nKurang: Rp300\.000/u);
  await chat("/transaksi laundry", command);
  expect(sentTexts().at(-1)).toMatch(/Belum ada transaksi Laundry[^]+Sisa: Rp50\.000$/u);
  await chat("/transaksi travel", command);
  expect(sentTexts().at(-1)).toContain("Anggaran Travel belum diisi");
  await chat("/transaksi freelance", command);
  expect(sentTexts().at(-1)).not.toContain("Anggaran");
  store.budgetItems[0]!.amount = 40_000;
  await chat("/transaksi food", command);
  expect(sentTexts().at(-1)).toContain("🚨 Lewat anggaran: Rp10.000");
  store.getBudgetItems = async () => { throw new Error("tab Anggaran rusak"); };
  await chat("/transaksi food", command);
  expect(sentTexts().at(-1)).toMatch(/Jumlah: 2 transaksi[^]+Info anggaran belum bisa dihitung/u);
});

test("/transaksi per sumber dana, dan tombolnya tetap di sumber dana yang sama", async () => {
  vi.useFakeTimers({ now: NOW_SECONDS * 1000, toFake: ["Date"] });
  try {
    const command = { entities: [{ type: "bot_command", offset: 0, length: 10 }] };
    aiFindings = [makeFinding({ account: "Cash" }), makeFinding({ account: "Cash", amount: 5_000, date: "2027-01-04" }), makeFinding({ account: "SuperBank", amount: 70_000 })];
    await chat("a");
    await chat("/transaksi cash 6 januari", command);
    expect(sentTexts().at(-1)).toMatch(/Transaksi lewat Cash hari ini[^]+Total: Rp10\.000\n\nRincian:\n• Rp10\.000 · beli batagor · Food$/u);
    expect(sentTexts().at(-1)).not.toContain("Anggaran");
    expect(Math.max(...lastButtons().map((x) => Buffer.byteLength(x.callback_data)))).toBeLessThanOrEqual(64);
    await pressButton(lastButtons()[2]!.callback_data);
    expect(sent.findLast((k) => k.method === "editMessageText")!.p.text).toMatch(/lewat Cash 7 hari terakhir[^]+Jumlah: 2 transaksi/u);
    await chat("/transaksi super bank", command);
    expect(sentTexts().at(-1)).toContain("Total: Rp70.000");
    await chat("/transaksi xyz", command);
    expect(sentTexts().at(-1)).toContain("Sumber dana: BNI, Mandiri, Jago");
  } finally { vi.useRealTimers(); }
});
