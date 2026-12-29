import { createHash } from "node:crypto";
import type { Category, BudgetItem, Transaction } from "./model.ts";
import { formatRupiah } from "./amount.ts";
import type { Period } from "./period.ts";
import { formatDate } from "./date.ts";

/**
 * Pos yang berlaku pada satu periode. Untuk tiap kategori dipakai tanggal berlaku_mulai terbaru yang tidak
 * melewati akhir periode, jadi anggaran lama otomatis terbawa ke periode berikutnya.
 */
export function activeBudgetItems(allItems: BudgetItem[], period: Period): BudgetItem[] {
  const latestStart = new Map<string, string>();
  for (const p of allItems) {
    if (p.effectiveFrom <= period.end && p.effectiveFrom > (latestStart.get(p.category) ?? "")) latestStart.set(p.category, p.effectiveFrom);
  }
  return allItems.filter((p) => p.effectiveFrom === latestStart.get(p.category));
}

export interface BudgetStatus { category: string; budget: number; used: number }

export function calculateBudgetStatuses(transactions: Transaction[], budgetItems: BudgetItem[], period: Period): BudgetStatus[] {
  const result = new Map<string, BudgetStatus>();
  for (const p of activeBudgetItems(budgetItems, period)) {
    const s = result.get(p.category) ?? { category: p.category, budget: 0, used: 0 };
    s.budget += p.amount;
    result.set(p.category, s);
  }
  for (const t of transactions) {
    const s = result.get(t.category);
    // Yang dibayar dari tabungan tidak memotong anggaran bulanan.
    if (s && t.date >= period.start && t.date <= period.end && t.fundSource === "bulanan") s.used += t.amount;
  }
  return [...result.values()];
}

const percentUsed = (s: BudgetStatus) => (s.budget ? Math.round((s.used / s.budget) * 100) : s.used ? 100 : 0);

/** Baris sisa anggaran untuk balasan bot. Peringatan hanya muncul pada transaksi yang melewati batas 80% atau 100%. */
export function remainingBudgetLines(t: Transaction, s: BudgetStatus | undefined, isNew: boolean): string[] {
  if (!s || t.fundSource === "tabungan") return [];
  if (t.type === "tabungan") return [`🎯 Target ${s.category}: ${formatRupiah(s.used)} dari ${formatRupiah(s.budget)}`];
  const remaining = s.budget - s.used;
  const lines = [remaining >= 0 ? `📒 Sisa ${s.category}: ${formatRupiah(remaining)} dari ${formatRupiah(s.budget)}` : `📒 ${s.category} lewat anggaran ${formatRupiah(-remaining)}`];
  const crosses = (threshold: number) => s.used >= s.budget * threshold && s.used - t.amount < s.budget * threshold;
  if (isNew && crosses(1)) lines.push(`🚨 Anggaran ${s.category} sudah habis`);
  else if (isNew && crosses(0.8)) lines.push(`⚠️ Anggaran ${s.category} sudah terpakai ${percentUsed(s)}%`);
  return lines;
}

export function formatBudgetList(transactions: Transaction[], budgetItems: BudgetItem[], categories: Category[], period: Period): string {
  const typeByCategory = new Map(categories.map((k) => [k.name, k.type]));
  const statuses = calculateBudgetStatuses(transactions, budgetItems, period);
  const example = "Ubah dengan: /anggaran food 1,5jt";
  if (!statuses.length) return `Anggaran belum diisi.\n${example}`;
  const lines = [`📒 Anggaran ${formatDate(period.start)} – ${formatDate(period.end)}`];
  const expenses = statuses.filter((s) => typeByCategory.get(s.category) !== "tabungan");
  const savings = statuses.filter((s) => typeByCategory.get(s.category) === "tabungan");
  const sumOf = (d: BudgetStatus[], k: "budget" | "used") => d.reduce((n, s) => n + s[k], 0);
  if (expenses.length) {
    const [a, p] = [sumOf(expenses, "budget"), sumOf(expenses, "used")];
    lines.push(`Total: ${formatRupiah(a)}, sisa ${formatRupiah(a - p)}`, "");
    for (const s of expenses.sort((x, y) => percentUsed(y) - percentUsed(x))) {
      const n = percentUsed(s);
      lines.push(`${n >= 100 ? "🔴" : n >= 80 ? "🟡" : "🟢"} ${s.category}: sisa ${formatRupiah(s.budget - s.used)} (${n}% terpakai)`);
    }
  }
  if (savings.length) lines.push("", "Target tabungan:", ...savings.map((s) => `🎯 ${s.category}: ${formatRupiah(s.used)} dari ${formatRupiah(s.budget)}`));
  return [...lines, "", example].join("\n");
}

