const POLA = /(\d[\d.,]*)\s*(ribu|rebu|rb|k|juta|jt)?(?![\p{L}\d])/giu;

/** Di bawah ini hampir pasti satuannya terlupa, misalnya "batagor 10". */
export const NOMINAL_MINIMUM = 100;

function keAngka(angka: string, satuan: string | undefined): number | null {
  const teks = angka.replace(/[.,]+$/, "");
  const s = satuan?.toLowerCase();
  const ribuan = /^\d{1,3}([.,])\d{3}(\1\d{3})*$/.test(teks);
  const pengali = s === undefined ? 1 : s === "juta" || s === "jt" ? 1_000_000 : 1_000;

  let nilai: number;
  if (/^\d+$/.test(teks)) nilai = Number(teks);
  // "2.750jt" berarti 2,75 juta, sedangkan "10.000" dan "1.500rb" memakai pemisah ribuan.
  else if (ribuan && pengali !== 1_000_000) nilai = Number(teks.replace(/[.,]/g, ""));
  else if (pengali === 1 && /^\d{1,3}(\.\d{3})+,\d{2}$/.test(teks)) nilai = Number(teks.slice(0, -3).replaceAll(".", ""));
  else if (pengali !== 1 && /^\d+[.,]\d+$/.test(teks)) nilai = Number(teks.replace(",", "."));
  else return null;

  return Math.round(nilai * pengali);
}

/** Semua nominal yang tertulis di teks, termasuk gabungan seperti "2 juta 750 ribu". */
export function cariNominal(teks: string): number[] {
  const hasil: number[] = [];
  let sebelumnya: { nilai: number; akhir: number } | null = null;
  for (const m of teks.matchAll(POLA)) {
    const nilai = keAngka(m[1]!, m[2]);
    if (nilai === null) continue;
    hasil.push(nilai);
    const juta = /^(juta|jt)$/i.test(m[2] ?? "");
    const bersambung = sebelumnya && teks.slice(sebelumnya.akhir, m.index).trim() === "";
    if (sebelumnya && bersambung && nilai < 1_000_000) hasil.push(sebelumnya.nilai + nilai);
    sebelumnya = juta ? { nilai, akhir: m.index + m[0].length } : null;
  }
  return hasil;
}

export interface NominalDitemukan {
  nilai: number;
  mulai: number;
  akhir: number;
  /** Jelas berupa uang: memakai Rp, satuan, pemisah ribuan, atau angka polos mulai dari seribu. */
  jelas: boolean;
}

const POLA_UANG = /(?<![\p{L}\d.,/-])(rp\.?\s*)?(\d[\d.,]*)(?:\s*(ribu|rebu|rb|k|juta|jt))?(?![\p{L}\d/])/giu;

/** Nominal beserta posisinya di teks. "2 juta 750 ribu" dihitung sebagai satu nominal. */
export function temukanNominal(teks: string): NominalDitemukan[] {
  const hasil: (NominalDitemukan & { juta: boolean })[] = [];
  for (const m of teks.matchAll(POLA_UANG)) {
    const angka = m[2]!.replace(/[.,]+$/, "");
    const nilai = keAngka(angka, m[3]);
    if (nilai === null) continue;
    const mulai = m.index;
    const akhir = m[3] ? mulai + m[0].length : mulai + (m[1]?.length ?? 0) + angka.length;
    const sebelum = hasil.at(-1);
    if (sebelum?.juta && nilai < 1_000_000 && m[3] && teks.slice(sebelum.akhir, mulai).trim() === "") {
      Object.assign(sebelum, { nilai: sebelum.nilai + nilai, akhir, juta: false });
      continue;
    }
    const polos = /^\d+$/.test(angka) && !m[3] && !m[1];
    // Angka polos seperti tahun (2027) dan nomor telepon bukan nominal.
    const wajar = !polos || (nilai >= 1_000 && !/^20[2-3]\d$/.test(angka) && !angka.startsWith("0") && angka.length <= 9);
    hasil.push({ nilai, mulai, akhir, jelas: wajar && nilai >= NOMINAL_MINIMUM, juta: /^(juta|jt)$/i.test(m[3] ?? "") });
  }
  return hasil.map(({ juta: _, ...n }) => n);
}

/** Nominal tunggal dari balasan pengguna, misalnya "25rb". */
export function bacaNominal(teks: string): number | null {
  const semua = cariNominal(teks);
  const [a, b, gabungan] = semua;
  const nilai = semua.length === 1 ? a! : semua.length === 3 && a! >= 1_000_000 && gabungan === a! + b! ? gabungan : null;
  return nilai !== null && nilai >= NOMINAL_MINIMUM ? nilai : null;
}

export const rupiah = (n: number) => `${n < 0 ? "-" : ""}Rp${Math.abs(n).toLocaleString("id-ID")}`;
