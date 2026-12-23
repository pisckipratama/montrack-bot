const DAY_MS = 86_400_000;
const EPOCH_SHEET = Date.UTC(1899, 11, 30);
const WIB_MS = 7 * 3_600_000;

/** Tanggal WIB (YYYY-MM-DD) dari detik Unix milik Telegram. */
export const toWibDate = (unixSeconds: number) => new Date(unixSeconds * 1000 + WIB_MS).toISOString().slice(0, 10);

/** Google Sheets menyimpan tanggal sebagai jumlah hari sejak 30 Desember 1899. */
export const toSerial = (iso: string) => (Date.parse(`${iso}T00:00:00Z`) - EPOCH_SHEET) / DAY_MS;
export const timeToSerial = (unixSeconds: number) => (unixSeconds * 1000 + WIB_MS - EPOCH_SHEET) / DAY_MS;
export const fromSerial = (n: number) => new Date(EPOCH_SHEET + Math.floor(n) * DAY_MS).toISOString().slice(0, 10);

export function isValidDate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

export const shiftDays = (iso: string, days: number) => fromSerial(toSerial(iso) + days);

const format = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", ...options }).format(new Date(`${iso}T00:00:00Z`));

export const formatDate = (iso: string) => format(iso, { day: "numeric", month: "short", year: "numeric" });
export const weekdayName = (iso: string) => format(iso, { weekday: "long" });

/** Membaca "kemarin", "hari ini", "25", "25/12", "25/12/2026", atau "2026-12-25". */
export function parseDate(text: string, today: string): string | null {
  const t = text.trim().toLowerCase();
  if (t === "hari ini") return today;
  if (t === "kemarin") return shiftDays(today, -1);
  if (isValidDate(t)) return t;
  const m = /^(\d{1,2})(?:[/-](\d{1,2})(?:[/-](\d{4}))?)?$/.exec(t);
  if (!m) return null;
  const buildIsoDate = (yearNumber: number, monthNumber: number) => `${yearNumber}-${String(monthNumber).padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  let year = Number(m[3] ?? today.slice(0, 4));
  let month = Number(m[2] ?? today.slice(5, 7));
  // Tanpa tahun atau bulan, pilih tanggal terakhir yang sudah lewat.
  if (!m[3] && buildIsoDate(year, month) > today) {
    if (m[2]) year--;
    else if (--month === 0) { month = 12; year--; }
  }
  const iso = buildIsoDate(year, month);
  return isValidDate(iso) ? iso : null;
}
