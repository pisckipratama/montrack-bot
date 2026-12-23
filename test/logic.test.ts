import { describe, expect, it, test } from "vitest";
import { loadConfig } from "../src/config.ts";
import { ClaudeExtractor, validateAiResult } from "../src/extractor.ts";
import { parseAmount, extractAmounts } from "../src/amount.ts";
import { DEFAULT_PAYDAYS } from "../src/defaultPaydays.ts";
import { getCurrentPeriod, estimatePayday } from "../src/period.ts";
import { formatSummary } from "../src/summary.ts";
import { parseDate, fromSerial, toSerial, toWibDate } from "../src/date.ts";
import { CATEGORIES, makeTransaction } from "./helpers.ts";

test.each([
  ["10.000", 10000], ["Rp15,000", 15000], ["Rp 10.000,00", 10000], ["10rb", 10000], ["10k", 10000], ["1,5jt", 1500000],
  ["1.5 juta", 1500000], ["2.750jt", 2750000], ["1.500rb", 1500000], ["54.200", 54200], ["2 juta 750 ribu", 2750000],
  ["1jt 500rb", 1500000], ["25", null], ["1 2 3", null], ["abc", null], ["0", null], ["10rb 20rb", null], ["10,5", null],
])("parseAmount %s", (text, value) => expect(parseAmount(text)).toBe(value));

test("extractAmounts menemukan beberapa nominal dan mengabaikan kata", () => {
  expect(extractAmounts("batagor 10rb, parkir 2rb")).toEqual([10000, 2000]);
  expect(extractAmounts("beras 6kg 92.000")).toEqual([92000]);
  expect(extractAmounts("10.000 buat beli batagor")).toEqual([10000]);
});

describe("tanggal", () => {
  it("memakai WIB di sekitar tengah malam", () => {
    expect(toWibDate(Date.UTC(2026, 11, 31, 16, 59) / 1000)).toBe("2026-12-31");
    expect(toWibDate(Date.UTC(2026, 11, 31, 17, 0) / 1000)).toBe("2027-01-01");
  });
  it("cocok dengan nomor seri Google Sheets", () => {
    expect(toSerial("2027-01-01")).toBe(46388);
    expect(fromSerial(46388.9)).toBe("2027-01-01");
  });
  it.each([
    ["kemarin", "2026-12-31"], ["hari ini", "2027-01-01"], ["30", "2026-12-30"], ["31/12", "2026-12-31"],
    ["5/1/2027", "2027-01-05"], ["2027-01-03", "2027-01-03"], ["31/2", null], ["2027-02-30", null], ["besok lusa", null],
  ])("parseDate %s", (t, h) => expect(parseDate(t, "2027-01-01")).toBe(h));
});

describe("periksa keluaran AI", () => {
  const validateOne = (x: object, text: string) =>
    validateAiResult({ transactions: [{ description: "x", amount: 10000, category: "Food", date: "2027-01-05", fund_source: "bulanan", ...x }] }, text, "2027-01-05", CATEGORIES)[0]!;
  it("tanpa peringatan jika nominal tertulis", () => expect(validateOne({}, "batagor 10rb").warnings).toEqual([]));
  it("menandai nominal yang tidak tertulis", () => expect(validateOne({ amount: 100000 }, "batagor 10rb").warnings).toEqual(["cek nominalnya"]));
  it("nominal tak wajar dianggap kosong", () => {
    for (const amount of [10, 0, -5000, 10000.5]) expect(validateOne({ amount }, "batagor 10").amount).toBeNull();
  });
  it("tanggal rusak diganti hari ini dan ditandai", () => {
    const t = validateOne({ date: "2027-02-31" }, "10rb");
    expect([t.date, t.warnings]).toEqual(["2027-01-05", ["cek tanggalnya"]]);
  });
  it("menandai tanggal yang belum lewat", () => expect(validateOne({ date: "2027-01-06" }, "10rb").warnings).toHaveLength(1));
  it("menolak kategori asing", () => expect(() => validateOne({ category: "Wedding" }, "10rb")).toThrow());
});

describe("ClaudeExtractor", () => {
  const context = { today: "2027-01-06", categories: CATEGORIES, history: async () => [] };
  const createFakeExtractor = (respons: object) => {
    const sent: any[] = [];
    const client = { messages: { parse: async (p: object) => (sent.push(p), respons) } } as any;
    return { ai: new ClaudeExtractor(client), sent };
  };
  it("mengirim kategori, tanggal, dan pesan", async () => {
    const { ai, sent } = createFakeExtractor({ stop_reason: "end_turn", parsed_output: { transactions: [] } });
    expect(await ai.extract("halo", context)).toEqual({ findings: [] });
    expect(sent[0].model).toBe("claude-haiku-5-5");
    expect(sent[0].system).toContain("- Food (pengeluaran)");
    expect(sent[0].messages[0].content).toContain("Rabu, 2027-01-06");
    expect(JSON.stringify(sent[0].output_config.format)).toContain("Emergency Funds");
  });
  it.each(["refusal", "max_tokens", "schema_enforcement_failed"])("gagal jelas saat %s", async (stop_reason) => {
    const { ai } = createFakeExtractor({ stop_reason, parsed_output: { transactions: [] } });
    await expect(ai.extract("x", context)).rejects.toThrow(stop_reason);
  });
});

