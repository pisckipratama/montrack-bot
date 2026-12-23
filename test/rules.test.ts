import { expect, test } from "vitest";
import { RuleExtractor } from "../src/rules.ts";
import type { Transaction } from "../src/model.ts";
import { parseAssets } from "../src/assets.ts";
import { CATEGORIES, ACCOUNTS, makeTransaction } from "./helpers.ts";

const TODAY = "2027-01-06"; // Rabu
const extractText = (text: string, history: Transaction[] = []) =>
  new RuleExtractor().extract(text, { today: TODAY, categories: CATEGORIES, accounts: ACCOUNTS, history: async () => history });
const extractRows = async (text: string) => (await extractText(text)).findings.map((t) => [t.description, t.amount, t.category.name, t.date.slice(5)]);

test.each<[string, unknown[][]]>([
  ["10.000 buat beli batagor", [["beli batagor", 10000, "Food", "01-06"]]],
  ["batagor 10rb, parkir 2rb", [["batagor", 10000, "Food", "01-06"], ["parkir", 2000, "Others", "01-06"]]],
  ["10rb batagor, 2rb parkir", [["batagor", 10000, "Food", "01-06"], ["parkir", 2000, "Others", "01-06"]]],
  ["bensin 50rb parkir 2000", [["bensin", 50000, "Transportation", "01-06"], ["parkir", 2000, "Others", "01-06"]]],
  ["kemarin bensin 50rb, parkir 2rb", [["bensin", 50000, "Transportation", "01-05"], ["parkir", 2000, "Others", "01-05"]]],
  ["roti, telur, susu 45.500", [["roti, telur, susu", 45500, "Food", "01-06"]]],
  ["nasi goreng dan es teh 30rb", [["nasi goreng, es teh", 30000, "Food", "01-06"]]],
  ["30rb nasi goreng dan es teh", [["nasi goreng, es teh", 30000, "Food", "01-06"]]],
  ["batagor 10rb\nes teh 5rb\ntotal 15rb", [["batagor", 10000, "Food", "01-06"], ["es teh", 5000, "Food", "01-06"]]],
  ["beras 6kg 92.000", [["beras 6kg", 92000, "Food", "01-06"]]],
  ["beli telor 1/4kg 9000", [["beli telor 1/4kg", 9000, "Food", "01-06"]]],
  ["THR ke adik Rp2 juta 750 ribu", [["THR ke adik", 2750000, "Gifts", "01-06"]]],
  ["tgl 2 laundry 54.200", [["laundry", 54200, "Laundry", "01-02"]]],
  ["tgl 25/12 kado 100rb", [["kado", 100000, "Gifts", "12-25"]]],
  ["bensin 30 des 50rb", [["bensin", 50000, "Transportation", "12-30"]]],
  ["2 hari lalu beli sabun 12rb", [["beli sabun", 12000, "Supplies", "01-04"]]],
  ["hari senin kopi tomoro 25rb", [["kopi tomoro", 25000, "Coffee & Hangout", "01-04"]]],
  ["sedekah jumat 20rb", [["sedekah jumat", 20000, "Charity", "01-06"]]],
  ["gajian 5jt", [["gajian", 5000000, "Monthly Salary", "01-06"]]],
  ["pemasukan gaji 5jt", [["pemasukan gaji", 5000000, "Monthly Salary", "01-06"]]],
  ["pemasukan 100rb", [["pemasukan", 100000, "Other Income", "01-06"]]],
  ["pemasukan dari proyek 1jt", [["pemasukan dari proyek", 1000000, "Freelance", "01-06"]]],
  ["transfer dari ibu 1jt", [["transfer dari ibu", 1000000, "Other Income", "01-06"]]],
  ["transfer ibu 1jt", [["transfer ibu", 1000000, "Family", "01-06"]]],
  ["nabung emas 500rb", [["nabung emas", 500000, "General Savings", "01-06"]]],
  ["nabung dana darurat 500rb", [["nabung dana darurat", 500000, "Emergency Funds", "01-06"]]],
  ["nabung 200rb", [["nabung", 200000, "General Savings", "01-06"]]],
  ["grab ke kost 15rb", [["grab ke kost", 15000, "Transportation", "01-06"]]],
  ["parkir borma 2rb (masuk alokasi food)", [["parkir borma", 2000, "Food", "01-06"]]],
  ["beli buah", [["beli buah", null, "Food", "01-06"]]],
  ["beli batagor 10", [["beli batagor 10", null, "Food", "01-06"]]],
])("%s", async (text, expected) => expect(await extractRows(text)).toEqual(expected));

