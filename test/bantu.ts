import { GAJIAN_AWAL } from "../src/gajianAwal.ts";
import { KATA_KUNCI_AWAL } from "../src/kataKunciAwal.ts";
import { KATEGORI_AWAL } from "../src/kategoriAwal.ts";
import type { Aset, Kategori, Penyimpanan, Perubahan, PosAnggaran, Rekening, Tipe, Transaksi } from "../src/model.ts";
import { REKENING_AWAL } from "../src/rekening.ts";

export const KATEGORI: Kategori[] = KATEGORI_AWAL.map(([nama, tipe, kelompok, , keterangan]) => ({
  nama: nama!, tipe: tipe as Tipe, kelompok: kelompok!, keterangan: keterangan!, rekening: "", kataKunci: KATA_KUNCI_AWAL[nama!]!.split(", "),
}));
export const REKENING: Rekening[] = REKENING_AWAL.map(([nama, , , k]) => ({ nama: nama!, kataKunci: k!.split(", ").filter(Boolean) }));
export const kat = (nama: string) => KATEGORI.find((k) => k.nama === nama)!;

export const trx = (isi: Partial<Transaksi>): Transaksi => ({
  id: "1-1-1", tanggal: "2027-01-05", tipe: "pengeluaran", jumlah: 10000, kategori: "Food", deskripsi: "batagor",
  sumberDana: "bulanan", rekening: "", dicatatOleh: "A", sumber: "teks", dibuatPada: 0, ...isi,
});

export const pos = (isi: Partial<PosAnggaran>): PosAnggaran => ({
  kategori: "Food", jumlah: 1000, berlakuMulai: "2026-12-23", pos: "", rekening: "", penerima: "", kantong: "", transfer: null, nomor: 2, ...isi,
});

export class MemoriPenyimpanan implements Penyimpanan {
  isi: Transaksi[] = [];
  gagalTambah = false;
  pos: PosAnggaran[] = [];
  daftarAset: Aset[] = [];
  async rekening() { return REKENING; }
  async anggaran() { return this.pos; }
  async aturAnggaran(kategori: string, jumlah: number, p: { mulai: string }) { this.pos.push(pos({ kategori, jumlah, berlakuMulai: p.mulai, nomor: this.pos.length + 2 })); return true; }
  async tandaiTransfer(p: PosAnggaran, tanggal: string | null) { const x = this.pos.find((y) => y.nomor === p.nomor); if (!x) return false; x.transfer = tanggal; return true; }
  async aset() { return [...this.daftarAset]; }
  async tambahAset(a: Aset[]) { if (this.daftarAset.some((x) => x.id === a[0]!.id)) return false; this.daftarAset.push(...a); return true; }
  async hapusAset(id: string) { const n = this.daftarAset.length; this.daftarAset = this.daftarAset.filter((a) => a.id !== id); return this.daftarAset.length < n; }
  async kategori() { return KATEGORI; }
  async gajian() { return GAJIAN_AWAL.map(([t]) => t); }
  async semua() { return { transaksi: this.isi, barisRusak: [] }; }
  async cari(id: string) { return this.isi.find((t) => t.id === id) ?? null; }
  async sudahAda(a: string) { return this.isi.some((t) => t.id.startsWith(a)); }
  async tambah(t: Transaksi[]) { if (this.gagalTambah) throw new Error("sheet mati"); this.isi.push(...t); }
  async ubah(id: string, p: Perubahan) {
    const t = await this.cari(id);
    if (!t) return null;
    if (p.tanggal) t.tanggal = p.tanggal;
    if (p.rekening !== undefined) t.rekening = p.rekening;
    if (p.jumlah) t.jumlah = p.jumlah;
    if (p.kategori) { t.kategori = p.kategori.nama; t.tipe = p.kategori.tipe; }
    return t;
  }
  async hapus(id: string) {
    const n = this.isi.length;
    this.isi = this.isi.filter((t) => t.id !== id);
    return this.isi.length < n;
  }
}
