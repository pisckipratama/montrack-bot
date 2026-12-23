import { auth, sheets, type sheets_v4 } from "@googleapis/sheets";
import type { Aset, Kategori, Penyimpanan, Perubahan, PosAnggaran, Rekening, SumberDana, Tipe, Transaksi } from "./model.ts";
import { dariSerial, keSerial, waktuKeSerial } from "./tanggal.ts";

export const TAB_TRANSAKSI = "Transaksi";
export const TAB_KATEGORI = "Kategori";
export const TAB_GAJIAN = "Gajian";
export const TAB_REKENING = "Rekening";
export const TAB_ANGGARAN = "Anggaran";
export const TAB_ASET = "Aset";
export const KOLOM_TRANSAKSI = [
  "id", "tanggal", "tipe", "jumlah", "kategori", "deskripsi",
  "sumber_dana", "dicatat_oleh", "sumber", "telegram_file_id", "dibuat_pada", "rekening",
];
export const KOLOM_REKENING = ["nama", "jenis", "keterangan", "kata_kunci"];
export const KOLOM_ANGGARAN = ["kategori", "pos", "jumlah", "rekening", "penerima", "berlaku_mulai", "kantong", "transfer_terakhir"];
export const KOLOM_ASET = ["id", "tanggal", "kategori", "nama", "lokasi", "nilai", "keterangan", "dicatat_oleh", "dibuat_pada"];
export const KOLOM_KATEGORI = ["nama", "tipe", "kelompok", "jenis", "keterangan", "rekening", "kata_kunci"];
export const KOLOM_GAJIAN = ["tanggal_gajian", "keterangan"];

const TIPE: readonly string[] = ["pengeluaran", "pemasukan", "tabungan"];
const CACHE_KATEGORI_MS = 60_000;
/** Tombol Telegram hanya memuat 64 byte, termasuk id transaksi. */
const MAKS_BYTE_KATEGORI = 30;