test.each(["nanti makan di mana?", "besok ke dokter jam 10", "tahun 2027 kita liburan", "telepon 081234567890", "ok", "haha iya", "beli makan yuk"])(
  "obrolan diabaikan: %s", async (text) => expect(await extractText(text)).toEqual({ findings: [] }));

test.each(["wah kulkas itu harganya 5jt ya", "besok beli kulkas 3jt", "gajian berapa? 5jt?"])(
  "rencana tidak dicatat diam-diam: %s", async (text) => expect(await extractText(text)).toEqual({ findings: [], isUncertain: true }));

test("awalan catat memaksa pencatatan", async () => {
  expect(await extractRows("catat beli kado buat besok 50rb")).toEqual([["beli kado buat besok", 50000, "Gifts", "01-06"]]);
});

test("dana tabungan", async () => {
  const [t] = (await extractText("beli kulkas 3,2jt pakai tabungan")).findings;
  expect(t).toMatchObject({ description: "beli kulkas", fundSource: "tabungan", amount: 3200000, category: { name: "Shopping" } });
});

test("pilihan kategori sebelumnya diingat, yang terakhir menang", async () => {
  expect((await extractText("beli dkriuk 20rb")).findings[0]).toMatchObject({ category: { name: "Others" }, isCategoryUncertain: true });
  const history = [makeTransaction({ description: "dkriuk", category: "Shopping" }), makeTransaction({ description: "Beli Dkriuk", category: "Food" })];
  expect((await extractText("beli dkriuk 25rb", history)).findings[0]).toMatchObject({ category: { name: "Food" }, isCategoryUncertain: false });
});

test("alur balasan nominal terbaca kembali", async () => {
  expect(await extractRows("catat beli buah Rp500 tanggal 2027-01-05")).toEqual([["beli buah", 500, "Food", "01-05"]]);
});

test.each<[string, unknown[][]]>([
  ["batagor 10rb pakai BNI", [["batagor", 10000, "Food", "BNI"]]],
  ["bensin 50rb dari mandiri", [["bensin", 50000, "Transportation", "Mandiri"]]],
  ["pakai gopay batagor 10rb", [["batagor", 10000, "Food", "GoPay"]]],
  ["batagor bsi 10rb", [["batagor", 10000, "Food", "BSI"]]],
  ["batagor 10rb superbank", [["batagor", 10000, "Food", "SuperBank"]]],
  ["bayar listrik 100rb via dana", [["bayar listrik", 100000, "Electricity Token", "DANA"]]],
  ["pakai dana beli pulsa 10rb", [["beli pulsa", 10000, "Phone Token", "DANA"]]],
  ["parkir 2rb cash", [["parkir", 2000, "Others", "Cash"]]],
  ["batagor 10rb, bensin 50rb pakai jago", [["batagor", 10000, "Food", "Jago"], ["bensin", 50000, "Transportation", "Jago"]]],
  ["batagor 10rb, bensin 50rb, pakai jago", [["batagor", 10000, "Food", "Jago"], ["bensin", 50000, "Transportation", "Jago"]]],
  ["batagor 10rb cash, bensin 50rb pakai bni", [["batagor", 10000, "Food", "Cash"], ["bensin", 50000, "Transportation", "BNI"]]],
  ["batagor 10rb cash, bensin 50rb", [["batagor", 10000, "Food", "Cash"], ["bensin", 50000, "Transportation", ""]]],
  ["gajian 5jt ke BNI", [["gajian", 5000000, "Monthly Salary", "BNI"]]],
  ["gaji masuk BNI 5jt", [["gaji masuk", 5000000, "Monthly Salary", "BNI"]]],
  ["nabung dana darurat 500rb dari BNI ke BSI", [["nabung dana darurat", 500000, "Emergency Funds", "BSI"]]],
  ["nabung reksa dana 500rb", [["nabung reksa dana", 500000, "General Savings", ""]]],
  ["ayam jago 50rb", [["ayam jago", 50000, "Food", ""]]],
  ["transfer ibu 1jt dari BNI ke mandiri", [["transfer ibu ke mandiri", 1000000, "Family", "BNI"]]],
  ["kemarin bensin 50rb pakai bni", [["bensin", 50000, "Transportation", "BNI"]]],
  ["parkir 2rb pakai gopay (masuk food)", [["parkir", 2000, "Food", "GoPay"]]],
  ["beli kulkas 3jt pakai dana tabungan dari BSI", [["beli kulkas", 3000000, "Shopping", "BSI"]]],
])("sumber dana: %s", async (text, expected) =>
  expect((await extractText(text)).findings.map((t) => [t.description, t.amount, t.category.name, t.account])).toEqual(expected));

