import { beforeEach, expect, test } from "vitest";
import { setupSheets } from "../src/setup.ts";
import { SheetsStorage } from "../src/sheets.ts";
import { categoryByName, makeBudgetItem, makeTransaction } from "./helpers.ts";

/** Tiruan kecil Google Sheets: cukup untuk range yang dipakai aplikasi. */
class FakeSheets {
  tab = new Map<string, any[][]>([["Sheet1", []]]);
  id = new Map<string, number>();
  #sheetIdOf(t: string) { if (!this.id.has(t)) this.id.set(t, this.id.size); return this.id.get(t)!; }
  writeOptions: string[] = [];
  chartCount = 0;
  failAfterWrite = false;
  failBeforeWrite = false;
  #parseRange(range: string) {
    const m = /^(\w+)!([A-Z])(\d*)(?::([A-Z])(\d*))?$/.exec(range)!;
    const columnIndexOf = (c: string) => c.charCodeAt(0) - 65;
    return { rows: this.tab.get(m[1]!)!, k1: columnIndexOf(m[2]!), b1: Number(m[3] || 1), k2: columnIndexOf(m[4] ?? m[2]!), b2: Number(m[5] || 1e6) };
  }
  spreadsheets = {
    get: async () => ({ data: { sheets: [...this.tab.keys()].map((title) => ({ properties: { title, sheetId: this.#sheetIdOf(title) } })) } }),
    batchUpdate: async ({ requestBody: { requests } }: any) => {
      for (const r of requests) {
        if (r.deleteSheet) {
          const t = [...this.tab.keys()].find((x) => this.#sheetIdOf(x) === r.deleteSheet.sheetId)!;
          this.tab.delete(t); this.id.delete(t); this.chartCount = 0;
        }
        if (r.addSheet) {
          const { title, sheetId } = r.addSheet.properties;
          this.tab.set(title, []); this.id.set(title, sheetId ?? this.id.size);
        }
        if (r.addChart) this.chartCount++;
        if (r.deleteDimension) {
          const { sheetId, startIndex, endIndex } = r.deleteDimension.range;
          [...this.tab].find(([t]) => this.#sheetIdOf(t) === sheetId)![1].splice(startIndex, endIndex - startIndex);
        }
      }
    },
    values: {
      get: async ({ range }: any) => {
        const { rows, k1, b1, k2, b2 } = this.#parseRange(range);
        return { data: { values: rows.slice(b1 - 1, b2).map((b) => b.slice(k1, k2 + 1)) } };
      },
      update: async ({ range, requestBody }: any) => {
        const { rows, k1, b1 } = this.#parseRange(range);
        requestBody.values.forEach((b: any[], i: number) => b.forEach((v, j) => { (rows[b1 - 1 + i] ??= [])[k1 + j] = v; }));
      },
      append: async ({ range, valueInputOption, requestBody }: any) => {
        this.writeOptions.push(valueInputOption);
        if (this.failBeforeWrite) { this.failBeforeWrite = false; throw new Error("503"); }
        this.#parseRange(range).rows.push(...requestBody.values);
        if (this.failAfterWrite) { this.failAfterWrite = false; throw new Error("timeout"); }
      },
      batchUpdate: async ({ requestBody }: any) => {
        for (const d of requestBody.data) { const u = this.#parseRange(d.range); (u.rows[u.b1 - 1] ??= [])[u.k1] = d.values[0][0]; }
      },
    },
  };
}

let fakeSheets: FakeSheets;
let s: SheetsStorage;
const transactionRows = () => fakeSheets.tab.get("Transaksi")!;
beforeEach(async () => {
  fakeSheets = new FakeSheets();
  await setupSheets(fakeSheets as any, "x");
  s = new SheetsStorage(fakeSheets as any, "x");
});

test("setup aman diulang dan tidak menimpa isi", async () => {
  await s.addTransactions([makeTransaction({})]);
  fakeSheets.tab.get("Kategori")!.push(["Hewan", "pengeluaran", "Life", "Needs", "makanan kucing"]);
  expect(await setupSheets(fakeSheets as any, "x")).toEqual(Array(7).fill(expect.stringContaining("tidak diubah")));
  expect(transactionRows()).toHaveLength(2);
  expect((await s.getCategories()).at(-1)!.name).toBe("Hewan");
});

test("setup melengkapi tab Kategori versi lama tanpa mengubah isinya", async () => {
  const oldRows = fakeSheets.tab.get("Kategori")!.map((b) => b.slice(0, 6));
  oldRows[1]![4] = "keterangan saya"; oldRows.push(["Hewan", "pengeluaran", "Life", "Needs", ""]);
  fakeSheets.tab.set("Kategori", oldRows);
  await setupSheets(fakeSheets as any, "x");
  const k = await s.getCategories();
  expect(k[0]).toMatchObject({ name: "Food", notes: "keterangan saya" });
  expect(k[0]!.keywords).toContain("batagor");
  expect(k.at(-1)).toMatchObject({ name: "Hewan", keywords: [] });
  expect(fakeSheets.chartCount).toBe(3);
});

test("setup menambah kolom rekening dan mengganti Ringkasan versi lama saja", async () => {
  await s.addTransactions([makeTransaction({})]);
  fakeSheets.tab.set("Transaksi", transactionRows().map((b) => b.slice(0, 11)));
  fakeSheets.id.set("Ringkasan", 20270101);
  const log = await setupSheets(fakeSheets as any, "x");
  expect(log).toContain("Transaksi: kolom rekening ditambahkan");
  expect(log).toContain("Ringkasan: diganti dengan versi baru");
  expect(transactionRows()[0]![11]).toBe("rekening");
  expect(await s.findTransaction("1-1-1")).toEqual(makeTransaction({}));
  expect(fakeSheets.id.get("Ringkasan")).toBe(20270104);
  fakeSheets.id.set("Ringkasan", 777);
  expect((await setupSheets(fakeSheets as any, "x")).at(-1)).toContain("tidak diubah");
});

test("rekening tersimpan dan bisa diubah", async () => {
  await s.addTransactions([makeTransaction({ account: "BNI" })]);
  expect(await s.findTransaction("1-1-1")).toMatchObject({ account: "BNI" });
  expect(await s.updateTransaction("1-1-1", { account: "GoPay" })).toMatchObject({ account: "GoPay", amount: 10000 });
  expect((await s.getAccounts()).map((r) => r.name)).toContain("SuperBank");
});

test("anggaran: isi baris kosong, ubah periode yang sama, dan tambah baris di periode baru", async () => {
  const jan = { start: "2026-12-23", end: "2027-01-24" }, feb = { start: "2027-01-25", end: "2027-02-24" };
  expect(await s.getBudgetItems()).toEqual([]);
  const initialRowCount = fakeSheets.tab.get("Anggaran")!.length;
  await s.setBudget("Food", 1000000, jan);
  await s.setBudget("Food", 1200000, jan);
  expect(fakeSheets.tab.get("Anggaran")).toHaveLength(initialRowCount);
  await s.setBudget("Food", 1500000, feb);
  expect(await s.getBudgetItems()).toMatchObject([
    { category: "Food", amount: 1200000, effectiveFrom: "2026-12-23" }, { category: "Food", amount: 1500000, effectiveFrom: "2027-01-25" },
  ]);
  fakeSheets.tab.get("Anggaran")!.push(["Family", "ibu", 1, "", "", 46379], ["Family", "bapak", 2, "", "", 46379]);
  expect(await s.setBudget("Family", 5, jan)).toBe(false);
});

test("status transfer mengenai baris yang benar", async () => {
  await s.setBudget("Food", 5000, { start: "2026-12-23", end: "2027-01-24" });
  const [p] = await s.getBudgetItems();
  expect(await s.markTransferred(p!, "2026-12-24")).toBe(true);
  expect(await s.getBudgetItems()).toEqual([makeBudgetItem({ amount: 5000, transfer: "2026-12-24", rowNumber: p!.rowNumber })]);
  expect(await s.markTransferred(p!, null)).toBe(true);
  expect((await s.getBudgetItems())[0]!.transfer).toBeNull();
  expect(await s.markTransferred({ ...p!, item: "x" }, "2026-12-24")).toBe(false);
});

test("aset tersimpan sekali dan bisa dihapus", async () => {
  const a = { id: "9-1-1", date: "2027-01-05", category: "Dana Tabungan", name: "Tabungan", location: "Cash", value: 3000000, notes: "", recordedBy: "A", createdAt: 0 };
  expect(await s.addAssets([a])).toBe(true);
  expect(await s.addAssets([a])).toBe(false);
  expect(await s.getAssets()).toEqual([a]);
  expect(await s.deleteAsset("9-1-1")).toBe(true);
  expect(await s.getAssets()).toEqual([]);
});

test("menulis RAW dengan tanggal sebagai angka, lalu terbaca sama", async () => {
  await s.addTransactions([makeTransaction({ description: "=1+1" })]);
  expect(fakeSheets.writeOptions).toEqual(["RAW"]);
  expect(transactionRows()[1]![1]).toBe(46392);
  expect(await s.findTransaction("1-1-1")).toEqual(makeTransaction({ description: "=1+1" }));
  expect(await s.existsByPrefix("1-1-")).toBe(true);
  expect(await s.existsByPrefix("2-1-")).toBe(false);
});

test("kegagalan jaringan tidak menghasilkan baris ganda atau hilang", async () => {
  fakeSheets.failAfterWrite = true;
  await s.addTransactions([makeTransaction({})]);
  fakeSheets.failBeforeWrite = true;
  await s.addTransactions([makeTransaction({ id: "1-2-1" })]);
  expect(transactionRows().slice(1).map((b) => b[0])).toEqual(["1-1-1", "1-2-1"]);
});

test("ubah dan hapus mengenai baris yang benar walau bersamaan", async () => {
  await s.addTransactions(["1", "2", "3", "4"].map((n) => makeTransaction({ id: `1-${n}-1`, amount: Number(n) * 1000 })));
  const [, , updated] = await Promise.all([
    s.deleteTransaction("1-1-1"), s.deleteTransaction("1-3-1"), s.updateTransaction("1-4-1", { amount: 9000, date: "2027-01-01", category: categoryByName("Emergency Funds") }),
  ]);
  expect(updated).toMatchObject({ id: "1-4-1", amount: 9000, date: "2027-01-01", type: "tabungan", category: "Emergency Funds" });
  expect(transactionRows().slice(1).map((b) => [b[0], b[3]])).toEqual([["1-2-1", 2000], ["1-4-1", 9000]]);
  expect(await s.deleteTransaction("1-1-1")).toBe(false);
  expect(await s.updateTransaction("1-1-1", { amount: 1 })).toBeNull();
});

test("tanggal gajian terbaca; isian yang bukan tanggal ditolak", async () => {
  expect((await s.getPaydays()).slice(0, 2)).toEqual(["2026-12-23", "2027-01-25"]);
  fakeSheets.tab.get("Gajian")!.push([], ["25 Januari"]);
  await expect(s.getPaydays()).rejects.toThrow("Tab Gajian baris 16");
});

test("baris yang rusak dilaporkan nomornya", async () => {
  await s.addTransactions([makeTransaction({})]);
  transactionRows().push(["x", 46392, "pengeluaran", "Rp15,000", "Food"], [], ["y", 46392, "pengeluaran", "", "Food"]);
  const r = await s.getAll();
  expect(r.transactions).toHaveLength(1);
  expect(r.invalidRows).toEqual([3, 5]);
});
