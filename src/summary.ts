import type { Transaction } from "./model.ts";
import { formatRupiah } from "./amount.ts";
import type { Period } from "./period.ts";
import { formatDate } from "./date.ts";

const sumAmounts = (t: Transaction[]) => t.reduce((n, x) => n + x.amount, 0);

/** Ringkasan satu periode gajian, berupa teks biasa. */
export function formatSummary(allTransactions: Transaction[], period: Period, invalidRows: number[] = []): string {
  const periodTransactions = allTransactions.filter((t) => t.date >= period.start && t.date <= period.end);
  const income = sumAmounts(periodTransactions.filter((t) => t.type === "pemasukan"));
  const saved = sumAmounts(periodTransactions.filter((t) => t.type === "tabungan"));
  const expenses = periodTransactions.filter((t) => t.type === "pengeluaran");
  const monthlyExpenses = expenses.filter((t) => t.fundSource === "bulanan");
  const fromSavings = sumAmounts(expenses.filter((t) => t.fundSource === "tabungan"));

  const lines = [`📊 Ringkasan ${formatDate(period.start)} – ${formatDate(period.end)}`, ""];
  if (periodTransactions.length === 0) lines.push("Belum ada transaksi di periode ini.");
  else {
    lines.push(`Masuk: ${formatRupiah(income)}`, `Keluar: ${formatRupiah(sumAmounts(monthlyExpenses))}`);
    if (saved) lines.push(`Ditabung: ${formatRupiah(saved)}`);
    lines.push(`Selisih: ${formatRupiah(income - sumAmounts(monthlyExpenses) - saved)}`);
    if (fromSavings) lines.push(`Dibayar dari tabungan: ${formatRupiah(fromSavings)} (tidak mengurangi selisih)`);

    const byCategory = new Map<string, number>();
    for (const t of monthlyExpenses) byCategory.set(t.category, (byCategory.get(t.category) ?? 0) + t.amount);
    if (byCategory.size) {
      lines.push("", "Pengeluaran per kategori:");
      for (const [k, n] of [...byCategory].sort((a, b) => b[1] - a[1])) lines.push(`• ${k}: ${formatRupiah(n)}`);
    }

    const byAccount = new Map<string, number>();
    for (const t of expenses) byAccount.set(t.account || "Belum diisi", (byAccount.get(t.account || "Belum diisi") ?? 0) + t.amount);
    if (byAccount.size) {
      lines.push("", `Pengeluaran per sumber dana${fromSavings ? " (termasuk dari tabungan)" : ""}:`);
      for (const [r, n] of [...byAccount].sort((a, b) => b[1] - a[1])) lines.push(`• ${r}: ${formatRupiah(n)}`);
    }
  }
  if (invalidRows.length) {
    lines.push("", `⚠️ Baris yang tidak terhitung di tab Transaksi: ${invalidRows.slice(0, 10).join(", ")}${invalidRows.length > 10 ? ", …" : ""}`);
  }
  return lines.join("\n");
}