/** Anggaran yang diset dan sisanya untuk satu kategori, atau total semua pengeluaran bila category kosong. Selalu dihitung satu periode penuh. */
export function budgetInfoLines(transactions: Transaction[], budgetItems: BudgetItem[], categories: Category[], period: Period, category = ""): string[] {
  const typeByCategory = new Map(categories.map((k) => [k.name, k.type]));
  const type = typeByCategory.get(category);
  if (type === "pemasukan") return [];
  const statuses = calculateBudgetStatuses(transactions, budgetItems, period)
    .filter((s) => (category ? s.category === category : typeByCategory.get(s.category) !== "tabungan"));
  const dates = `(${formatDate(period.start)} – ${formatDate(period.end)})`;
  const label = category || "total";
  if (!statuses.length) return [`📒 Anggaran ${label} belum diisi ${dates}`];
  const total = statuses.reduce<BudgetStatus>((n, s) => ({ ...n, budget: n.budget + s.budget, used: n.used + s.used }), { category: label, budget: 0, used: 0 });
  const remaining = total.budget - total.used;
  if (type === "tabungan") {
    return [`🎯 Target ${label} ${dates}`, `Diset: ${formatRupiah(total.budget)}`, `Terkumpul: ${formatRupiah(total.used)}`, remaining > 0 ? `Kurang: ${formatRupiah(remaining)}` : "Target tercapai"];
  }
  return [
    `📒 Anggaran ${label} ${dates}`,
    `Diset: ${formatRupiah(total.budget)}`,
    `Terpakai: ${formatRupiah(total.used)} (${percentUsed(total)}%)`,
    remaining >= 0 ? `Sisa: ${formatRupiah(remaining)}` : `🚨 Lewat anggaran: ${formatRupiah(-remaining)}`,
  ];
}

/** "Coffee & Hangout", "coffee dan hangout", dan "coffee hangout" dianggap sama. */
const normalizeName = (name: string) => name.toLowerCase().replace(/&|\b(?:dan|and)\b/gu, " ").replace(/\s+/gu, " ").trim();

/** Mencari kategori dari tulisan pengguna: nama persis dulu, lalu awalan yang hanya cocok dengan satu kategori. */
export function findCategoryByName(name: string, categories: Category[]): Category | null {
  const n = normalizeName(name);
  if (!n) return null;
  const exactMatch = categories.find((k) => normalizeName(k.name) === n);
  const prefixMatches = categories.filter((k) => normalizeName(k.name).startsWith(n));
  return exactMatch ?? (prefixMatches.length === 1 ? prefixMatches[0]! : null);
}

export const isTransferred = (p: BudgetItem, period: Period) => p.transfer !== null && p.transfer >= period.start && p.transfer <= period.end;

/** Tanda pendek untuk tombol, supaya tombol lama tidak mengenai pos lain setelah baris di sheet bergeser. */
export const budgetItemKey = (p: BudgetItem) => createHash("sha256").update(`${p.category}|${p.item}|${p.effectiveFrom}`).digest("hex").slice(0, 10);

export function formatAllocationList(allItems: BudgetItem[], period: Period): string {
  const budgetItems = activeBudgetItems(allItems, period).filter((p) => p.amount > 0);
  if (!budgetItems.length) return "Anggaran belum diisi. Isi kolom jumlah di tab Anggaran.";
  const sumOf = (d: BudgetItem[]) => d.reduce((n, p) => n + p.amount, 0);
  const lines = [
    `💸 Alokasi ${formatDate(period.start)} – ${formatDate(period.end)}`,
    `Sudah ditransfer: ${formatRupiah(sumOf(budgetItems.filter((p) => isTransferred(p, period))))} dari ${formatRupiah(sumOf(budgetItems))}`,
  ];
  for (const recipient of new Set(budgetItems.map((p) => p.recipient))) {
    const recipientItems = budgetItems.filter((p) => p.recipient === recipient);
    lines.push("", `${recipient || "Penerima belum diisi"}: ${formatRupiah(sumOf(recipientItems))}`);
    for (const p of recipientItems) {
      const destination = [p.account, p.pocket].filter(Boolean).join(", ");
      lines.push(`${isTransferred(p, period) ? "✅" : "⬜"} ${p.item || p.category}: ${formatRupiah(p.amount)}${destination ? ` · ${destination}` : ""}`);
    }
  }
  return [...lines, "", "Tekan tombol untuk menandai yang sudah ditransfer."].join("\n");
}
