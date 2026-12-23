import { beforeEach, expect, test, vi } from "vitest";
import { buatBot } from "../src/bot.ts";
import type { Temuan } from "../src/ekstraktor.ts";
import { KATEGORI, kat, MemoriPenyimpanan, pos } from "./bantu.ts";

const GRUP = -100;
const DETIK = Date.UTC(2027, 0, 6, 3) / 1000;
const BOT = { id: 99, is_bot: true, first_name: "Bot", username: "uji_bot" } as any;
let simpan: MemoriPenyimpanan;
let kirim: { method: string; p: any }[];
let hasilAi: Temuan[];
let teksAi: string[];
let ragu: boolean;
let bot: ReturnType<typeof buatBot>;
let no = 0;

const temuan = (x: Partial<Temuan> = {}): Temuan =>
  ({ deskripsi: "beli batagor", jumlah: 10000, kategori: kat("Food"), tanggal: "2027-01-06", sumberDana: "bulanan", peringatan: [], ...x });
const pesan = (text: string, x: object = {}) => ({
  message_id: ++no, date: DETIK, chat: { id: GRUP, type: "supergroup", title: "G" },
  from: { id: 1, is_bot: false, first_name: "Ani" }, text,
  ...(text.startsWith("/") ? { entities: [{ type: "bot_command", offset: 0, length: text.length }] } : {}), ...x,
});
const chat = (text: string, x: object = {}) => bot.handleUpdate({ update_id: ++no, message: pesan(text, x) } as any);
const balasBot = (asal: string, text: string) => chat(text, { reply_to_message: pesan(asal, { from: BOT }) });
const tekan = (data: string) => bot.handleUpdate({
  update_id: ++no,
  callback_query: { id: "c", chat_instance: "i", data, from: { id: 1, is_bot: false, first_name: "Ani" }, message: pesan("kartu", { from: BOT }) },
} as any);
const teks = () => kirim.filter((k) => k.method === "sendMessage").map((k) => k.p.text as string);
const tombolTerakhir = () => kirim.findLast((k) => k.p.reply_markup?.inline_keyboard)!.p.reply_markup.inline_keyboard.flat() as { text: string; callback_data: string }[];

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  simpan = new MemoriPenyimpanan();
  kirim = []; teksAi = []; ragu = false; hasilAi = [temuan()];
  bot = buatBot({
    token: "1:a", allowedChatId: GRUP, penyimpanan: simpan, botInfo: BOT,
    ekstraktor: { ekstrak: async (t) => (teksAi.push(t), { temuan: hasilAi, ragu }) },
  });
  bot.api.config.use(async (_prev, method, p) => (kirim.push({ method, p }), { ok: true, result: true } as any));
});

test("mencatat dan membalas dengan tombol", async () => {
  await chat("10.000 buat beli batagor");
  expect(simpan.isi).toMatchObject([{ jumlah: 10000, tipe: "pengeluaran", kategori: "Food", dicatatOleh: "Ani", tanggal: "2027-01-06" }]);
  expect(teks()[0]).toContain("Rp10.000 · Food");
  expect(tombolTerakhir().map((t) => t.text)).toEqual(["✏️ Ubah", "💳 Sumber", "🗑 Hapus"]);
});

test("beberapa transaksi menjadi beberapa baris dengan id berbeda", async () => {
  hasilAi = [temuan(), temuan({ deskripsi: "parkir", jumlah: 2000, kategori: kat("Transportation") })];
  await chat("batagor 10rb, parkir 2rb");
  expect(new Set(simpan.isi.map((t) => t.id)).size).toBe(2);
  expect(teks()).toHaveLength(2);
});

test("obrolan biasa tidak dibalas", async () => {
  hasilAi = [];
  await chat("nanti makan di mana?");
  expect(simpan.isi).toHaveLength(0);
  expect(kirim).toHaveLength(0);
});

test("chat lain diabaikan, kecuali /id", async () => {
  const luar = { chat: { id: 5, type: "private", first_name: "X" } };
  await chat("beli batagor 10rb", luar);
  await chat("/ringkasan", luar);
  expect([teksAi, kirim]).toEqual([[], []]);
  await chat("/id", luar);
  expect(teks()).toEqual(["ID chat ini: 5"]);
});

test("pesan yang dikirim ulang Telegram tidak dicatat dua kali", async () => {
  const u = { update_id: 1, message: pesan("batagor 10rb") } as any;
  await bot.handleUpdate(u);
  await bot.handleUpdate(u);
  await Promise.all([bot.handleUpdate(u), bot.handleUpdate(u)]);
  expect(simpan.isi).toHaveLength(1);
});

