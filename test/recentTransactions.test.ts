import { expect, test } from "vitest";
import { formatRecentTransactions, parseDateRange, parseFilterQuery, RANGE_OPTIONS } from "../src/recentTransactions.ts";
import { ACCOUNTS, CATEGORIES, makeTransaction } from "./helpers.ts";

const TODAY = "2027-05-31";

test.each([
  ["", "2027-05-31"], ["hari ini", "2027-05-31"], ["3 hari", "2027-05-29"], ["7hari", "2027-05-25"],
  ["7 hari ke belakang", "2027-05-25"], ["7 Hari terakhir", "2027-05-25"], ["2 minggu", "2027-05-18"], ["seminggu", "2027-05-25"],
  ["1 bulan", "2027-05-01"], ["sebulan", "2027-05-01"], ["3 bulan", "2027-03-01"], ["90 hari", "2027-03-03"],
])("parseDateRange %s", (text, start) => expect(parseDateRange(text, TODAY)).toEqual({ start, end: TODAY }));

test.each(["4 bulan", "120 hari", "14 minggu", "28/12", "1/2 - 5/2"])("parseDateRange menolak lebih dari 3 bulan: %s", (text) => expect(parseDateRange(text, TODAY)).toBe("tooLong"));
test.each(["0", "0 hari", "-3", "xyz", "3 tahun", "3 hari lalu", "9999", "32", "10-0", "10-40", "20/5 - 10/5", "10 12"])("parseDateRange tidak membaca: %s", (text) => expect(parseDateRange(text, TODAY)).toBe("invalid"));
test.each([
  ["28", "2026-11-28", "2026-11-28"], ["tgl 28 saja", "2026-11-28", "2026-11-28"], ["26", "2026-12-26", "2026-12-26"], ["kemarin", "2026-12-25", "2026-12-25"],
  ["3", "2026-12-03", "2026-12-03"], ["28 nov", "2026-11-28", "2026-11-28"], ["28 November 2026", "2026-11-28", "2026-11-28"], ["2026-12-10", "2026-12-10", "2026-12-10"],
  ["10-12", "2026-12-10", "2026-12-12"], ["tgl 10-12", "2026-12-10", "2026-12-12"], ["10 sampai 12", "2026-12-10", "2026-12-12"], ["dari tanggal 10 s/d 12", "2026-12-10", "2026-12-12"],
  ["10-12 nov", "2026-11-10", "2026-11-12"], ["10-12/11", "2026-11-10", "2026-11-12"], ["28-3", "2026-11-28", "2026-12-03"], ["28/11 - 3/12", "2026-11-28", "2026-12-03"],
  ["28 nov - 3 des", "2026-11-28", "2026-12-03"], ["28/11-3", "2026-11-28", "2026-12-03"], ["20/12 - 5/1", "2026-12-20", "2026-12-26"], ["20-31", "2026-12-20", "2026-12-26"],
  ["10 - hari ini", "2026-12-10", "2026-12-26"], ["2026-12-10 - 2026-12-12", "2026-12-10", "2026-12-12"],
])("tanggal tertentu: %s", (text, start, end) => expect(parseDateRange(text, "2026-12-26")).toEqual({ start, end }));

test("tanggal yang belum lewat dan pergantian tahun", () => {
  expect(parseDateRange("28/12/2026", "2026-12-26")).toBe("future");
  expect(parseDateRange("20/12 - 5/1", "2027-01-10")).toEqual({ start: "2026-12-20", end: "2027-01-05" });
  expect(parseDateRange("28", "2027-01-10")).toEqual({ start: "2026-12-28", end: "2026-12-28" });
});

test("judul menyebut tanggalnya bila bukan sampai hari ini", () => {
  const t = [makeTransaction({ date: "2027-01-05" })];
  expect(formatRecentTransactions(t, { start: "2027-01-05", end: "2027-01-05" }, "2027-01-06")).toContain("🧾 Transaksi 5 Jan 2027\n");
  expect(formatRecentTransactions(t, { start: "2027-01-04", end: "2027-01-05" }, "2027-01-06")).toContain("🧾 Transaksi 4 Jan 2027 – 5 Jan 2027 (2 hari)\n");
});

test("semua tombol rentang terbaca", () => {
  for (const label of RANGE_OPTIONS) expect(parseDateRange(label, TODAY)).toBeTypeOf("object");
  expect(parseDateRange("3 bulan", "2027-01-15")).toEqual({ start: "2026-10-16", end: "2027-01-15" });
});

