/** Mengukur ketepatan pembaca pesan dengan contoh kalimat, tanpa Telegram dan Google Sheets. Memakai AI hanya jika PAKAI_AI=ya. */
import { RuleExtractor } from "./rules.ts";
import { ClaudeExtractor } from "./extractor.ts";
import { DEFAULT_KEYWORDS } from "./defaultKeywords.ts";
import { DEFAULT_CATEGORIES } from "./defaultCategories.ts";
import type { Category, TransactionType } from "./model.ts";

const TODAY = "2027-01-06"; // Rabu
type Expected = [amount: number | null, category: string, date?: string, fund?: string];
const CASES: [string, Expected[]][] = [
  ["10.000 buat beli batagor", [[10000, "Food"]]],
  ["batagor 10rb, parkir 2rb", [[10000, "Food"], [2000, "Others"]]],
  ["kemarin bensin 50rb", [[50000, "Transportation", "2027-01-05"]]],
  ["gajian 5jt", [[5000000, "Monthly Salary"]]],
  ["bayar kontrakan 1.360.000", [[1360000, "Home Loan Bill"]]],
  ["token listrik 102k", [[102000, "Electricity Token"]]],
  ["kopi tomoro berdua 45rb", [[45000, "Coffee & Hangout"]]],
  ["sedekah jumat 20rb", [[20000, "Charity"]]],
  ["transfer ibu 1,25jt", [[1250000, "Family"]]],
  ["nabung dana darurat 500rb", [[500000, "Emergency Funds"]]],
  ["beli kulkas 3,2jt pakai tabungan", [[3200000, "Shopping", TODAY, "tabungan"]]],
  ["langganan netflix 40rb", [[40000, "Entertainment"]]],
  ["tgl 2 laundry 54.200", [[54200, "Laundry", "2027-01-02"]]],
  ["tanggal 30 desember beli sabun sama sampo 38rb", [[38000, "Supplies", "2026-12-30"]]],
  ["dapet bayaran freelance 300 ribu", [[300000, "Freelance"]]],
  ["beli buah", [[null, "Food"]]],
  ["beli batagor 10", [[null, "Food"]]],
  ["nanti makan di mana?", []],
  ["wah kulkas itu harganya 5jt ya, mahal", []],
  ["besok jadi ke dokter jam 10", []],
];

const categories: Category[] = DEFAULT_CATEGORIES.map(([name, type, group, , notes]) => ({
  name: name!, type: type as TransactionType, group: group!, notes: notes!, account: "", keywords: (DEFAULT_KEYWORDS[name!] ?? "").split(", "),
}));
const ai = process.env.PAKAI_AI === "ya" ? new ClaudeExtractor() : new RuleExtractor();
let passed = 0;
for (let i = 0; i < CASES.length; i += 5) {
  const result = await Promise.all(
    CASES.slice(i, i + 5).map(async ([text, expected]) => {
      const start = performance.now();
      const actual = (await ai.extract(text, { today: TODAY, categories, history: async () => [] })).findings.map((t) => [t.amount, t.category.name, t.date, t.fundSource]);
      const target = expected.map(([j, k, expectedDate = TODAY, fund = "bulanan"]) => [j, k, expectedDate, fund]);
      return { text, actual, ok: JSON.stringify(actual) === JSON.stringify(target), ms: Math.round(performance.now() - start) };
    }),
  );
  for (const h of result) {
    if (h.ok) passed++;
    console.log(`${h.ok ? "✅" : "❌"} ${h.text} (${h.ms} ms)${h.ok ? "" : ` → ${JSON.stringify(h.actual)}`}`);
  }
}
console.log(`\n${passed} dari ${CASES.length} benar`);