test("ringkasan memisahkan periode, tabungan, dan dana tabungan", () => {
  const text = formatSummary([
    makeTransaction({ type: "pemasukan", category: "Monthly Salary", amount: 5_000_000 }),
    makeTransaction({ amount: 10_000 }), makeTransaction({ amount: 20_000 }),
    makeTransaction({ category: "Transportation", amount: 50_000 }),
    makeTransaction({ type: "tabungan", category: "Emergency Funds", amount: 500_000 }),
    makeTransaction({ category: "Shopping", amount: 3_000_000, fundSource: "tabungan" }),
    makeTransaction({ date: "2026-12-23", category: "Laundry", amount: 7_000 }), // hari gajian: masuk
    makeTransaction({ date: "2027-01-24", category: "Laundry", amount: 3_000 }), // hari terakhir: masuk
    makeTransaction({ date: "2026-12-22", amount: 999_999 }),
    makeTransaction({ date: "2027-01-25", amount: 999_999 }),
  ], { start: "2026-12-23", end: "2027-01-24" }, [9]);
  expect(text).toContain("23 Des 2026 – 24 Jan 2027");
  expect(text).toContain("Masuk: Rp5.000.000");
  expect(text).toContain("Keluar: Rp90.000");
  expect(text).toContain("Ditabung: Rp500.000");
  expect(text).toContain("Selisih: Rp4.410.000");
  expect(text).toContain("Dibayar dari tabungan: Rp3.000.000");
  expect(text.indexOf("Transportation")).toBeLessThan(text.indexOf("Food"));
  expect(text).not.toContain("999.999");
  expect(text).toContain("tab Transaksi: 9");
});

describe("periode gajian", () => {
  const paydays = DEFAULT_PAYDAYS.map(([t]) => t);
  it.each([
    ["2027-01-01", "2026-12-23", "2027-01-24"], // hari pertama pemakaian
    ["2027-01-24", "2026-12-23", "2027-01-24"],
    ["2027-01-25", "2027-01-25", "2027-02-24"],
    ["2027-03-24", "2027-03-24", "2027-04-22"], // 25 Maret cuti bersama
    ["2027-04-23", "2027-04-23", "2027-05-24"], // 25 April hari Minggu
    ["2027-12-22", "2027-11-25", "2027-12-22"],
    ["2028-01-10", "2027-12-23", "2028-01-24"], // Januari 2028 belum ada di daftar
  ])("%s", (day, start, end) => expect(getCurrentPeriod(day, paydays)).toEqual({ start, end }));
  it("tidak ada hari yang terlewat atau dobel selama 2027", () => {
    for (let p = getCurrentPeriod("2027-01-01", paydays); p.end < "2028-01-01"; ) {
      const next = getCurrentPeriod(fromSerial(toSerial(p.end) + 1), paydays);
      expect(toSerial(next.start)).toBe(toSerial(p.end) + 1);
      p = next;
    }
  });
  it("perkiraan memajukan akhir pekan", () =>
    expect(["2027-07", "2027-09", "2027-10"].map(estimatePayday)).toEqual(["2027-07-23", "2027-09-24", "2027-10-25"]));
  it("daftar awal tidak pernah lewat tanggal 25 atau jatuh di akhir pekan", () => {
    for (const t of paydays) {
      expect(Number(t.slice(8))).toBeLessThanOrEqual(25);
      expect([0, 6]).not.toContain(new Date(t).getUTCDay());
    }
  });
});

test("config menjelaskan isian yang kurang", () => {
  expect(() => loadConfig({ TELEGRAM_BOT_TOKEN: "" })).toThrow(/TELEGRAM_BOT_TOKEN[\s\S]*SPREADSHEET_ID/);
  const baseEnv = { TELEGRAM_BOT_TOKEN: "a", SPREADSHEET_ID: "b", ANTHROPIC_API_KEY: "c", ALLOWED_CHAT_ID: "", WEBHOOK_URL: "" };
  expect(loadConfig(baseEnv).ALLOWED_CHAT_ID).toBeUndefined();
  expect(loadConfig({ ...baseEnv, ALLOWED_CHAT_ID: "-1001" }).ALLOWED_CHAT_ID).toBe(-1001);
  expect(loadConfig({ TELEGRAM_BOT_TOKEN: "a", SPREADSHEET_ID: "b" }).PAKAI_AI).toBe("tidak");
  expect(() => loadConfig({ ...baseEnv, ANTHROPIC_API_KEY: "", PAKAI_AI: "ya" })).toThrow(/ANTHROPIC_API_KEY/);
  expect(() => loadConfig({ ...baseEnv, WEBHOOK_URL: "https://x.id" })).toThrow(/WEBHOOK_SECRET/);
});