test("jumlah dan rata-rata; dibayar dari tabungan dipisah dan tanggal di luar rentang diabaikan", () => {
  const text = formatRecentTransactions([
    makeTransaction({ date: "2027-01-01", amount: 999_999 }), makeTransaction({ date: "2027-01-04", amount: 10_000 }),
    makeTransaction({ date: "2027-01-06", amount: 25_000 }), makeTransaction({ date: "2027-01-06", amount: 3_000_000, fundSource: "tabungan" }),
    makeTransaction({ date: "2027-01-05", type: "pemasukan", amount: 500_000 }), makeTransaction({ date: "2027-01-07", amount: 999_999 }),
  ], { start: "2027-01-04", end: "2027-01-06" }, "2027-01-06", [9]);
  expect(text).toContain("Jumlah: 4 transaksi");
  expect(text).toContain("🔴 Pengeluaran: 2 transaksi\nTotal: Rp35.000\nRata-rata per transaksi: Rp17.500\nRata-rata per hari: Rp11.667\n");
  expect(text).toContain("💰 Dibayar dari tabungan: 1 transaksi\nTotal: Rp3.000.000\n\n🟢 Pemasukan: 1 transaksi");
  expect(text).not.toContain("Ditabung");
  expect(text).toContain("tab Transaksi: 9");
});

test("rata-rata per hari dihitung sejak catatan pertama", () => {
  const text = formatRecentTransactions([makeTransaction({ date: "2027-01-05", amount: 10_000 }), makeTransaction({ date: "2027-01-06", amount: 30_000 })], { start: "2026-12-31", end: "2027-01-06" }, "2027-01-06");
  expect(text).toContain("Rata-rata per hari: Rp20.000 (dibagi 2 hari, sejak catatan pertama)");
});

test("rentang tanpa transaksi", () => expect(formatRecentTransactions([], { start: TODAY, end: TODAY }, TODAY)).toContain("Belum ada transaksi"));

test.each([
  ["coffee & hangout 25 desember", "Coffee & Hangout", "2026-12-25", "2026-12-25"], ["Coffee dan Hangout 25/12", "Coffee & Hangout", "2026-12-25", "2026-12-25"],
  ["coffee hangout 10-12", "Coffee & Hangout", "2026-12-10", "2026-12-12"], ["coffee 7 hari", "Coffee & Hangout", "2026-12-22", "2026-12-28"],
  ["food", "Food", "2026-12-28", "2026-12-28"], ["food kemarin", "Food", "2026-12-27", "2026-12-27"], ["food di tanggal 25", "Food", "2026-12-25", "2026-12-25"],
  ["food dari 28 nov sampai 3 des", "Food", "2026-11-28", "2026-12-03"], ["7 hari food", "Food", "2026-12-22", "2026-12-28"], ["25 des home loan bill", "Home Loan Bill", "2026-12-25", "2026-12-25"],
])("kategori dan waktu: %s", (text, name, start, end) => {
  const query = parseFilterQuery(text, CATEGORIES, ACCOUNTS, "2026-12-28");
  expect([query?.filter.name, query?.range]).toEqual([name, { start, end }]);
});

test("kategori tanpa waktu yang benar, dan kategori yang tidak dikenal atau ambigu", () => {
  expect(parseFilterQuery("food xyz", CATEGORIES, ACCOUNTS, TODAY)?.range).toBe("invalid");
  expect(parseFilterQuery("food 4 bulan", CATEGORIES, ACCOUNTS, TODAY)?.range).toBe("tooLong");
  for (const text of ["", "xyz", "xyz 7 hari", "c 7 hari", "3 tahun"]) expect(parseFilterQuery(text, CATEGORIES, ACCOUNTS, TODAY)).toBeNull();
});

test("satu kategori: hanya kategori itu yang dihitung dan dirinci, terbaru di atas", () => {
  const all = [
    makeTransaction({ date: "2027-01-04", amount: 5_000 }), makeTransaction({ date: "2027-01-05", amount: 20_000, category: "Coffee & Hangout", description: "kopi" }),
    makeTransaction({ date: "2027-01-06", amount: 40_000, category: "Coffee & Hangout", description: "kafe", fundSource: "tabungan" }),
  ];
  const range = { start: "2027-01-03", end: "2027-01-06" };
  const text = formatRecentTransactions(all, range, "2027-01-06", [], { kind: "category", name: "Coffee & Hangout" });
  expect(text).toContain("🧾 Transaksi Coffee & Hangout 4 hari terakhir");
  expect(text).toContain("Jumlah: 2 transaksi");
  // Pembaginya sejak catatan pertama dari semua kategori, bukan sejak kopi pertama.
  expect(text).toContain("Rata-rata per hari: Rp6.667 (dibagi 3 hari");
  expect(text).toContain("Rincian:\n• 6 Jan 2027 · Rp40.000 · kafe (dari tabungan)\n• 5 Jan 2027 · Rp20.000 · kopi");
  expect(formatRecentTransactions(all, range, "2027-01-06")).not.toContain("Rincian");
  expect(formatRecentTransactions(all, range, "2027-01-06", [], { kind: "category", name: "Laundry" })).toContain("Belum ada transaksi Laundry di rentang ini.");
});