export function buatKlienSheets(): sheets_v4.Sheets {
  const kredensial = new auth.GoogleAuth({ scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
  return sheets({ version: "v4", auth: kredensial, timeout: 15_000 });
}

function keBaris(t: Transaksi): (string | number)[] {
  return [
    t.id, keSerial(t.tanggal), t.tipe, t.jumlah, t.kategori, t.deskripsi,
    t.sumberDana, t.dicatatOleh, t.sumber, "", waktuKeSerial(t.dibuatPada), t.rekening,
  ];
}

function dariBaris(b: unknown[]): Transaksi | null {
  const [id, tanggal, tipe, jumlah, kategori, deskripsi, sumberDana, oleh, sumber, , , rekening] = b;
  if (typeof tanggal !== "number" || typeof jumlah !== "number" || !TIPE.includes(String(tipe)) || !kategori) return null;
  return {
    id: String(id ?? ""),
    tanggal: dariSerial(tanggal),
    tipe: tipe as Tipe,
    jumlah,
    kategori: String(kategori),
    deskripsi: String(deskripsi ?? ""),
    sumberDana: (sumberDana === "tabungan" ? "tabungan" : "bulanan") satisfies SumberDana,
    rekening: String(rekening ?? "").trim(),
    dicatatOleh: String(oleh ?? ""),
    sumber: sumber === "struk" ? "struk" : "teks",
    dibuatPada: 0,
  };
}

const keDaftar = (x: unknown) => String(x ?? "").toLowerCase().split(",").map((k) => k.trim()).filter(Boolean);

export class SheetsPenyimpanan implements Penyimpanan {
  readonly #api: sheets_v4.Sheets;
  readonly #spreadsheetId: string;
  #cache: { isi: Kategori[]; sampai: number } | null = null;
  #cacheRekening: { isi: Rekening[]; sampai: number } | null = null;
  #antrean: Promise<unknown> = Promise.resolve();

  constructor(api: sheets_v4.Sheets, spreadsheetId: string) {
    this.#api = api;
    this.#spreadsheetId = spreadsheetId;
  }

  /** Perubahan dijalankan satu per satu supaya nomor baris tidak bergeser di tengah jalan. */
  #bergiliran<T>(kerja: () => Promise<T>): Promise<T> {
    const hasil = this.#antrean.then(kerja);
    this.#antrean = hasil.catch(() => {});
    return hasil;
  }

  async #baca(range: string): Promise<unknown[][]> {
    const r = await this.#api.spreadsheets.values.get({
      spreadsheetId: this.#spreadsheetId,
      range,
      valueRenderOption: "UNFORMATTED_VALUE",
      dateTimeRenderOption: "SERIAL_NUMBER",
    });
    return r.data.values ?? [];
  }

  /** Nomor baris sheet (mulai dari 1), atau null. */
  async #nomorBaris(id: string, tab = TAB_TRANSAKSI): Promise<number | null> {
    const i = (await this.#baca(`${tab}!A:A`)).findIndex((b) => b[0] === id);
    return i < 1 ? null : i + 1;
  }

  async kategori(): Promise<Kategori[]> {
    if (this.#cache && this.#cache.sampai > Date.now()) return this.#cache.isi;
    const isi: Kategori[] = [];
    for (const [i, b] of (await this.#baca(`${TAB_KATEGORI}!A2:G`)).entries()) {
      const nama = String(b[0] ?? "").trim();
      const tipe = String(b[1] ?? "").trim().toLowerCase();
      if (!nama) continue;
      if (!TIPE.includes(tipe)) throw new Error(`Tab Kategori baris ${i + 2}: tipe "${tipe}" tidak dikenal`);
      if (Buffer.byteLength(nama) > MAKS_BYTE_KATEGORI) throw new Error(`Tab Kategori baris ${i + 2}: nama terlalu panjang`);
      isi.push({
        nama, tipe: tipe as Tipe, kelompok: String(b[2] ?? ""), keterangan: String(b[4] ?? ""), rekening: String(b[5] ?? "").trim(),
        kataKunci: keDaftar(b[6]),
      });
    }
    if (isi.length === 0) throw new Error("Tab Kategori kosong. Jalankan: npm run setup");
    this.#cache = { isi, sampai: Date.now() + CACHE_KATEGORI_MS };
    return isi;
  }

  async gajian(): Promise<string[]> {
    const hasil: string[] = [];
    for (const [i, [tanggal]] of (await this.#baca(`${TAB_GAJIAN}!A2:A`)).entries()) {
      if (tanggal === undefined || tanggal === null || tanggal === "") continue;
      if (typeof tanggal !== "number") throw new Error(`Tab ${TAB_GAJIAN} baris ${i + 2}: "${tanggal}" bukan tanggal`);
      hasil.push(dariSerial(tanggal));
    }
    return hasil;
  }

  async semua() {
    const transaksi: Transaksi[] = [];
    const barisRusak: number[] = [];
    for (const [i, b] of (await this.#baca(`${TAB_TRANSAKSI}!A2:L`)).entries()) {
      if (b.every((x) => x === "" || x === null)) continue;
      const t = dariBaris(b);
      if (t) transaksi.push(t);
      else barisRusak.push(i + 2);
    }
    return { transaksi, barisRusak };
  }

  async cari(id: string) {
    const baris = await this.#nomorBaris(id);
    if (!baris) return null;
    return dariBaris((await this.#baca(`${TAB_TRANSAKSI}!A${baris}:L${baris}`))[0] ?? []);
  }

  async sudahAda(awalanId: string) {
    return (await this.#baca(`${TAB_TRANSAKSI}!A:A`)).some((b) => String(b[0] ?? "").startsWith(awalanId));
  }

  tambah(transaksi: Transaksi[]) {
    return this.#bergiliran(() => this.#tambahBaris(`${TAB_TRANSAKSI}!A:L`, transaksi.map(keBaris), () => this.#nomorBaris(transaksi[0]!.id)));
  }

  async #tambahBaris(range: string, values: (string | number)[][], sudahTertulis: () => Promise<unknown>) {
    const kirim = () =>
      this.#api.spreadsheets.values.append({
        spreadsheetId: this.#spreadsheetId,
        range,
        valueInputOption: "RAW",
        insertDataOption: "OVERWRITE", // baris kosong sudah berformat tanggal dan angka
        requestBody: { values },
      });
    try {
      await kirim();
    } catch {
      // Jawaban bisa hilang walaupun data sudah tertulis, jadi cek dulu sebelum mengulang.
      if (!(await sudahTertulis())) await kirim();
    }
  }

  ubah(id: string, p: Perubahan) {
    return this.#bergiliran(async () => {
      const baris = await this.#nomorBaris(id);
      if (!baris) return null;
      const data: sheets_v4.Schema$ValueRange[] = [];
      const isi = (kolom: string, nilai: string | number) =>
        data.push({ range: `${TAB_TRANSAKSI}!${kolom}${baris}`, values: [[nilai]] });
      if (p.tanggal !== undefined) isi("B", keSerial(p.tanggal));
      if (p.jumlah !== undefined) isi("D", p.jumlah);
      if (p.rekening !== undefined) isi("L", p.rekening);
      if (p.kategori) {
        isi("C", p.kategori.tipe);
        isi("E", p.kategori.nama);
        if (p.kategori.tipe !== "pengeluaran") isi("G", "bulanan");
      }
      await this.#api.spreadsheets.values.batchUpdate({
        spreadsheetId: this.#spreadsheetId,
        requestBody: { valueInputOption: "RAW", data },
      });
      return dariBaris((await this.#baca(`${TAB_TRANSAKSI}!A${baris}:L${baris}`))[0] ?? []);
    });
  }

  hapus(id: string) {
    return this.#hapusBaris(id, TAB_TRANSAKSI);
  }

  hapusAset(id: string) {
    return this.#hapusBaris(id, TAB_ASET);
  }

  async rekening(): Promise<Rekening[]> {
    if (this.#cacheRekening && this.#cacheRekening.sampai > Date.now()) return this.#cacheRekening.isi;
    const isi: Rekening[] = [];
    for (const [i, b] of (await this.#baca(`${TAB_REKENING}!A2:D`)).entries()) {
      const nama = String(b[0] ?? "").trim();
      if (!nama) continue;
      if (Buffer.byteLength(nama) > MAKS_BYTE_KATEGORI) throw new Error(`Tab ${TAB_REKENING} baris ${i + 2}: nama terlalu panjang`);
      isi.push({ nama, kataKunci: keDaftar(b[3]) });
    }
    this.#cacheRekening = { isi, sampai: Date.now() + CACHE_KATEGORI_MS };
    return isi;
  }

  async #barisAnggaran() {
    return (await this.#baca(`${TAB_ANGGARAN}!A2:H`)).map((b, i) => ({ nomor: i + 2, kategori: String(b[0] ?? "").trim(), isi: b, jumlah: b[2], mulai: b[5] }));
  }

  async anggaran(): Promise<PosAnggaran[]> {
    return (await this.#barisAnggaran()).flatMap(({ nomor, isi, kategori, jumlah, mulai }) =>
      kategori && typeof jumlah === "number" && jumlah >= 0 && typeof mulai === "number"
        ? [{
            kategori, jumlah, berlakuMulai: dariSerial(mulai), pos: String(isi[1] ?? ""), rekening: String(isi[3] ?? ""), penerima: String(isi[4] ?? ""),
            kantong: String(isi[6] ?? ""), transfer: typeof isi[7] === "number" ? dariSerial(isi[7]) : null, nomor,
          }]
        : [],
    );
  }

  tandaiTransfer(pos: PosAnggaran, tanggal: string | null) {
    return this.#bergiliran(async () => {
      const kini = (await this.anggaran()).find((p) => p.nomor === pos.nomor);
      if (!kini || kini.kategori !== pos.kategori || kini.pos !== pos.pos || kini.berlakuMulai !== pos.berlakuMulai) return false;
      await this.#api.spreadsheets.values.update({
        spreadsheetId: this.#spreadsheetId, range: `${TAB_ANGGARAN}!H${pos.nomor}`, valueInputOption: "RAW",
        requestBody: { values: [[tanggal ? keSerial(tanggal) : ""]] },
      });
      return true;
    });
  }

  aturAnggaran(kategori: string, jumlah: number, periode: { mulai: string; akhir: string }) {
    return this.#bergiliran(async () => {
      const milik = (await this.#barisAnggaran()).filter((b) => b.kategori === kategori && typeof b.mulai === "number" && b.mulai <= keSerial(periode.akhir));
      const terbaru = Math.max(0, ...milik.map((b) => b.mulai as number));
      const berlaku = milik.filter((b) => b.mulai === terbaru);
      if (berlaku.length > 1) return false;
      const lama = berlaku[0];
      if (lama && terbaru >= keSerial(periode.mulai)) {
        await this.#api.spreadsheets.values.update({
          spreadsheetId: this.#spreadsheetId, range: `${TAB_ANGGARAN}!C${lama.nomor}`, valueInputOption: "RAW", requestBody: { values: [[jumlah]] },
        });
        return true;
      }
      // Periode lama tetap memakai angka lamanya, jadi perubahan ditulis sebagai baris baru.
      const [, pos = "", , rekening = "", penerima = "", , kantong = ""] = (lama?.isi ?? []) as string[];
      const mulai = keSerial(periode.mulai);
      await this.#tambahBaris(`${TAB_ANGGARAN}!A:H`, [[kategori, pos, jumlah, rekening, penerima, mulai, kantong, ""]], async () =>
        (await this.#barisAnggaran()).some((b) => b.kategori === kategori && b.mulai === mulai));
      return true;
    });
  }

  async aset(): Promise<Aset[]> {
    return (await this.#baca(`${TAB_ASET}!A2:I`)).flatMap(([id, tanggal, kategori, nama, lokasi, nilai, keterangan, oleh]) =>
      typeof tanggal === "number" && typeof nilai === "number"
        ? [{
            id: String(id ?? ""), tanggal: dariSerial(tanggal), kategori: String(kategori ?? ""), nama: String(nama ?? ""), lokasi: String(lokasi ?? ""),
            nilai, keterangan: String(keterangan ?? ""), dicatatOleh: String(oleh ?? ""), dibuatPada: 0,
          }]
        : [],
    );
  }

  tambahAset(aset: Aset[]) {
    return this.#bergiliran(async () => {
      const ada = () => this.#nomorBaris(aset[0]!.id, TAB_ASET);
      if (await ada()) return false;
      const isi = aset.map((a) => [a.id, keSerial(a.tanggal), a.kategori, a.nama, a.lokasi, a.nilai, a.keterangan, a.dicatatOleh, waktuKeSerial(a.dibuatPada)]);
      await this.#tambahBaris(`${TAB_ASET}!A:I`, isi, ada);
      return true;
    });
  }

  #hapusBaris(id: string, tab: string) {
    return this.#bergiliran(async () => {
      const baris = await this.#nomorBaris(id, tab);
      if (!baris) return false;
      const info = await this.#api.spreadsheets.get({ spreadsheetId: this.#spreadsheetId, fields: "sheets.properties" });
      const sheetId = info.data.sheets?.find((s) => s.properties?.title === tab)?.properties?.sheetId;
      if (sheetId === undefined || sheetId === null) throw new Error(`Tab ${tab} tidak ditemukan`);
      await this.#api.spreadsheets.batchUpdate({
        spreadsheetId: this.#spreadsheetId,
        requestBody: {
          requests: [{ deleteDimension: { range: { sheetId, dimension: "ROWS", startIndex: baris - 1, endIndex: baris } } }],
        },
      });
      return true;
    });
  }
}