test("nominal kosong ditanyakan, lalu dicatat dari balasan", async () => {
  hasilAi = [temuan({ deskripsi: "beli buah", jumlah: null, tanggal: "2027-01-05" })];
  await chat("kemarin beli buah");
  expect(simpan.isi).toHaveLength(0);
  const tanya = teks()[0]!;
  hasilAi = [temuan({ deskripsi: "beli buah", jumlah: 25000, tanggal: "2027-01-05" })];
  await balasBot(tanya, "25rb");
  expect(teksAi.at(-1)).toBe("catat beli buah Rp25000 tanggal 2027-01-05");
  expect(simpan.isi).toMatchObject([{ jumlah: 25000, tanggal: "2027-01-05" }]);
  await balasBot(tanya, "lupa");
  expect(teks().at(-1)).toContain("tidak terbaca");
});

test("kegagalan menyimpan diberitahukan", async () => {
  simpan.gagalTambah = true;
  await chat("batagor 10rb");
  expect(teks()).toEqual([expect.stringContaining("belum tercatat")]);
});

test("ubah nominal dan tanggal lewat balasan", async () => {
  await chat("batagor 10rb");
  const id = simpan.isi[0]!.id;
  await tekan(`ubah:${id}`);
  expect(tombolTerakhir().map((t) => t.text)).toContain("Nominal");
  await tekan(`nominal:${id}`);
  await balasBot(teks().at(-1)!, "12.500");
  expect(simpan.isi[0]!.jumlah).toBe(12500);
  await tekan(`tanggal:${id}`);
  await balasBot(teks().at(-1)!, "kemarin");
  expect(simpan.isi[0]!.tanggal).toBe("2027-01-05");
  expect(teksAi).toHaveLength(1);
});

test("ubah kategori; semua tombol muat 64 byte", async () => {
  await chat("batagor 10rb");
  await tekan(`pilih:${simpan.isi[0]!.id}`);
  const t = tombolTerakhir();
  expect(t).toHaveLength(KATEGORI.length + 1);
  expect(Math.max(...t.map((x) => Buffer.byteLength(x.callback_data)))).toBeLessThanOrEqual(64);
  await tekan(t.find((x) => x.text === "Coffee & Hangout")!.callback_data);
  expect(simpan.isi[0]!.kategori).toBe("Coffee & Hangout");
});

test("hapus perlu konfirmasi", async () => {
  await chat("batagor 10rb");
  const id = simpan.isi[0]!.id;
  await tekan(`hapus:${id}`);
  expect(simpan.isi).toHaveLength(1);
  await tekan(`hapusya:${id}`);
  expect(simpan.isi).toHaveLength(0);
  await tekan(`ubah:${id}`);
  expect(kirim.at(-1)!.p.text).toContain("sudah tidak ada");
});

test("kategori yang belum pasti langsung ditawari pilihan", async () => {
  hasilAi = [temuan({ kategori: kat("Others"), kategoriBelumPasti: true })];
  await chat("beli dkriuk 20rb");
  expect(simpan.isi[0]!.kategori).toBe("Others");
  expect(teks()[0]).toContain("Kategorinya apa?");
  await tekan(tombolTerakhir().find((x) => x.text === "Food")!.callback_data);
  expect(simpan.isi[0]!.kategori).toBe("Food");
});

test("pesan yang meragukan tidak dicatat, tetapi diberitahukan", async () => {
  hasilAi = []; ragu = true;
  await chat("besok beli kulkas 3jt");
  expect(simpan.isi).toHaveLength(0);
  expect(teks()[0]).toContain("Belum dicatat");
});

test("/ringkasan", async () => {
  await chat("batagor 10rb");
  await chat("/ringkasan");
  expect(teks().at(-1)).toContain("• Food: Rp10.000");
});

test("sumber dana dipilih lewat tombol dan muncul di ringkasan", async () => {
  await chat("batagor 10rb");
  await tekan(`sumber:${simpan.isi[0]!.id}`);
  const t = tombolTerakhir();
  expect(Math.max(...t.map((x) => Buffer.byteLength(x.callback_data)))).toBeLessThanOrEqual(64);
  await tekan(t.find((x) => x.text === "BNI")!.callback_data);
  expect(simpan.isi[0]!.rekening).toBe("BNI");
  expect(kirim.findLast((k) => k.method === "editMessageText")!.p.text).toContain("Dari BNI");
  await chat("/ringkasan");
  expect(teks().at(-1)).toContain("Pengeluaran per sumber dana:\n• BNI: Rp10.000");
});

