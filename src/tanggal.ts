const HARI_MS = 86_400_000;
const EPOCH_SHEET = Date.UTC(1899, 11, 30);
const WIB_MS = 7 * 3_600_000;

/** Tanggal WIB (YYYY-MM-DD) dari detik Unix milik Telegram. */
export const tanggalWib = (detik: number) => new Date(detik * 1000 + WIB_MS).toISOString().slice(0, 10);

/** Google Sheets menyimpan tanggal sebagai jumlah hari sejak 30 Desember 1899. */
export const keSerial = (iso: string) => (Date.parse(`${iso}T00:00:00Z`) - EPOCH_SHEET) / HARI_MS;
export const waktuKeSerial = (detik: number) => (detik * 1000 + WIB_MS - EPOCH_SHEET) / HARI_MS;
export const dariSerial = (n: number) => new Date(EPOCH_SHEET + Math.floor(n) * HARI_MS).toISOString().slice(0, 10);

export function tanggalValid(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

export const geserHari = (iso: string, hari: number) => dariSerial(keSerial(iso) + hari);

const format = (iso: string, opsi: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", ...opsi }).format(new Date(`${iso}T00:00:00Z`));

export const tampilTanggal = (iso: string) => format(iso, { day: "numeric", month: "short", year: "numeric" });
export const namaHari = (iso: string) => format(iso, { weekday: "long" });

/** Membaca "kemarin", "hari ini", "25", "25/12", "25/12/2026", atau "2026-12-25". */
export function bacaTanggal(teks: string, hariIni: string): string | null {
  const t = teks.trim().toLowerCase();
  if (t === "hari ini") return hariIni;
  if (t === "kemarin") return geserHari(hariIni, -1);
  if (tanggalValid(t)) return t;
  const m = /^(\d{1,2})(?:[/-](\d{1,2})(?:[/-](\d{4}))?)?$/.exec(t);
  if (!m) return null;
  const susun = (th: number, bl: number) => `${th}-${String(bl).padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  let tahun = Number(m[3] ?? hariIni.slice(0, 4));
  let bulan = Number(m[2] ?? hariIni.slice(5, 7));
  // Tanpa tahun atau bulan, pilih tanggal terakhir yang sudah lewat.
  if (!m[3] && susun(tahun, bulan) > hariIni) {
    if (m[2]) tahun--;
    else if (--bulan === 0) { bulan = 12; tahun--; }
  }
  const iso = susun(tahun, bulan);
  return tanggalValid(iso) ? iso : null;
}
