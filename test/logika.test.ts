import { describe, expect, it, test } from "vitest";
import { bacaConfig } from "../src/config.ts";
import { ClaudeExtractor, periksa } from "../src/ekstraktor.ts";
import { bacaNominal, cariNominal } from "../src/nominal.ts";
import { GAJIAN_AWAL } from "../src/gajianAwal.ts";
import { periodeBerjalan, perkiraanGajian } from "../src/periode.ts";
import { buatRingkasan } from "../src/ringkasan.ts";
import { bacaTanggal, dariSerial, keSerial, tanggalWib } from "../src/tanggal.ts";
import { KATEGORI, trx } from "./bantu.ts";

test.each([
  ["10.000", 10000], ["Rp15,000", 15000], ["Rp 10.000,00", 10000], ["10rb", 10000], ["10k", 10000], ["1,5jt", 1500000],
  ["1.5 juta", 1500000], ["2.750jt", 2750000], ["1.500rb", 1500000], ["54.200", 54200], ["2 juta 750 ribu", 2750000],
  ["1jt 500rb", 1500000], ["25", null], ["1 2 3", null], ["abc", null], ["0", null], ["10rb 20rb", null], ["10,5", null],
])("bacaNominal %s", (teks, nilai) => expect(bacaNominal(teks)).toBe(nilai));

test("cariNominal menemukan beberapa nominal dan mengabaikan kata", () => {
  expect(cariNominal("batagor 10rb, parkir 2rb")).toEqual([10000, 2000]);
  expect(cariNominal("beras 6kg 92.000")).toEqual([92000]);
  expect(cariNominal("10.000 buat beli batagor")).toEqual([10000]);
});

describe("tanggal", () => {
  it("memakai WIB di sekitar tengah malam", () => {
    expect(tanggalWib(Date.UTC(2026, 11, 31, 16, 59) / 1000)).toBe("2026-12-31");
    expect(tanggalWib(Date.UTC(2026, 11, 31, 17, 0) / 1000)).toBe("2027-01-01");
  });
  it("cocok dengan nomor seri Google Sheets", () => {
    expect(keSerial("2027-01-01")).toBe(46388);
    expect(dariSerial(46388.9)).toBe("2027-01-01");
  });
  it.each([
    ["kemarin", "2026-12-31"], ["hari ini", "2027-01-01"], ["30", "2026-12-30"], ["31/12", "2026-12-31"],
    ["5/1/2027", "2027-01-05"], ["2027-01-03", "2027-01-03"], ["31/2", null], ["2027-02-30", null], ["besok lusa", null],
  ])("bacaTanggal %s", (t, h) => expect(bacaTanggal(t, "2027-01-01")).toBe(h));
});

describe("periksa keluaran AI", () => {
  const satu = (x: object, teks: string) =>
    periksa({ transaksi: [{ deskripsi: "x", jumlah: 10000, kategori: "Food", tanggal: "2027-01-05", sumber_dana: "bulanan", ...x }] }, teks, "2027-01-05", KATEGORI)[0]!;
  it("tanpa peringatan jika nominal tertulis", () => expect(satu({}, "batagor 10rb").peringatan).toEqual([]));
  it("menandai nominal yang tidak tertulis", () => expect(satu({ jumlah: 100000 }, "batagor 10rb").peringatan).toEqual(["cek nominalnya"]));
  it("nominal tak wajar dianggap kosong", () => {
    for (const jumlah of [10, 0, -5000, 10000.5]) expect(satu({ jumlah }, "batagor 10").jumlah).toBeNull();
  });
  it("tanggal rusak diganti hari ini dan ditandai", () => {
    const t = satu({ tanggal: "2027-02-31" }, "10rb");
    expect([t.tanggal, t.peringatan]).toEqual(["2027-01-05", ["cek tanggalnya"]]);
  });
  it("menandai tanggal yang belum lewat", () => expect(satu({ tanggal: "2027-01-06" }, "10rb").peringatan).toHaveLength(1));
  it("menolak kategori asing", () => expect(() => satu({ kategori: "Wedding" }, "10rb")).toThrow());
});

describe("ClaudeExtractor", () => {
  const konteks = { hariIni: "2027-01-06", kategori: KATEGORI, riwayat: async () => [] };
  const palsu = (respons: object) => {
    const kirim: any[] = [];
    const client = { messages: { parse: async (p: object) => (kirim.push(p), respons) } } as any;
    return { ai: new ClaudeExtractor(client), kirim };
  };
  it("mengirim kategori, tanggal, dan pesan", async () => {
    const { ai, kirim } = palsu({ stop_reason: "end_turn", parsed_output: { transaksi: [] } });
    expect(await ai.ekstrak("halo", konteks)).toEqual({ temuan: [] });
    expect(kirim[0].model).toBe("claude-haiku-5-5");
    expect(kirim[0].system).toContain("- Food (pengeluaran)");
    expect(kirim[0].messages[0].content).toContain("Rabu, 2027-01-06");
    expect(JSON.stringify(kirim[0].output_config.format)).toContain("Emergency Funds");
  });
  it.each(["refusal", "max_tokens", "schema_enforcement_failed"])("gagal jelas saat %s", async (stop_reason) => {
    const { ai } = palsu({ stop_reason, parsed_output: { transaksi: [] } });
    await expect(ai.ekstrak("x", konteks)).rejects.toThrow(stop_reason);
  });
});

