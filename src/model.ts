export type Tipe = "pengeluaran" | "pemasukan" | "tabungan";
export type SumberDana = "bulanan" | "tabungan";

export interface Kategori {
  nama: string;
  tipe: Tipe;
  kelompok: string;
  keterangan: string;
  kataKunci: string[];
  /** Rekening yang dipakai bila pesan tidak menyebutkannya; boleh kosong. */
  rekening: string;
}

export interface Rekening {
  nama: string;
  kataKunci: string[];
}

export interface PosAnggaran {
  kategori: string;
  jumlah: number;
  berlakuMulai: string;
  /** Nama pos di dalam kategori, misalnya "netflix"; boleh kosong. */
  pos: string;
  rekening: string;
  penerima: string;
  kantong: string;
  /** Tanggal terakhir pos ini ditandai sudah ditransfer, atau null. */
  transfer: string | null;
  /** Nomor baris di tab Anggaran. */
  nomor: number;
}

/** Satu catatan nilai aset pada satu tanggal. Catatan terbaru untuk nama dan lokasi yang sama yang berlaku. */
export interface Aset {
  id: string;
  tanggal: string;
  kategori: string;
  nama: string;
  lokasi: string;
  nilai: number;
  keterangan: string;
  dicatatOleh: string;
  dibuatPada: number;
}

export interface Transaksi {
  id: string;
  tanggal: string;
  tipe: Tipe;
  jumlah: number;
  kategori: string;
  deskripsi: string;
  sumberDana: SumberDana;
  /** Asal uang untuk pengeluaran, atau tempat uangnya masuk untuk pemasukan dan tabungan. Kosong bila belum diisi. */
  rekening: string;
  dicatatOleh: string;
  sumber: "teks" | "struk";
  dibuatPada: number;
}

export interface Perubahan {
  tanggal?: string;
  jumlah?: number;
  kategori?: Kategori;
  rekening?: string;
}

export interface Penyimpanan {
  kategori(): Promise<Kategori[]>;
  /** Tanggal gajian (YYYY-MM-DD) dari tab Gajian. */
  gajian(): Promise<string[]>;
  /** Baris yang tidak bisa dibaca (misalnya nominal berupa teks) dihitung, bukan dibuang diam-diam. */
  semua(): Promise<{ transaksi: Transaksi[]; barisRusak: number[] }>;
  cari(id: string): Promise<Transaksi | null>;
  sudahAda(awalanId: string): Promise<boolean>;
  tambah(transaksi: Transaksi[]): Promise<void>;
  ubah(id: string, perubahan: Perubahan): Promise<Transaksi | null>;
  hapus(id: string): Promise<boolean>;
  rekening(): Promise<Rekening[]>;
  anggaran(): Promise<PosAnggaran[]>;
  /** false bila kategori punya beberapa pos, sehingga harus diubah di sheet. */
  aturAnggaran(kategori: string, jumlah: number, periode: { mulai: string; akhir: string }): Promise<boolean>;
  /** false bila baris itu sudah berubah sejak daftarnya ditampilkan. */
  tandaiTransfer(pos: PosAnggaran, tanggal: string | null): Promise<boolean>;
  aset(): Promise<Aset[]>;
  /** false bila catatan dengan id itu sudah ada. */
  tambahAset(aset: Aset[]): Promise<boolean>;
  hapusAset(id: string): Promise<boolean>;
}