test("anggaran: diatur, sisanya muncul, dan peringatan hanya sekali", async () => {
  await chat("/anggaran food 100rb", { entities: [{ type: "bot_command", offset: 0, length: 9 }] });
  expect(simpan.pos).toMatchObject([{ kategori: "Food", jumlah: 100000, berlakuMulai: "2026-12-23" }]);
  await chat("a");
  expect(teks().at(-1)).toContain("Sisa Food: Rp90.000 dari Rp100.000");
  hasilAi = [temuan({ jumlah: 75000 }), temuan({ jumlah: 1000 })];
  await chat("b");
  expect(teks().filter((x) => x.includes("sudah terpakai 85%"))).toHaveLength(1);
  expect(teks().at(-1)).not.toContain("terpakai");
  hasilAi = [temuan({ jumlah: 20000 })];
  await chat("c");
  expect(teks().at(-1)).toContain("lewat anggaran Rp6.000\n🚨");
  hasilAi = [temuan({ jumlah: 20000, sumberDana: "tabungan" })];
  await chat("d");
  expect(teks().at(-1)).not.toContain("anggaran");
  await chat("/anggaran");
  expect(teks().at(-1)).toContain("🔴 Food: sisa -Rp6.000 (106% terpakai)");
  await chat("/anggaran xyz 5rb", { entities: [{ type: "bot_command", offset: 0, length: 9 }] });
  expect(teks().at(-1)).toContain("tidak terbaca");
});

test("aset dicatat, diperbarui, ditampilkan, dan dihapus", async () => {
  await chat("ada tabungan cash 3jt");
  await chat("tabungan dana ketenangan 5jt di bank BSI");
  await chat("tabungan cash 2,5jt");
  expect(simpan.isi).toHaveLength(0);
  expect(teks().at(-1)).toContain("Turun Rp500.000");
  await chat("/aset");
  expect(teks().at(-1)).toContain("Total: Rp7.500.000");
  expect(teks().at(-1)).toContain("• BSI: Rp5.000.000\n• Cash: Rp2.500.000");
  const id = simpan.daftarAset[2]!.id;
  await tekan(`asethapus:${id}`);
  expect(simpan.daftarAset).toHaveLength(3);
  await tekan(`asethapusya:${id}`);
  expect(simpan.daftarAset).toHaveLength(2);
  await chat("tabungan nikah 5jt");
  expect(teks().at(-1)).toContain("lokasinya di mana?");
});

test("alokasi: tandai dan batalkan transfer; status kembali kosong di periode berikutnya", async () => {
  vi.useFakeTimers({ now: DETIK * 1000, toFake: ["Date"] });
  try {
    simpan.pos = [
      pos({ kategori: "Entertainment", pos: "vidio", jumlah: 50000, penerima: "A", nomor: 2 }),
      pos({ kategori: "Entertainment", pos: "netflix", jumlah: 40000, penerima: "B", kantong: "Hiburan", nomor: 3 }),
    ];
    await chat("/alokasi");
    expect(teks().at(-1)).toContain("Sudah ditransfer: Rp0 dari Rp90.000");
    expect(teks().at(-1)).toContain("⬜ netflix: Rp40.000 · Hiburan");
    const t = tombolTerakhir();
    expect(Math.max(...t.map((x) => Buffer.byteLength(x.callback_data)))).toBeLessThanOrEqual(64);
    await tekan(t[1]!.callback_data);
    expect(simpan.pos.map((p) => p.transfer)).toEqual([null, "2027-01-06"]);
    expect(tombolTerakhir().map((x) => x.text)).toEqual(["⬜ vidio", "✅ netflix"]);
    vi.setSystemTime(Date.UTC(2027, 0, 26));
    await chat("/alokasi", { date: Date.UTC(2027, 0, 26) / 1000 });
    expect(teks().at(-1)).toContain("Rp0 dari");
    vi.setSystemTime(DETIK * 1000);
    await tekan(t[1]!.callback_data);
    expect(simpan.pos[1]!.transfer).toBeNull();
    simpan.pos[1]!.pos = "lain";
    await tekan(t[1]!.callback_data);
    expect(kirim.at(-1)!.p.text).toContain("sudah berubah");
  } finally { vi.useRealTimers(); }
});