test("ringkasan memisahkan periode, tabungan, dan dana tabungan", () => {
  const teks = buatRingkasan([
    trx({ tipe: "pemasukan", kategori: "Monthly Salary", jumlah: 5_000_000 }),
    trx({ jumlah: 10_000 }), trx({ jumlah: 20_000 }),
    trx({ kategori: "Transportation", jumlah: 50_000 }),
    trx({ tipe: "tabungan", kategori: "Emergency Funds", jumlah: 500_000 }),
    trx({ kategori: "Shopping", jumlah: 3_000_000, sumberDana: "tabungan" }),
    trx({ tanggal: "2026-12-23", kategori: "Laundry", jumlah: 7_000 }), // hari gajian: masuk
    trx({ tanggal: "2027-01-24", kategori: "Laundry", jumlah: 3_000 }), // hari terakhir: masuk
    trx({ tanggal: "2026-12-22", jumlah: 999_999 }),
    trx({ tanggal: "2027-01-25", jumlah: 999_999 }),
  ], { mulai: "2026-12-23", akhir: "2027-01-24" }, [9]);
  expect(teks).toContain("23 Des 2026 – 24 Jan 2027");
  expect(teks).toContain("Masuk: Rp5.000.000");
  expect(teks).toContain("Keluar: Rp90.000");
  expect(teks).toContain("Ditabung: Rp500.000");
  expect(teks).toContain("Selisih: Rp4.410.000");
  expect(teks).toContain("Dibayar dari tabungan: Rp3.000.000");
  expect(teks.indexOf("Transportation")).toBeLessThan(teks.indexOf("Food"));
  expect(teks).not.toContain("999.999");
  expect(teks).toContain("tab Transaksi: 9");
});

describe("periode gajian", () => {
  const daftar = GAJIAN_AWAL.map(([t]) => t);
  it.each([
    ["2027-01-01", "2026-12-23", "2027-01-24"], // hari pertama pemakaian
    ["2027-01-24", "2026-12-23", "2027-01-24"],
    ["2027-01-25", "2027-01-25", "2027-02-24"],
    ["2027-03-24", "2027-03-24", "2027-04-22"], // 25 Maret cuti bersama
    ["2027-04-23", "2027-04-23", "2027-05-24"], // 25 April hari Minggu
    ["2027-12-22", "2027-11-25", "2027-12-22"],
    ["2028-01-10", "2027-12-23", "2028-01-24"], // Januari 2028 belum ada di daftar
  ])("%s", (hari, mulai, akhir) => expect(periodeBerjalan(hari, daftar)).toEqual({ mulai, akhir }));
  it("tidak ada hari yang terlewat atau dobel selama 2027", () => {
    for (let p = periodeBerjalan("2027-01-01", daftar); p.akhir < "2028-01-01"; ) {
      const lanjut = periodeBerjalan(dariSerial(keSerial(p.akhir) + 1), daftar);
      expect(keSerial(lanjut.mulai)).toBe(keSerial(p.akhir) + 1);
      p = lanjut;
    }
  });
  it("perkiraan memajukan akhir pekan", () =>
    expect(["2027-07", "2027-09", "2027-10"].map(perkiraanGajian)).toEqual(["2027-07-23", "2027-09-24", "2027-10-25"]));
  it("daftar awal tidak pernah lewat tanggal 25 atau jatuh di akhir pekan", () => {
    for (const t of daftar) {
      expect(Number(t.slice(8))).toBeLessThanOrEqual(25);
      expect([0, 6]).not.toContain(new Date(t).getUTCDay());
    }
  });
});

test("config menjelaskan isian yang kurang", () => {
  expect(() => bacaConfig({ TELEGRAM_BOT_TOKEN: "" })).toThrow(/TELEGRAM_BOT_TOKEN[\s\S]*SPREADSHEET_ID/);
  const dasar = { TELEGRAM_BOT_TOKEN: "a", SPREADSHEET_ID: "b", ANTHROPIC_API_KEY: "c", ALLOWED_CHAT_ID: "", WEBHOOK_URL: "" };
  expect(bacaConfig(dasar).ALLOWED_CHAT_ID).toBeUndefined();
  expect(bacaConfig({ ...dasar, ALLOWED_CHAT_ID: "-1001" }).ALLOWED_CHAT_ID).toBe(-1001);
  expect(bacaConfig({ TELEGRAM_BOT_TOKEN: "a", SPREADSHEET_ID: "b" }).PAKAI_AI).toBe("tidak");
  expect(() => bacaConfig({ ...dasar, ANTHROPIC_API_KEY: "", PAKAI_AI: "ya" })).toThrow(/ANTHROPIC_API_KEY/);
  expect(() => bacaConfig({ ...dasar, WEBHOOK_URL: "https://x.id" })).toThrow(/WEBHOOK_SECRET/);
});