test("rincian yang panjang dibatasi supaya muat di satu pesan Telegram", () => {
  const all = Array.from({ length: 25 }, () => makeTransaction({ description: "x".repeat(500) }));
  const text = formatRecentTransactions(all, { start: "2027-01-05", end: "2027-01-05" }, "2027-01-05", [], { kind: "category", name: "Food" });
  expect(text).toContain("Jumlah: 25 transaksi");
  expect(text).toContain("… dan 5 transaksi yang lebih lama");
  expect(text.length).toBeLessThan(4096);
});

test.each([
  ["jajan 26 des", "Coffee & Hangout", "2026-12-26", "2026-12-26"], ["makan 24-26 des", "Food", "2026-12-24", "2026-12-26"],
  ["belanja 25 des", "Groceries", "2026-12-25", "2026-12-25"], ["Jajan", "Coffee & Hangout", "2026-12-28", "2026-12-28"], ["7 hari belanja", "Groceries", "2026-12-22", "2026-12-28"],
  ["Pegangan Piscki 28 des", "Others", "2026-12-28", "2026-12-28"], ["pegangan piscki", "Others", "2026-12-28", "2026-12-28"],
])("alias kategori: %s", (text, name, start, end) => {
  const categories = CATEGORIES.map((k) => (k.name === "Supplies" ? { ...k, name: "Groceries" } : k));
  const query = parseFilterQuery(text, categories, ACCOUNTS, "2026-12-28");
  expect([query?.filter.name, query?.range]).toEqual([name, { start, end }]);
});

test("alias mengikuti nama bawaan, dan kalah dari kategori dengan nama yang sama", () => {
  expect(parseFilterQuery("belanja", CATEGORIES, ACCOUNTS, TODAY)?.filter.name).toBe("Supplies");
  expect(parseFilterQuery("belanja", [...CATEGORIES, { ...CATEGORIES[0]!, name: "Belanja" }], ACCOUNTS, TODAY)?.filter.name).toBe("Belanja");
});

test.each([
  ["cash 28 desember", "Cash", "2026-12-28", "2026-12-28"], ["28 desember cash", "Cash", "2026-12-28", "2026-12-28"], ["tunai", "Cash", "2026-12-28", "2026-12-28"],
  ["BNI 24-26 des", "BNI", "2026-12-24", "2026-12-26"], ["bank bni kemarin", "BNI", "2026-12-27", "2026-12-27"], ["jago 7 hari", "Jago", "2026-12-22", "2026-12-28"],
  ["Super Bank 25 des", "SuperBank", "2026-12-25", "2026-12-25"], ["superbank 25 des", "SuperBank", "2026-12-25", "2026-12-25"], ["dana", "DANA", "2026-12-28", "2026-12-28"],
  ["cash dari 10 sampai 12", "Cash", "2026-12-10", "2026-12-12"], ["dari gopay 10-12", "GoPay", "2026-12-10", "2026-12-12"],
])("sumber dana dan waktu: %s", (text, name, start, end) =>
  expect(parseFilterQuery(text, CATEGORIES, ACCOUNTS, "2026-12-28")).toEqual({ filter: { kind: "account", name }, range: { start, end } }));

test("nama rekening menang atas singkatan kategori, dan kalah dari nama kategori yang persis", () => {
  const withCategory = (name: string) => [...CATEGORIES, { ...CATEGORIES[0]!, name }];
  expect(parseFilterQuery("cash", withCategory("Cashback"), ACCOUNTS, TODAY)?.filter.kind).toBe("account");
  expect(parseFilterQuery("cash", withCategory("Cash"), ACCOUNTS, TODAY)?.filter.kind).toBe("category");
});

test("satu sumber dana: rinciannya menyebut kategori dan jenis selain pengeluaran", () => {
  const all = [
    makeTransaction({ amount: 10_000, account: "Cash", createdAt: 3 }), makeTransaction({ amount: 50_000, account: "BNI" }), makeTransaction({ amount: 7_000 }),
    makeTransaction({ amount: 90_000, account: "cash", type: "pemasukan", category: "Freelance", description: "proyek", createdAt: 2 }),
  ];
  const text = formatRecentTransactions(all, { start: "2027-01-05", end: "2027-01-05" }, "2027-01-06", [], { kind: "account", name: "Cash" });
  expect(text).toContain("🧾 Transaksi lewat Cash 5 Jan 2027\n\nJumlah: 2 transaksi\n\n🔴 Pengeluaran: 1 transaksi\nTotal: Rp10.000\n\n🟢 Pemasukan: 1 transaksi");
  expect(text).toContain("Rincian:\n• Rp10.000 · batagor · Food\n• Rp90.000 · proyek · Freelance (pemasukan)");
});
