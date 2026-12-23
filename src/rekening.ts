import type { Rekening } from "./model.ts";

/** nama, jenis, keterangan, kata_kunci. Hanya dipakai saat setup; sesudahnya tab Rekening yang berlaku. */
export const REKENING_AWAL: string[][] = [
  ["BNI", "Bank", "", ""],
  ["Mandiri", "Bank", "", "livin"],
  ["Jago", "Bank", "", "bank jago"],
  ["SuperBank", "Bank", "", "super bank"],
  ["BSI", "Bank", "", "byond"],
  ["GoPay", "E-wallet", "", "go pay, go-pay"],
  ["DANA", "E-wallet", "", ""],
  ["Cash", "Tunai", "", "tunai, kas"],
];

/** Nama yang juga kata biasa ("dana darurat", "ayam jago"), jadi perlu petunjuk lebih jelas. */
const KATA_BIASA = new Set(["dana", "jago"]);
const KUAT = "pakai|pake|pakek|pk|via|lewat";
const LEMAH = "dari|dr|by|dengan|dgn|di|ke";
const ISI_SALDO = "topup|top up|isi|isi saldo|isi ulang";
/** Yang boleh mengikuti nama rekening: akhir kalimat, tanda baca, nominal, atau kata sambung. */
const SESUDAH = /^\s*(?:$|[,.;:()+\n\ue100-\ue1ff]|rp|\d|(?:beli|bayar|buat|untuk|utk|ke|dari|dr|di|pakai|pake|via|lewat|tgl|tanggal|kemarin|kemaren|tadi|hari|dan)\b)/iu;
const NOMINAL_DI_DEPAN = /\d[\d.,]*\s*(?:ribu|rebu|rb|k|juta|jt)?\s*$/iu;

export interface Sebutan {
  nama: string;
  arah: "dari" | "ke";
  /** Tulisan aslinya, untuk dikembalikan ke deskripsi bila ternyata bukan sumber dana. */
  asli: string;
}

const aman = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
const PENANDA = 0xe100;
export const POLA_PENANDA = /[\ue100-\ue1ff]/gu;

/** Mengganti setiap sebutan rekening dengan satu penanda, supaya posisinya tetap diketahui saat pesan dipecah. */
export function tandaiRekening(teks: string, daftar: Rekening[]): { teks: string; sebutan: Sebutan[] } {
  const sebutan: Sebutan[] = [];
  const kata = daftar.flatMap((r) => [r.nama, ...r.kataKunci].map((k) => ({ nama: r.nama, kata: k }))).sort((a, b) => b.kata.length - a.kata.length);
  let hasil = teks;
  for (const { nama, kata: k } of kata) {
    const pola = new RegExp(
      `(?<![\\p{L}\\p{N}-])(?:(?:ambil\\s+)?(${KUAT}|${LEMAH})\\s+)?((?:(?:rekening|rek|bank|saldo|uang|debit|qris)\\s+)*)${aman(k)}(?![\\p{L}\\p{N}-])`, "giu");
    hasil = hasil.replace(pola, (asli: string, depan: string | undefined, jenis: string, posisi: number, utuh: string) => {
      const sebelum = utuh.slice(0, posisi);
      const lanjutan = SESUDAH.test(utuh.slice(posisi + asli.length));
      const biasa = KATA_BIASA.has(k.toLowerCase());
      const kuat = depan && new RegExp(`^(?:${KUAT})$`, "iu").test(depan);
      const isiSaldo = new RegExp(`(?:^|\\s)(?:${ISI_SALDO})\\s*$`, "iu").test(sebelum);
      const diterima = biasa
        ? lanjutan && Boolean(depan || jenis || isiSaldo || NOMINAL_DI_DEPAN.test(sebelum))
        : kuat || jenis ? true : lanjutan;
      if (!diterima || sebutan.length > 200) return asli;
      sebutan.push({ nama, arah: isiSaldo || /^(?:ke|di)$/iu.test(depan ?? "") ? "ke" : "dari", asli });
      return ` ${String.fromCharCode(PENANDA + sebutan.length - 1)} `;
    });
  }
  return { teks: hasil, sebutan };
}

export const nomorPenanda = (s: string): number[] => [...s.matchAll(POLA_PENANDA)].map((m) => m[0].charCodeAt(0) - PENANDA);

/** Hanya memindahkan uang sendiri: "topup gopay 100rb", "transfer dari BNI ke Jago 1jt", "tarik tunai 500rb". */
export function pindahUang(deskripsi: string, adaRekening: boolean): boolean {
  const sisa = deskripsi.replace(POLA_PENANDA, " ").replace(/\s+/g, " ").trim();
  if (/^(?:tarik|ambil) (?:uang )?(?:tunai|cash)$|^tarik$/iu.test(sisa)) return true;
  return adaRekening && /^(?:topup|top up|isi(?: saldo| ulang)?|saldo|pindah(?:kan|in)?|transfer|tf|kirim|tarik)(?: (?:uang|saldo|dana|tunai|cash))*$/iu.test(sisa);
}
