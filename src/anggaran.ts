import { createHash } from "node:crypto";
import type { Kategori, PosAnggaran, Transaksi } from "./model.ts";
import { rupiah } from "./nominal.ts";
import type { Periode } from "./periode.ts";
import { tampilTanggal } from "./tanggal.ts";

/**
 * Pos yang berlaku pada satu periode. Untuk tiap kategori dipakai tanggal berlaku_mulai terbaru yang tidak
 * melewati akhir periode, jadi anggaran lama otomatis terbawa ke periode berikutnya.
 */
export function posBerlaku(semua: PosAnggaran[], periode: Periode): PosAnggaran[] {
  const mulai = new Map<string, string>();
  for (const p of semua) {
    if (p.berlakuMulai <= periode.akhir && p.berlakuMulai > (mulai.get(p.kategori) ?? "")) mulai.set(p.kategori, p.berlakuMulai);
  }
  return semua.filter((p) => p.berlakuMulai === mulai.get(p.kategori));
}

export interface StatusAnggaran { kategori: string; anggaran: number; terpakai: number }

export function statusAnggaran(transaksi: Transaksi[], pos: PosAnggaran[], periode: Periode): StatusAnggaran[] {
  const hasil = new Map<string, StatusAnggaran>();
  for (const p of posBerlaku(pos, periode)) {
    const s = hasil.get(p.kategori) ?? { kategori: p.kategori, anggaran: 0, terpakai: 0 };
    s.anggaran += p.jumlah;
    hasil.set(p.kategori, s);
  }
  for (const t of transaksi) {
    const s = hasil.get(t.kategori);
    // Yang dibayar dari tabungan tidak memotong anggaran bulanan.
    if (s && t.tanggal >= periode.mulai && t.tanggal <= periode.akhir && t.sumberDana === "bulanan") s.terpakai += t.jumlah;
  }
  return [...hasil.values()];
}

const persen = (s: StatusAnggaran) => (s.anggaran ? Math.round((s.terpakai / s.anggaran) * 100) : s.terpakai ? 100 : 0);

/** Baris sisa anggaran untuk balasan bot. Peringatan hanya muncul pada transaksi yang melewati batas 80% atau 100%. */
export function barisSisa(t: Transaksi, s: StatusAnggaran | undefined, baru: boolean): string[] {
  if (!s || t.sumberDana === "tabungan") return [];
  if (t.tipe === "tabungan") return [`🎯 Target ${s.kategori}: ${rupiah(s.terpakai)} dari ${rupiah(s.anggaran)}`];
  const sisa = s.anggaran - s.terpakai;
  const baris = [sisa >= 0 ? `📒 Sisa ${s.kategori}: ${rupiah(sisa)} dari ${rupiah(s.anggaran)}` : `📒 ${s.kategori} lewat anggaran ${rupiah(-sisa)}`];
  const melewati = (batas: number) => s.terpakai >= s.anggaran * batas && s.terpakai - t.jumlah < s.anggaran * batas;
  if (baru && melewati(1)) baris.push(`🚨 Anggaran ${s.kategori} sudah habis`);
  else if (baru && melewati(0.8)) baris.push(`⚠️ Anggaran ${s.kategori} sudah terpakai ${persen(s)}%`);
  return baris;
}

export function buatDaftarAnggaran(transaksi: Transaksi[], pos: PosAnggaran[], kategori: Kategori[], periode: Periode): string {
  const tipe = new Map(kategori.map((k) => [k.nama, k.tipe]));
  const semua = statusAnggaran(transaksi, pos, periode);
  const contoh = "Ubah dengan: /anggaran food 1,5jt";
  if (!semua.length) return `Anggaran belum diisi.\n${contoh}`;
  const baris = [`📒 Anggaran ${tampilTanggal(periode.mulai)} – ${tampilTanggal(periode.akhir)}`];
  const keluar = semua.filter((s) => tipe.get(s.kategori) !== "tabungan");
  const tabung = semua.filter((s) => tipe.get(s.kategori) === "tabungan");
  const jumlah = (d: StatusAnggaran[], k: "anggaran" | "terpakai") => d.reduce((n, s) => n + s[k], 0);
  if (keluar.length) {
    const [a, p] = [jumlah(keluar, "anggaran"), jumlah(keluar, "terpakai")];
    baris.push(`Total: ${rupiah(a)}, sisa ${rupiah(a - p)}`, "");
    for (const s of keluar.sort((x, y) => persen(y) - persen(x))) {
      const n = persen(s);
      baris.push(`${n >= 100 ? "🔴" : n >= 80 ? "🟡" : "🟢"} ${s.kategori}: sisa ${rupiah(s.anggaran - s.terpakai)} (${n}% terpakai)`);
    }
  }
  if (tabung.length) baris.push("", "Target tabungan:", ...tabung.map((s) => `🎯 ${s.kategori}: ${rupiah(s.terpakai)} dari ${rupiah(s.anggaran)}`));
  return [...baris, "", contoh].join("\n");
}

/** Mencari kategori dari tulisan pengguna: nama persis dulu, lalu awalan yang hanya cocok dengan satu kategori. */
export function kategoriDariNama(nama: string, kategori: Kategori[]): Kategori | null {
  const n = nama.trim().toLowerCase();
  if (!n) return null;
  const persis = kategori.find((k) => k.nama.toLowerCase() === n);
  const awalan = kategori.filter((k) => k.nama.toLowerCase().startsWith(n));
  return persis ?? (awalan.length === 1 ? awalan[0]! : null);
}

export const sudahTransfer = (p: PosAnggaran, periode: Periode) => p.transfer !== null && p.transfer >= periode.mulai && p.transfer <= periode.akhir;

/** Tanda pendek untuk tombol, supaya tombol lama tidak mengenai pos lain setelah baris di sheet bergeser. */
export const kunciPos = (p: PosAnggaran) => createHash("sha256").update(`${p.kategori}|${p.pos}|${p.berlakuMulai}`).digest("hex").slice(0, 10);

export function buatDaftarAlokasi(semua: PosAnggaran[], periode: Periode): string {
  const pos = posBerlaku(semua, periode).filter((p) => p.jumlah > 0);
  if (!pos.length) return "Anggaran belum diisi. Isi kolom jumlah di tab Anggaran.";
  const jumlah = (d: PosAnggaran[]) => d.reduce((n, p) => n + p.jumlah, 0);
  const baris = [
    `💸 Alokasi ${tampilTanggal(periode.mulai)} – ${tampilTanggal(periode.akhir)}`,
    `Sudah ditransfer: ${rupiah(jumlah(pos.filter((p) => sudahTransfer(p, periode))))} dari ${rupiah(jumlah(pos))}`,
  ];
  for (const penerima of new Set(pos.map((p) => p.penerima))) {
    const milik = pos.filter((p) => p.penerima === penerima);
    baris.push("", `${penerima || "Penerima belum diisi"}: ${rupiah(jumlah(milik))}`);
    for (const p of milik) {
      const tujuan = [p.rekening, p.kantong].filter(Boolean).join(", ");
      baris.push(`${sudahTransfer(p, periode) ? "✅" : "⬜"} ${p.pos || p.kategori}: ${rupiah(p.jumlah)}${tujuan ? ` · ${tujuan}` : ""}`);
    }
  }
  return [...baris, "", "Tekan tombol untuk menandai yang sudah ditransfer."].join("\n");
}
