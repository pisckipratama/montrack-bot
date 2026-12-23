import { beforeEach, expect, test } from "vitest";
import { siapkanSheet } from "../src/setup.ts";
import { SheetsPenyimpanan } from "../src/sheets.ts";
import { kat, pos, trx } from "./bantu.ts";

/** Tiruan kecil Google Sheets: cukup untuk range yang dipakai aplikasi. */
class SheetPalsu {
  tab = new Map<string, any[][]>([["Sheet1", []]]);
  id = new Map<string, number>();
  #idTab(t: string) { if (!this.id.has(t)) this.id.set(t, this.id.size); return this.id.get(t)!; }
  opsi: string[] = [];
  grafik = 0;
  gagalSetelahTulis = false;
  gagalSebelumTulis = false;
  #urai(range: string) {
    const m = /^(\w+)!([A-Z])(\d*)(?::([A-Z])(\d*))?$/.exec(range)!;
    const kol = (c: string) => c.charCodeAt(0) - 65;
    return { isi: this.tab.get(m[1]!)!, k1: kol(m[2]!), b1: Number(m[3] || 1), k2: kol(m[4] ?? m[2]!), b2: Number(m[5] || 1e6) };
  }
  spreadsheets = {
    get: async () => ({ data: { sheets: [...this.tab.keys()].map((title) => ({ properties: { title, sheetId: this.#idTab(title) } })) } }),
    batchUpdate: async ({ requestBody: { requests } }: any) => {
      for (const r of requests) {
        if (r.deleteSheet) {
          const t = [...this.tab.keys()].find((x) => this.#idTab(x) === r.deleteSheet.sheetId)!;
          this.tab.delete(t); this.id.delete(t); this.grafik = 0;
        }
        if (r.addSheet) {
          const { title, sheetId } = r.addSheet.properties;
          this.tab.set(title, []); this.id.set(title, sheetId ?? this.id.size);
        }
        if (r.addChart) this.grafik++;
        if (r.deleteDimension) {
          const { sheetId, startIndex, endIndex } = r.deleteDimension.range;
          [...this.tab].find(([t]) => this.#idTab(t) === sheetId)![1].splice(startIndex, endIndex - startIndex);
        }
      }
    },
    values: {
      get: async ({ range }: any) => {
        const { isi, k1, b1, k2, b2 } = this.#urai(range);
        return { data: { values: isi.slice(b1 - 1, b2).map((b) => b.slice(k1, k2 + 1)) } };
      },
      update: async ({ range, requestBody }: any) => {
        const { isi, k1, b1 } = this.#urai(range);
        requestBody.values.forEach((b: any[], i: number) => b.forEach((v, j) => { (isi[b1 - 1 + i] ??= [])[k1 + j] = v; }));
      },
      append: async ({ range, valueInputOption, requestBody }: any) => {
        this.opsi.push(valueInputOption);
        if (this.gagalSebelumTulis) { this.gagalSebelumTulis = false; throw new Error("503"); }
        this.#urai(range).isi.push(...requestBody.values);
        if (this.gagalSetelahTulis) { this.gagalSetelahTulis = false; throw new Error("timeout"); }
      },
      batchUpdate: async ({ requestBody }: any) => {
        for (const d of requestBody.data) { const u = this.#urai(d.range); (u.isi[u.b1 - 1] ??= [])[u.k1] = d.values[0][0]; }
      },
    },
  };
}

let palsu: SheetPalsu;
let s: SheetsPenyimpanan;
const baris = () => palsu.tab.get("Transaksi")!;
beforeEach(async () => {
  palsu = new SheetPalsu();
  await siapkanSheet(palsu as any, "x");
  s = new SheetsPenyimpanan(palsu as any, "x");
});

test("setup aman diulang dan tidak menimpa isi", async () => {
  await s.tambah([trx({})]);
  palsu.tab.get("Kategori")!.push(["Hewan", "pengeluaran", "Life", "Needs", "makanan kucing"]);
  expect(await siapkanSheet(palsu as any, "x")).toEqual(Array(7).fill(expect.stringContaining("tidak diubah")));
  expect(baris()).toHaveLength(2);
  expect((await s.kategori()).at(-1)!.nama).toBe("Hewan");
});

test("setup melengkapi tab Kategori versi lama tanpa mengubah isinya", async () => {
  const lama = palsu.tab.get("Kategori")!.map((b) => b.slice(0, 6));
  lama[1]![4] = "keterangan saya"; lama.push(["Hewan", "pengeluaran", "Life", "Needs", ""]);
  palsu.tab.set("Kategori", lama);
  await siapkanSheet(palsu as any, "x");
  const k = await s.kategori();
  expect(k[0]).toMatchObject({ nama: "Food", keterangan: "keterangan saya" });
  expect(k[0]!.kataKunci).toContain("batagor");
  expect(k.at(-1)).toMatchObject({ nama: "Hewan", kataKunci: [] });
  expect(palsu.grafik).toBe(3);
});

test("setup menambah kolom rekening dan mengganti Ringkasan versi lama saja", async () => {
  await s.tambah([trx({})]);
  palsu.tab.set("Transaksi", baris().map((b) => b.slice(0, 11)));
  palsu.id.set("Ringkasan", 20270101);
  const log = await siapkanSheet(palsu as any, "x");
  expect(log).toContain("Transaksi: kolom rekening ditambahkan");
  expect(log).toContain("Ringkasan: diganti dengan versi baru");
  expect(baris()[0]![11]).toBe("rekening");
  expect(await s.cari("1-1-1")).toEqual(trx({}));
  expect(palsu.id.get("Ringkasan")).toBe(20270104);
  palsu.id.set("Ringkasan", 777);
  expect((await siapkanSheet(palsu as any, "x")).at(-1)).toContain("tidak diubah");
});

test("rekening tersimpan dan bisa diubah", async () => {
  await s.tambah([trx({ rekening: "BNI" })]);
  expect(await s.cari("1-1-1")).toMatchObject({ rekening: "BNI" });
  expect(await s.ubah("1-1-1", { rekening: "GoPay" })).toMatchObject({ rekening: "GoPay", jumlah: 10000 });
  expect((await s.rekening()).map((r) => r.nama)).toContain("SuperBank");
});

test("anggaran: isi baris kosong, ubah periode yang sama, dan tambah baris di periode baru", async () => {
  const jan = { mulai: "2026-12-23", akhir: "2027-01-24" }, feb = { mulai: "2027-01-25", akhir: "2027-02-24" };
  expect(await s.anggaran()).toEqual([]);
  const awal = palsu.tab.get("Anggaran")!.length;
  await s.aturAnggaran("Food", 1000000, jan);
  await s.aturAnggaran("Food", 1200000, jan);
  expect(palsu.tab.get("Anggaran")).toHaveLength(awal);
  await s.aturAnggaran("Food", 1500000, feb);
  expect(await s.anggaran()).toMatchObject([
    { kategori: "Food", jumlah: 1200000, berlakuMulai: "2026-12-23" }, { kategori: "Food", jumlah: 1500000, berlakuMulai: "2027-01-25" },
  ]);
  palsu.tab.get("Anggaran")!.push(["Family", "ibu", 1, "", "", 46379], ["Family", "bapak", 2, "", "", 46379]);
  expect(await s.aturAnggaran("Family", 5, jan)).toBe(false);
});

test("status transfer mengenai baris yang benar", async () => {
  await s.aturAnggaran("Food", 5000, { mulai: "2026-12-23", akhir: "2027-01-24" });
  const [p] = await s.anggaran();
  expect(await s.tandaiTransfer(p!, "2026-12-24")).toBe(true);
  expect(await s.anggaran()).toEqual([pos({ jumlah: 5000, transfer: "2026-12-24", nomor: p!.nomor })]);
  expect(await s.tandaiTransfer(p!, null)).toBe(true);
  expect((await s.anggaran())[0]!.transfer).toBeNull();
  expect(await s.tandaiTransfer({ ...p!, pos: "x" }, "2026-12-24")).toBe(false);
});

test("aset tersimpan sekali dan bisa dihapus", async () => {
  const a = { id: "9-1-1", tanggal: "2027-01-05", kategori: "Dana Tabungan", nama: "Tabungan", lokasi: "Cash", nilai: 3000000, keterangan: "", dicatatOleh: "A", dibuatPada: 0 };
  expect(await s.tambahAset([a])).toBe(true);
  expect(await s.tambahAset([a])).toBe(false);
  expect(await s.aset()).toEqual([a]);
  expect(await s.hapusAset("9-1-1")).toBe(true);
  expect(await s.aset()).toEqual([]);
});

test("menulis RAW dengan tanggal sebagai angka, lalu terbaca sama", async () => {
  await s.tambah([trx({ deskripsi: "=1+1" })]);
  expect(palsu.opsi).toEqual(["RAW"]);
  expect(baris()[1]![1]).toBe(46392);
  expect(await s.cari("1-1-1")).toEqual(trx({ deskripsi: "=1+1" }));
  expect(await s.sudahAda("1-1-")).toBe(true);
  expect(await s.sudahAda("2-1-")).toBe(false);
});

test("kegagalan jaringan tidak menghasilkan baris ganda atau hilang", async () => {
  palsu.gagalSetelahTulis = true;
  await s.tambah([trx({})]);
  palsu.gagalSebelumTulis = true;
  await s.tambah([trx({ id: "1-2-1" })]);
  expect(baris().slice(1).map((b) => b[0])).toEqual(["1-1-1", "1-2-1"]);
});

test("ubah dan hapus mengenai baris yang benar walau bersamaan", async () => {
  await s.tambah(["1", "2", "3", "4"].map((n) => trx({ id: `1-${n}-1`, jumlah: Number(n) * 1000 })));
  const [, , diubah] = await Promise.all([
    s.hapus("1-1-1"), s.hapus("1-3-1"), s.ubah("1-4-1", { jumlah: 9000, tanggal: "2027-01-01", kategori: kat("Emergency Funds") }),
  ]);
  expect(diubah).toMatchObject({ id: "1-4-1", jumlah: 9000, tanggal: "2027-01-01", tipe: "tabungan", kategori: "Emergency Funds" });
  expect(baris().slice(1).map((b) => [b[0], b[3]])).toEqual([["1-2-1", 2000], ["1-4-1", 9000]]);
  expect(await s.hapus("1-1-1")).toBe(false);
  expect(await s.ubah("1-1-1", { jumlah: 1 })).toBeNull();
});

test("tanggal gajian terbaca; isian yang bukan tanggal ditolak", async () => {
  expect((await s.gajian()).slice(0, 2)).toEqual(["2026-12-23", "2027-01-25"]);
  palsu.tab.get("Gajian")!.push([], ["25 Januari"]);
  await expect(s.gajian()).rejects.toThrow("Tab Gajian baris 16");
});

test("baris yang rusak dilaporkan nomornya", async () => {
  await s.tambah([trx({})]);
  baris().push(["x", 46392, "pengeluaran", "Rp15,000", "Food"], [], ["y", 46392, "pengeluaran", "", "Food"]);
  const r = await s.semua();
  expect(r.transaksi).toHaveLength(1);
  expect(r.barisRusak).toEqual([3, 5]);
});
