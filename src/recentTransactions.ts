import type { Transaction } from "./model.ts";
import type { Period } from "./period.ts";
import { formatRupiah } from "./amount.ts";
import { formatDate, parseDate, shiftDays, toSerial } from "./date.ts";
import { MONTH_PATTERN, MONTHS } from "./rules.ts";

const MAX_MONTHS = 3;

/** Pilihan yang ditampilkan sebagai tombol; teksnya juga dibaca oleh parseDateRange. */
export const RANGE_OPTIONS = ["Hari ini", "3 hari", "7 hari", "30 hari", "3 bulan"];

/** Tanggal yang sama beberapa bulan sebelumnya, atau hari terakhir bulan itu bila tanggalnya tidak ada. */
function monthsBefore(iso: string, months: number): string {
  const [year, month, day] = iso.split("-").map(Number) as [number, number, number];
  const lastDay = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 - months, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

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
export function parseDateRange(text: string, today: string): Period | "invalid" | "tooLong" | "future" {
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

const countDays = (start: string, end: string) => toSerial(end) - toSerial(start) + 1;

/** Jumlah dan rata-rata transaksi pada satu rentang tanggal. */
export function formatRecentTransactions(allTransactions: Transaction[], range: Period, today: string, invalidRows: number[] = []): string {
  const days = countDays(range.start, range.end);
  const transactions = allTransactions.filter((t) => t.date >= range.start && t.date <= range.end);
  const dates = days === 1 ? formatDate(range.end) : `${formatDate(range.start)} – ${formatDate(range.end)}`;
  const lines = range.end !== today
    ? [`🧾 Transaksi ${dates}${days > 1 ? ` (${days} hari)` : ""}`]
    : days === 1 ? [`🧾 Transaksi hari ini (${dates})`] : [`🧾 Transaksi ${days} hari terakhir`, dates];

  if (transactions.length === 0) lines.push("", "Belum ada transaksi di rentang ini.");
  else {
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
  }
  if (invalidRows.length) {
    lines.push("", `⚠️ Baris yang tidak terhitung di tab Transaksi: ${invalidRows.slice(0, 10).join(", ")}${invalidRows.length > 10 ? ", …" : ""}`);
  }
  return lines.join("\n");
}
