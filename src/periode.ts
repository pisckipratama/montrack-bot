import { geserHari } from "./tanggal.ts";

export interface Periode {
  mulai: string;
  /** Hari terakhir periode, yaitu sehari sebelum gajian berikutnya. */
  akhir: string;
}

const TANGGAL_GAJIAN = 25;

/** Bulan dalam bentuk YYYY-MM, digeser sejumlah bulan. */
function geserBulan(bulan: string, n: number): string {
  const [t, b] = bulan.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(t, b - 1 + n, 1)).toISOString().slice(0, 7);
}

/** Tanggal 25, atau hari kerja sebelumnya jika jatuh di akhir pekan. Tidak mengenal tanggal merah. */
export function perkiraanGajian(bulan: string): string {
  const tgl = `${bulan}-${TANGGAL_GAJIAN}`;
  const hari = new Date(`${tgl}T00:00:00Z`).getUTCDay();
  return geserHari(tgl, hari === 0 ? -2 : hari === 6 ? -1 : 0);
}

/** Periode gajian yang memuat hariIni. Tanggal dari tab Gajian didahulukan daripada perkiraan. */
export function periodeBerjalan(hariIni: string, daftarGajian: string[]): Periode {
  const gajian = (bulan: string) => daftarGajian.find((t) => t.startsWith(bulan)) ?? perkiraanGajian(bulan);
  const bulanIni = hariIni.slice(0, 7);
  const bulanMulai = hariIni >= gajian(bulanIni) ? bulanIni : geserBulan(bulanIni, -1);
  return { mulai: gajian(bulanMulai), akhir: geserHari(gajian(geserBulan(bulanMulai, 1)), -1) };
}
