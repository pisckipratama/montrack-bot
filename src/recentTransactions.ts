import type { Account, Category, Transaction } from "./model.ts";
import type { Period } from "./period.ts";
import { formatRupiah } from "./amount.ts";
import { findCategoryByName } from "./budget.ts";
import { formatDate, parseDate, shiftDays, toSerial } from "./date.ts";
import { MONTH_PATTERN, MONTHS } from "./rules.ts";

const MAX_MONTHS = 3;
const MAX_LISTED = 20;
const MAX_DESCRIPTION = 60;

/** Pilihan yang ditampilkan sebagai tombol; teksnya juga dibaca oleh parseDateRange. */
export const RANGE_OPTIONS = ["Hari ini", "3 hari", "7 hari", "30 hari", "3 bulan"];

/** Tanggal yang sama beberapa bulan sebelumnya, atau hari terakhir bulan itu bila tanggalnya tidak ada. */
function monthsBefore(iso: string, months: number): string {
  const [year, month, day] = iso.split("-").map(Number) as [number, number, number];
  const lastDay = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 - months, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

export type DateRangeResult = Period | "invalid" | "tooLong" | "future";

const DATE_PATTERN = "\\d{4}-\\d{2}-\\d{2}|\\d{1,2}-\\d{1,2}-\\d{4}|\\d{1,2}(?:/\\d{1,2}(?:/\\d{4})?)?|kemarin|hari ini|sekarang";
const CUSTOM_PATTERN = new RegExp(`^(${DATE_PATTERN})(?:\\s*(?:-|–|—|\\bsampai\\b|\\bsampe\\b|\\bhingga\\b|\\bs/?d\\b)\\s*(${DATE_PATTERN}))?$`, "u");

/** Tanggal pertama dengan hari itu, mulai dari start; "31" menjadi hari terakhir pada bulan yang lebih pendek. */
function nextDayOfMonth(day: number, start: string): string {
  const [year, month, startDay] = start.split("-").map(Number) as [number, number, number];
  const offset = day >= startDay ? 0 : 1;
  const lastDay = new Date(Date.UTC(year, month + offset, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + offset, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

/** Membaca "28", "28 des", "10-12", "10-12 nov", atau "28/11 - 3/12". Tanggal tanpa bulan berarti yang terakhir lewat. */
function parseCustomRange(text: string, today: string): Period | null {
  const t = text
    .replace(/\b(?:tgl|tanggal|dari)\b\.?\s*/gu, "").replace(/\s+(?:saja|aja)$/u, "")
    .replace(new RegExp(`(\\d)\\s*(${MONTH_PATTERN})\\b(?:\\s+(\\d{4})\\b)?`, "gu"), (_, d, m, y) => `${d}/${MONTHS.indexOf(m.slice(0, 3)) + 1}${y ? `/${y}` : ""}`);
  const m = CUSTOM_PATTERN.exec(t);
  if (!m) return null;
  const [from, to] = [m[1]!, m[2]];
  const parse = (s: string, reference: string) =>
    s === "hari ini" || s === "sekarang" ? today : s === "kemarin" ? shiftDays(today, -1) : parseDate(s, reference);
  const isDayOnly = (s: string) => /^\d{1,2}$/u.test(s);

  if (!to) {
    const date = parse(from, today);
    return date ? { start: date, end: date } : null;
  }
  if (isDayOnly(from) && (!isDayOnly(to) || Number(from) > Number(to))) {
    // "10-12 nov" dan "28-3": awalnya mengikuti tanggal akhir.
    const end = parse(to, today);
    const start = end && parse(from, end);
    return start ? { start, end: end! } : null;
  }
  const start = parse(from, today);
  if (!start) return null;
  if (isDayOnly(to)) return Number(to) === 0 || Number(to) > 31 ? null : { start, end: nextDayOfMonth(Number(to), start) };
  // "20/12 - 5/1" melewati pergantian tahun, jadi akhirnya dicari dalam setahun sesudah awal.
  const end = parse(to, shiftDays(start, 364));
  return end ? { start, end } : null;
}

/**
 * Membaca rentang ke belakang ("7 hari", "2 minggu", "3 bulan", hari ini ikut dihitung) atau tanggal tertentu.
 * Angka tanpa satuan adalah tanggal: "28" berarti tanggal 28, bukan 28 hari.
 */
export function parseDateRange(text: string, today: string): DateRangeResult {
  const t = text.trim().toLowerCase().replace(/\s+/gu, " ").replace(/ (?:terakhir|ke ?belakang)$/u, "");
  const oldest = monthsBefore(today, MAX_MONTHS);
  if (t === "") return { start: today, end: today };

  const m = /^(?:(\d{1,4}) ?(hari|minggu|bulan)|se(hari|minggu|bulan))$/u.exec(t);
  if (m) {
    const count = Number(m[1] ?? 1);
    const unit = m[2] ?? m[3];
    if (count === 0) return "invalid";
    if (unit === "bulan" && count > MAX_MONTHS) return "tooLong";
    const start = unit === "bulan" ? shiftDays(monthsBefore(today, count), 1) : shiftDays(today, 1 - count * (unit === "minggu" ? 7 : 1));
    return start < oldest ? "tooLong" : { start, end: today };
  }

  const range = parseCustomRange(t, today);
  if (!range || range.start > range.end) return "invalid";
  if (range.start > today) return "future";
  if (range.start < oldest) return "tooLong";
  // Selisih sejauh ini hanya muncul bila tanggalnya terbalik, misalnya "12/12 - 10/12".
  if (countDays(range.start, range.end) > 100) return "invalid";
  return { start: range.start, end: range.end > today ? today : range.end };
}

/** Sebutan sehari-hari untuk filter /transaksi. "Supplies" adalah nama bawaan Groceries sebelum diganti di tab Kategori. */
const CATEGORY_ALIASES = new Map([
  ["jajan", ["Coffee & Hangout"]],
  ["makan", ["Food"]],
  ["belanja", ["Groceries", "Supplies"]],
  ["pegangan piscki", ["Others"]],
]);

/** Nama kategori yang asli didahulukan, supaya kategori baru bernama "Belanja" tidak tertutup alias. */
function findCategoryByNameOrAlias(name: string, categories: Category[]): Category | null {
  const targets = CATEGORY_ALIASES.get(name.toLowerCase()) ?? [];
  return findCategoryByName(name, categories) ?? targets.map((x) => categories.find((k) => k.name === x)).find(Boolean) ?? null;
}

/** Mencari rekening dari nama atau kata_kunci-nya. Spasi diabaikan: "super bank" sama dengan "SuperBank". */
function findAccountByName(name: string, accounts: Account[]): Account | null {
  const compact = (s: string) => s.toLowerCase().replace(/[\s-]+/gu, "");
  const terms = [name, name.replace(/^(?:(?:pakai|pake|dari|rekening|rek|bank)\s+)+/iu, "")].map(compact);
  return accounts.find((a) => [a.name, ...a.keywords].some((k) => terms.includes(compact(k)))) ?? null;
}

/** Saringan untuk /transaksi: satu kategori atau satu sumber dana. */
export interface TransactionFilter { kind: "category" | "account"; name: string }

function findFilter(name: string, categories: Category[], accounts: Account[]): TransactionFilter | null {
  const category = findCategoryByNameOrAlias(name, categories);
  // Nama rekening yang persis lebih kuat daripada singkatan kategori, tetapi kalah dari nama kategori yang persis.
  const account = category?.name.toLowerCase() === name.toLowerCase() ? null : findAccountByName(name, accounts);
  if (account) return { kind: "account", name: account.name };
  return category && { kind: "category", name: category.name };
}

/** Membaca kategori atau sumber dana di awal atau di akhir, misalnya "food 7 hari" atau "28 des cash". Tanpa waktu berarti hari ini. */
export function parseFilterQuery(text: string, categories: Category[], accounts: Account[], today: string): { filter: TransactionFilter; range: DateRangeResult } | null {
  const words = text.trim().split(/\s+/u);
  // Nama terpanjang dicoba dulu, supaya kata milik nama kategori tidak ikut dibaca sebagai waktu.
  for (let length = words.length; length > 0; length--) {
    for (const start of new Set([0, words.length - length])) {
      const filter = findFilter(words.slice(start, start + length).join(" "), categories, accounts);
      if (!filter) continue;
      const rest = [...words.slice(0, start), ...words.slice(start + length)].join(" ").replace(/^(?:di|pada|selama)\s+/iu, "");
      return { filter, range: parseDateRange(rest, today) };
    }
  }
  return null;
}

const countDays = (start: string, end: string) => toSerial(end) - toSerial(start) + 1;

const shorten = (text: string) => (text.length > MAX_DESCRIPTION ? `${text.slice(0, MAX_DESCRIPTION - 1)}…` : text);

/** Jumlah dan rata-rata transaksi pada satu rentang tanggal. Bila kategori atau sumber dana dipilih, transaksinya juga dirinci. */
export function formatRecentTransactions(allTransactions: Transaction[], range: Period, today: string, invalidRows: number[] = [], filter: TransactionFilter | null = null, budgetLines: string[] = []): string {
  const days = countDays(range.start, range.end);
  const matchesFilter = (t: Transaction) => !filter || (filter.kind === "category" ? t.category === filter.name : t.account.toLowerCase() === filter.name.toLowerCase());
  const filterLabel = filter?.kind === "account" ? `lewat ${filter.name}` : filter?.name;
  const transactions = allTransactions.filter((t) => t.date >= range.start && t.date <= range.end && matchesFilter(t));
  const dates = days === 1 ? formatDate(range.end) : `${formatDate(range.start)} – ${formatDate(range.end)}`;
  const title = filterLabel ? `🧾 Transaksi ${filterLabel}` : "🧾 Transaksi";
  const lines = range.end !== today
    ? [`${title} ${dates}${days > 1 ? ` (${days} hari)` : ""}`]
    : days === 1 ? [`${title} hari ini (${dates})`] : [`${title} ${days} hari terakhir`, dates];

  if (transactions.length === 0) lines.push("", `Belum ada transaksi${filterLabel ? ` ${filterLabel}` : ""} di rentang ini.`);
  if (transactions.length === 0 && budgetLines.length) lines.push("", ...budgetLines);
  if (transactions.length > 0) {
    lines.push("", `Jumlah: ${transactions.length} transaksi`);
    const addSection = (heading: string, items: Transaction[]): number => {
      if (!items.length) return 0;
      const total = items.reduce((n, t) => n + t.amount, 0);
      lines.push("", `${heading}: ${items.length} transaksi`, `Total: ${formatRupiah(total)}`);
      if (items.length > 1) lines.push(`Rata-rata per transaksi: ${formatRupiah(Math.round(total / items.length))}`);
      return total;
    };
    const spent = addSection("🔴 Pengeluaran", transactions.filter((t) => t.type === "pengeluaran" && t.fundSource === "bulanan"));
    if (spent && days > 1) {
      // Hari sebelum pencatatan dimulai tidak ikut dibagi, supaya rata-ratanya tidak terlihat terlalu kecil.
      const firstDate = allTransactions.reduce((d, t) => (t.date < d ? t.date : d), range.end);
      const activeDays = firstDate > range.start ? countDays(firstDate, range.end) : days;
      lines.push(`Rata-rata per hari: ${formatRupiah(Math.round(spent / activeDays))}${activeDays < days ? ` (dibagi ${activeDays} hari, sejak catatan pertama)` : ""}`);
    }
    addSection("💰 Dibayar dari tabungan", transactions.filter((t) => t.type === "pengeluaran" && t.fundSource === "tabungan"));
    addSection("🟢 Pemasukan", transactions.filter((t) => t.type === "pemasukan"));
    addSection("🔵 Ditabung", transactions.filter((t) => t.type === "tabungan"));
    if (budgetLines.length) lines.push("", ...budgetLines);
    if (filter) {
      const newestFirst = transactions.toSorted((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
      lines.push("", "Rincian:");
      for (const t of newestFirst.slice(0, MAX_LISTED)) {
        const parts = [...(days > 1 ? [formatDate(t.date)] : []), formatRupiah(t.amount), shorten(t.description), ...(filter.kind === "account" ? [t.category] : [])];
        const mark = t.type === "pemasukan" ? " (pemasukan)" : t.type === "tabungan" ? " (ditabung)" : t.fundSource === "tabungan" ? " (dari tabungan)" : "";
        lines.push(`• ${parts.join(" · ")}${filter.kind === "account" || t.type === "pengeluaran" ? mark : ""}`);
      }
      if (newestFirst.length > MAX_LISTED) lines.push(`… dan ${newestFirst.length - MAX_LISTED} transaksi yang lebih lama`);
    }
  }
  if (invalidRows.length) {
    lines.push("", `⚠️ Baris yang tidak terhitung di tab Transaksi: ${invalidRows.slice(0, 10).join(", ")}${invalidRows.length > 10 ? ", …" : ""}`);
  }
  return lines.join("\n");
}
