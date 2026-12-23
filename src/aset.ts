import { ambilTanggal, KELUAR, MENABUNG, RAGU } from "./aturan.ts";
import type { Aset, Rekening } from "./model.ts";
import { rupiah, temukanNominal } from "./nominal.ts";
import { POLA_PENANDA, tandaiRekening, nomorPenanda } from "./rekening.ts";
import { tampilTanggal } from "./tanggal.ts";

const PEMBUKA = /^\s*(?:(?:catat|update|perbarui|ada|punya)\s+)*(aset|asset|tabungan)\b[\s:]*/iu;
const KATEGORI: [RegExp, string][] = [
  [/\b(?:emas|logam mulia|antam|lm)\b/iu, "Emas"],
  [/\b(?:reksa ?dana|rd)\b/iu, "Reksa Dana"],
  [/\bsaham\b/iu, "Saham"],
  [/\b(?:deposito|obligasi|sbn|sukuk|ori|crypto|kripto|bitcoin)\b/iu, "Investasi Lain"],
  [/\b(?:bpjs|jht|pensiun|dplk)\b/iu, "BPJS & Pensiun"],
  [/\b(?:rumah|tanah|apartemen|mobil|motor|laptop)\b/iu, "Properti & Kendaraan"],
  [/\bpiutang\b/iu, "Piutang"],
];
export const DANA_TABUNGAN = "Dana Tabungan";

export type AsetBaru = Pick<Aset, "kategori" | "nama" | "lokasi" | "nilai" | "keterangan" | "tanggal">;
export interface HasilAset {
  aset: AsetBaru[];
  /** Baris yang belum lengkap, beserta alasannya. */
  kurang: string[];
}

const rapi = (s: string) => s.replace(POLA_PENANDA, " ").replace(/[()]/g, " ").replace(/\s+/g, " ").replace(/^[\s,.:;=-]+|[\s,.:;=-]+$/g, "").trim();
const judul = (s: string) => s.replace(/\p{L}[\p{L}\p{N}]*/gu, (k) => (/^\p{Ll}/u.test(k) ? k[0]!.toUpperCase() + k.slice(1) : k));
export const kunciAset = (a: { nama: string; lokasi: string }) => `${a.nama}|${a.lokasi}`.toLowerCase();

/** Nilai terakhir setiap aset (nama + lokasi) sampai tanggal tertentu. Aset bernilai nol dianggap sudah habis. */
export function asetTerkini(semua: Aset[], sampai: string): Aset[] {
  const terakhir = new Map<string, Aset>();
  for (const a of semua) {
    if (a.tanggal > sampai) continue;
    const lama = terakhir.get(kunciAset(a));
    if (!lama || a.tanggal >= lama.tanggal) terakhir.set(kunciAset(a), a);
  }
  return [...terakhir.values()].filter((a) => a.nilai > 0);
}

