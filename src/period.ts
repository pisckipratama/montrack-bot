import { shiftDays } from "./date.ts";

export interface Period {
  start: string;
  /** Hari terakhir periode, yaitu sehari sebelum gajian berikutnya. */
  end: string;
}

const DEFAULT_PAYDAY = 25;

/** Bulan dalam bentuk YYYY-MM, digeser sejumlah bulan. */
function shiftMonth(month: string, n: number): string {
  const [t, b] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(t, b - 1 + n, 1)).toISOString().slice(0, 7);
}

/** Tanggal 25, atau hari kerja sebelumnya jika jatuh di akhir pekan. Tidak mengenal tanggal merah. */
export function estimatePayday(month: string): string {
  const payday = `${month}-${DEFAULT_PAYDAY}`;
  const weekday = new Date(`${payday}T00:00:00Z`).getUTCDay();
  return shiftDays(payday, weekday === 0 ? -2 : weekday === 6 ? -1 : 0);
}

/** Periode gajian yang memuat today. Tanggal dari tab Gajian didahulukan daripada perkiraan. */
export function getCurrentPeriod(today: string, paydays: string[]): Period {
  const paydayOf = (month: string) => paydays.find((t) => t.startsWith(month)) ?? estimatePayday(month);
  const currentMonth = today.slice(0, 7);
  const startMonth = today >= paydayOf(currentMonth) ? currentMonth : shiftMonth(currentMonth, -1);
  return { start: paydayOf(startMonth), end: shiftDays(paydayOf(shiftMonth(startMonth, 1)), -1) };
}