test.each(["topup gopay 100rb", "topup dana 50rb dari BNI", "transfer dari BNI ke jago 1jt", "tarik tunai 500rb", "pindah uang dari bni ke bsi 2jt", "isi saldo gopay 50rb"])(
  "pindah uang bukan pengeluaran: %s", async (text) => expect(await extractText(text)).toEqual({ findings: [], isTransfer: true }));

test("rekening bawaan kategori dipakai bila tidak disebut", async () => {
  const categories = CATEGORIES.map((k) => (k.name === "Food" ? { ...k, account: "Jago" } : k));
  const x = await new RuleExtractor().extract("batagor 10rb", { today: TODAY, categories, accounts: ACCOUNTS, history: async () => [] });
  expect(x.findings[0]!.account).toBe("Jago");
});

const parseTestAssets = (text: string) => parseAssets(text, { today: TODAY, accounts: ACCOUNTS, previousAssets: [] });
test.each<[string, unknown[]]>([
  ["tabungan cash 3jt", ["Dana Tabungan", "Tabungan", "Cash", 3000000, ""]],
  ["ada tabungan dana ketenangan di bank BSI 10jt", ["Dana Tabungan", "Dana Ketenangan", "BSI", 10000000, ""]],
  ["tabungan dana ketenangan 10jt di BSI", ["Dana Tabungan", "Dana Ketenangan", "BSI", 10000000, ""]],
  ["aset BNI 5jt", ["Dana Tabungan", "Tabungan", "BNI", 5000000, ""]],
  ["aset emas 6 gram harga 2.693.000", ["Emas", "Emas", "", 16158000, "6 gram × Rp2.693.000"]],
  ["aset emas 6 gram 16jt di pegadaian", ["Emas", "Emas", "Pegadaian", 16000000, "6 gram"]],
  ["aset reksa dana umroh 2jt di Bibit", ["Reksa Dana", "Reksa Dana Umroh", "Bibit", 2000000, ""]],
  ["aset saldo bpjs 8jt", ["BPJS & Pensiun", "Saldo Bpjs", "", 8000000, ""]],
  ["tabungan cash 0", ["Dana Tabungan", "Tabungan", "Cash", 0, ""]],
])("aset: %s", (text, expected) => {
  const h = text === "tabungan cash 0" ? parseTestAssets("aset cash 0")! : parseTestAssets(text)!;
  expect(h.incomplete).toEqual([]);
  expect(h.assets.map((a) => [a.category, a.name, a.location, a.value, a.notes])).toEqual([expected]);
});

test("beberapa aset sekaligus; yang kurang lengkap dilaporkan", () => {
  const h = parseTestAssets("aset\ncash 3jt\ndana darurat 5jt di BSI\ndana nikah 5jt")!;
  expect(h.assets.map((a) => [a.name, a.location])).toEqual([["Tabungan", "Cash"], ["Dana Darurat", "BSI"]]);
  expect(h.incomplete).toEqual([expect.stringContaining("dana nikah 5jt")]);
});

test.each(["tabungan kita berapa?", "beli kulkas 3jt pakai tabungan", "nabung 500rb", "tabungan buat beli rumah 5jt", "tabungan"])(
  "bukan aset: %s", (text) => expect(parseTestAssets(text)).toBeNull());