/** null berarti pesan ini bukan catatan aset. */
export function bacaAset(teks: string, k: { hariIni: string; rekening: Rekening[]; lama: Aset[] }): HasilAset | null {
  const pembuka = PEMBUKA.exec(teks);
  if (!pembuka) return null;
  const tegas = !/^tabungan$/iu.test(pembuka[1]!);
  // "tabungan" juga dipakai dalam obrolan, jadi hanya dianggap aset bila ada nilainya dan bukan rencana.
  if (!tegas && (RAGU.test(teks) || MENABUNG.test(teks) || KELUAR.test(teks) || !temukanNominal(teks).some((n) => n.jelas))) return null;

  const isi = tegas ? teks.slice(pembuka[0].length) : teks.slice(pembuka[0].length - pembuka[0].trimStart().length + pembuka[0].trimStart().toLowerCase().indexOf("tabungan"));
  const hasil: HasilAset = { aset: [], kurang: [] };
  for (const baris of isi.split(/\n|;/).filter((b) => b.trim())) {
    const waktu = ambilTanggal(baris, k.hariIni);
    let sisa = waktu.sisa;
    let nilai: number | null = null;
    let keterangan = "";

    const unit = /(\d+(?:[.,]\d+)?)\s*(gram|gr|g|lot|lembar|unit)\b\s*(.*)$/iu.exec(sisa);
    const nominal = (s: string) => temukanNominal(s).filter((n) => n.jelas);
    if (unit) {
      const perUnit = /(?:^|\s)(?:harga|@|x|per)\s*/iu.test(unit[3]!);
      const [harga, ...lain] = nominal(unit[3]!);
      const jumlah = Number(unit[1]!.replace(",", "."));
      if (harga && !lain.length) {
        nilai = perUnit ? Math.round(jumlah * harga.nilai) : harga.nilai;
        keterangan = `${unit[1]} ${unit[2]!.toLowerCase()}${perUnit ? ` × ${rupiah(harga.nilai)}` : ""}`;
        sisa = `${sisa.slice(0, unit.index)} ${unit[3]!.slice(0, harga.mulai)} ${unit[3]!.slice(harga.akhir)}`.replace(/\s(?:harga(?:nya)?|per\s*(?:gram|gr|lot|lembar|unit)?|x)(?=\s|$)|@/giu, " ");
      }
    } else {
      const semua = nominal(sisa);
      if (semua.length === 1) {
        nilai = semua[0]!.nilai;
        // Spasi pengganti nominal dipertahankan agar nama rekening di sekitarnya tetap dikenali.
        sisa = `${sisa.slice(0, semua[0]!.mulai)} , ${sisa.slice(semua[0]!.akhir)}`;
      } else if (semua.length === 0 && /\s(?:rp\.?\s*)?0\b|\b(?:habis|kosong)\b/iu.test(sisa)) {
        nilai = 0;
        sisa = sisa.replace(/\s(?:rp\.?\s*)?0\b|\b(?:sudah |udah )?(?:habis|kosong)\b/giu, " , ");
      }
    }

    const { teks: tertanda, sebutan } = tandaiRekening(sisa, k.rekening);
    let lokasi = sebutan[nomorPenanda(tertanda).at(-1) ?? -1]?.nama ?? "";
    let nama = tertanda;
    if (!lokasi) {
      const bebas = /\s(?:di|lokasi(?:nya)?|disimpan di)\s+(?:bank\s+|rekening\s+)?([\p{L}\p{N}&. ]+?)\s*(?:,|$)/iu.exec(nama);
      if (bebas) {
        lokasi = judul(rapi(bebas[1]!));
        nama = `${nama.slice(0, bebas.index)} ${nama.slice(bebas.index + bebas[0].length)}`;
      }
    }
    nama = rapi(nama).replace(/\s*,\s*/g, " ").replace(/^tabungan\s+(?=dana\b)/iu, "").replace(/\s(?:sekarang|jadi|menjadi|sebesar|senilai|nilai(?:nya)?|total)$/iu, "");
    nama = judul(nama) || "Tabungan";
    const kategori = KATEGORI.find(([pola]) => pola.test(nama))?.[1]
      ?? (!tegas || /\b(?:tabungan|dana|kas|uang|saldo|darurat)\b/iu.test(nama) ? DANA_TABUNGAN : "Lainnya");

    if (!lokasi) {
      const sama = asetTerkini(k.lama, k.hariIni).filter((a) => a.nama.toLowerCase() === nama.toLowerCase());
      if (sama.length === 1) lokasi = sama[0]!.lokasi;
    }
    if (nilai === null) hasil.kurang.push(`${rapi(baris)}: nilainya tidak terbaca (tulis satu nilai per baris)`);
    else if (!lokasi && kategori === DANA_TABUNGAN) hasil.kurang.push(`${rapi(baris)}: lokasinya di mana?`);
    else hasil.aset.push({ kategori, nama: nama.slice(0, 100), lokasi, nilai, keterangan, tanggal: waktu.tanggal ?? k.hariIni });
  }
  if (!hasil.aset.length && !hasil.kurang.length) hasil.kurang.push("Tulis nama, nilai, dan lokasinya");
  return hasil;
}

function kelompokkan(aset: Aset[], kunci: (a: Aset) => string): [string, number][] {
  const m = new Map<string, number>();
  for (const a of aset) m.set(kunci(a), (m.get(kunci(a)) ?? 0) + a.nilai);
  return [...m].sort((a, b) => b[1] - a[1]);
}

export function buatDaftarAset(semua: Aset[], hariIni: string): string {
  const kini = asetTerkini(semua, hariIni);
  if (!kini.length) return "Belum ada aset. Contoh: tabungan dana ketenangan 5jt di BSI";
  const baris = [`🏦 Aset per ${tampilTanggal(hariIni)}`, `Total: ${rupiah(kini.reduce((n, a) => n + a.nilai, 0))}`];
  for (const [kategori, jumlah] of kelompokkan(kini, (a) => a.kategori)) {
    baris.push("", `${kategori}: ${rupiah(jumlah)}`);
    for (const a of kini.filter((x) => x.kategori === kategori).sort((x, y) => y.nilai - x.nilai)) {
      baris.push(`• ${a.nama}${a.lokasi ? ` · ${a.lokasi}` : ""}: ${rupiah(a.nilai)}`);
    }
  }
  baris.push("", "Per lokasi:", ...kelompokkan(kini, (a) => a.lokasi || "Belum diisi").map(([l, n]) => `• ${l}: ${rupiah(n)}`));
  return baris.join("\n");
}

export function kartuAset(a: Aset, lama: Aset[]): string {
  const sebelum = asetTerkini(lama, a.tanggal).find((x) => kunciAset(x) === kunciAset(a));
  const selisih = sebelum ? a.nilai - sebelum.nilai : 0;
  return [
    "✅ Aset tercatat",
    `🏦 ${rupiah(a.nilai)} · ${a.kategori}`,
    `${a.nama}${a.lokasi ? ` · ${a.lokasi}` : ""} · ${tampilTanggal(a.tanggal)}`,
    ...(a.keterangan ? [a.keterangan] : []),
    ...(sebelum ? [`${selisih < 0 ? "Turun" : "Naik"} ${rupiah(Math.abs(selisih))} dari ${tampilTanggal(sebelum.tanggal)}`] : []),
  ].join("\n");
}
