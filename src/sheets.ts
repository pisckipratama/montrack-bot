import { auth, sheets, type sheets_v4 } from "@googleapis/sheets";
import type { Asset, Category, Storage, TransactionChanges, BudgetItem, Account, FundSource, TransactionType, Transaction } from "./model.ts";
import { fromSerial, toSerial, timeToSerial } from "./date.ts";

export const TRANSACTION_TAB = "Transaksi";
export const CATEGORY_TAB = "Kategori";
export const PAYDAY_TAB = "Gajian";
export const ACCOUNT_TAB = "Rekening";
export const BUDGET_TAB = "Anggaran";
export const ASSET_TAB = "Aset";
export const TRANSACTION_COLUMNS = [
  "id", "tanggal", "tipe", "jumlah", "kategori", "deskripsi",
  "sumber_dana", "dicatat_oleh", "sumber", "telegram_file_id", "dibuat_pada", "rekening",
];
export const ACCOUNT_COLUMNS = ["nama", "jenis", "keterangan", "kata_kunci"];
export const BUDGET_COLUMNS = ["kategori", "pos", "jumlah", "rekening", "penerima", "berlaku_mulai", "kantong", "transfer_terakhir"];
export const ASSET_COLUMNS = ["id", "tanggal", "kategori", "nama", "lokasi", "nilai", "keterangan", "dicatat_oleh", "dibuat_pada"];
export const CATEGORY_COLUMNS = ["nama", "tipe", "kelompok", "jenis", "keterangan", "rekening", "kata_kunci"];
export const PAYDAY_COLUMNS = ["tanggal_gajian", "keterangan"];

const TRANSACTION_TYPES: readonly string[] = ["pengeluaran", "pemasukan", "tabungan"];
const CACHE_TTL_MS = 60_000;
/** Tombol Telegram hanya memuat 64 byte, termasuk id transaksi. */
const MAX_NAME_BYTES = 30;

export function createSheetsClient(): sheets_v4.Sheets {
  const credentials = new auth.GoogleAuth({ scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
  return sheets({ version: "v4", auth: credentials, timeout: 15_000 });
}

function toRow(t: Transaction): (string | number)[] {
  return [
    t.id, toSerial(t.date), t.type, t.amount, t.category, t.description,
    t.fundSource, t.recordedBy, t.source, "", timeToSerial(t.createdAt), t.account,
  ];
}

function fromRow(b: unknown[]): Transaction | null {
  const [id, date, type, amount, category, description, fundSource, recordedBy, source, , , account] = b;
  if (typeof date !== "number" || typeof amount !== "number" || !TRANSACTION_TYPES.includes(String(type)) || !category) return null;
  return {
    id: String(id ?? ""),
    date: fromSerial(date),
    type: type as TransactionType,
    amount,
    category: String(category),
    description: String(description ?? ""),
    fundSource: (fundSource === "tabungan" ? "tabungan" : "bulanan") satisfies FundSource,
    account: String(account ?? "").trim(),
    recordedBy: String(recordedBy ?? ""),
    source: source === "struk" ? "struk" : "teks",
    createdAt: 0,
  };
}

const toList = (x: unknown) => String(x ?? "").toLowerCase().split(",").map((k) => k.trim()).filter(Boolean);

export class SheetsStorage implements Storage {
  readonly #api: sheets_v4.Sheets;
  readonly #spreadsheetId: string;
  #cache: { items: Category[]; expiresAt: number } | null = null;
  #accountCache: { items: Account[]; expiresAt: number } | null = null;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(api: sheets_v4.Sheets, spreadsheetId: string) {
    this.#api = api;
    this.#spreadsheetId = spreadsheetId;
  }

  /** Perubahan dijalankan satu per satu supaya nomor baris tidak bergeser di tengah jalan. */
  #runExclusive<T>(task: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(task);
    this.#queue = result.catch(() => {});
    return result;
  }

  async #read(range: string): Promise<unknown[][]> {
    const r = await this.#api.spreadsheets.values.get({
      spreadsheetId: this.#spreadsheetId,
      range,
      valueRenderOption: "UNFORMATTED_VALUE",
      dateTimeRenderOption: "SERIAL_NUMBER",
    });
    return r.data.values ?? [];
  }

  /** Nomor baris sheet (mulai dari 1), atau null. */
  async #findRowNumber(id: string, tab = TRANSACTION_TAB): Promise<number | null> {
    const i = (await this.#read(`${tab}!A:A`)).findIndex((b) => b[0] === id);
    return i < 1 ? null : i + 1;
  }

  async getCategories(): Promise<Category[]> {
    if (this.#cache && this.#cache.expiresAt > Date.now()) return this.#cache.items;
    const items: Category[] = [];
    for (const [i, b] of (await this.#read(`${CATEGORY_TAB}!A2:G`)).entries()) {
      const name = String(b[0] ?? "").trim();
      const type = String(b[1] ?? "").trim().toLowerCase();
      if (!name) continue;
      if (!TRANSACTION_TYPES.includes(type)) throw new Error(`Tab Kategori baris ${i + 2}: tipe "${type}" tidak dikenal`);
      if (Buffer.byteLength(name) > MAX_NAME_BYTES) throw new Error(`Tab Kategori baris ${i + 2}: nama terlalu panjang`);
      items.push({
        name, type: type as TransactionType, group: String(b[2] ?? ""), notes: String(b[4] ?? ""), account: String(b[5] ?? "").trim(),
        keywords: toList(b[6]),
      });
    }
    if (items.length === 0) throw new Error("Tab Kategori kosong. Jalankan: npm run setup");
    this.#cache = { items, expiresAt: Date.now() + CACHE_TTL_MS };
    return items;
  }

  async getPaydays(): Promise<string[]> {
    const result: string[] = [];
    for (const [i, [date]] of (await this.#read(`${PAYDAY_TAB}!A2:A`)).entries()) {
      if (date === undefined || date === null || date === "") continue;
      if (typeof date !== "number") throw new Error(`Tab ${PAYDAY_TAB} baris ${i + 2}: "${date}" bukan tanggal`);
      result.push(fromSerial(date));
    }
    return result;
  }

  async getAll() {
    const transactions: Transaction[] = [];
    const invalidRows: number[] = [];
    for (const [i, b] of (await this.#read(`${TRANSACTION_TAB}!A2:L`)).entries()) {
      if (b.every((x) => x === "" || x === null)) continue;
      const t = fromRow(b);
      if (t) transactions.push(t);
      else invalidRows.push(i + 2);
    }
    return { transactions, invalidRows };
  }

  async findTransaction(id: string) {
    const rowNumber = await this.#findRowNumber(id);
    if (!rowNumber) return null;
    return fromRow((await this.#read(`${TRANSACTION_TAB}!A${rowNumber}:L${rowNumber}`))[0] ?? []);
  }

  async existsByPrefix(idPrefix: string) {
    return (await this.#read(`${TRANSACTION_TAB}!A:A`)).some((b) => String(b[0] ?? "").startsWith(idPrefix));
  }

  addTransactions(transactions: Transaction[]) {
    return this.#runExclusive(() => this.#appendRows(`${TRANSACTION_TAB}!A:L`, transactions.map(toRow), () => this.#findRowNumber(transactions[0]!.id)));
  }

  async #appendRows(range: string, values: (string | number)[][], isWritten: () => Promise<unknown>) {
    const send = () =>
      this.#api.spreadsheets.values.append({
        spreadsheetId: this.#spreadsheetId,
        range,
        valueInputOption: "RAW",
        insertDataOption: "OVERWRITE", // baris kosong sudah berformat tanggal dan angka
        requestBody: { values },
      });
    try {
      await send();
    } catch {
      // Jawaban bisa hilang walaupun data sudah tertulis, jadi cek dulu sebelum mengulang.
      if (!(await isWritten())) await send();
    }
  }

  updateTransaction(id: string, p: TransactionChanges) {
    return this.#runExclusive(async () => {
      const rowNumber = await this.#findRowNumber(id);
      if (!rowNumber) return null;
      const data: sheets_v4.Schema$ValueRange[] = [];
      const setCell = (column: string, value: string | number) =>
        data.push({ range: `${TRANSACTION_TAB}!${column}${rowNumber}`, values: [[value]] });
      if (p.date !== undefined) setCell("B", toSerial(p.date));
      if (p.amount !== undefined) setCell("D", p.amount);
      if (p.account !== undefined) setCell("L", p.account);
      if (p.category) {
        setCell("C", p.category.type);
        setCell("E", p.category.name);
        if (p.category.type !== "pengeluaran") setCell("G", "bulanan");
      }
      await this.#api.spreadsheets.values.batchUpdate({
        spreadsheetId: this.#spreadsheetId,
        requestBody: { valueInputOption: "RAW", data },
      });
      return fromRow((await this.#read(`${TRANSACTION_TAB}!A${rowNumber}:L${rowNumber}`))[0] ?? []);
    });
  }

  deleteTransaction(id: string) {
    return this.#deleteRow(id, TRANSACTION_TAB);
  }

  deleteAsset(id: string) {
    return this.#deleteRow(id, ASSET_TAB);
  }

  async getAccounts(): Promise<Account[]> {
    if (this.#accountCache && this.#accountCache.expiresAt > Date.now()) return this.#accountCache.items;
    const items: Account[] = [];
    for (const [i, b] of (await this.#read(`${ACCOUNT_TAB}!A2:D`)).entries()) {
      const name = String(b[0] ?? "").trim();
      if (!name) continue;
      if (Buffer.byteLength(name) > MAX_NAME_BYTES) throw new Error(`Tab ${ACCOUNT_TAB} baris ${i + 2}: nama terlalu panjang`);
      items.push({ name, keywords: toList(b[3]) });
    }
    this.#accountCache = { items, expiresAt: Date.now() + CACHE_TTL_MS };
    return items;
  }

  async #budgetRows() {
    return (await this.#read(`${BUDGET_TAB}!A2:H`)).map((b, i) => ({ rowNumber: i + 2, category: String(b[0] ?? "").trim(), cells: b, amount: b[2], start: b[5] }));
  }

  async getBudgetItems(): Promise<BudgetItem[]> {
    return (await this.#budgetRows()).flatMap(({ rowNumber, cells, category, amount, start }) =>
      category && typeof amount === "number" && amount >= 0 && typeof start === "number"
        ? [{
            category, amount, effectiveFrom: fromSerial(start), item: String(cells[1] ?? ""), account: String(cells[3] ?? ""), recipient: String(cells[4] ?? ""),
            pocket: String(cells[6] ?? ""), transfer: typeof cells[7] === "number" ? fromSerial(cells[7]) : null, rowNumber,
          }]
        : [],
    );
  }

  markTransferred(budgetItem: BudgetItem, date: string | null) {
    return this.#runExclusive(async () => {
      const current = (await this.getBudgetItems()).find((p) => p.rowNumber === budgetItem.rowNumber);
      if (!current || current.category !== budgetItem.category || current.item !== budgetItem.item || current.effectiveFrom !== budgetItem.effectiveFrom) return false;
      await this.#api.spreadsheets.values.update({
        spreadsheetId: this.#spreadsheetId, range: `${BUDGET_TAB}!H${budgetItem.rowNumber}`, valueInputOption: "RAW",
        requestBody: { values: [[date ? toSerial(date) : ""]] },
      });
      return true;
    });
  }

  setBudget(category: string, amount: number, period: { start: string; end: string }) {
    return this.#runExclusive(async () => {
      const categoryRows = (await this.#budgetRows()).filter((b) => b.category === category && typeof b.start === "number" && b.start <= toSerial(period.end));
      const latestStart = Math.max(0, ...categoryRows.map((b) => b.start as number));
      const activeRows = categoryRows.filter((b) => b.start === latestStart);
      if (activeRows.length > 1) return false;
      const activeRow = activeRows[0];
      if (activeRow && latestStart >= toSerial(period.start)) {
        await this.#api.spreadsheets.values.update({
          spreadsheetId: this.#spreadsheetId, range: `${BUDGET_TAB}!C${activeRow.rowNumber}`, valueInputOption: "RAW", requestBody: { values: [[amount]] },
        });
        return true;
      }
      // Periode lama tetap memakai angka lamanya, jadi perubahan ditulis sebagai baris baru.
      const [, itemName = "", , account = "", recipient = "", , pocket = ""] = (activeRow?.cells ?? []) as string[];
      const start = toSerial(period.start);
      await this.#appendRows(`${BUDGET_TAB}!A:H`, [[category, itemName, amount, account, recipient, start, pocket, ""]], async () =>
        (await this.#budgetRows()).some((b) => b.category === category && b.start === start));
      return true;
    });
  }

  async getAssets(): Promise<Asset[]> {
    return (await this.#read(`${ASSET_TAB}!A2:I`)).flatMap(([id, date, category, name, location, value, notes, recordedBy]) =>
      typeof date === "number" && typeof value === "number"
        ? [{
            id: String(id ?? ""), date: fromSerial(date), category: String(category ?? ""), name: String(name ?? ""), location: String(location ?? ""),
            value, notes: String(notes ?? ""), recordedBy: String(recordedBy ?? ""), createdAt: 0,
          }]
        : [],
    );
  }

  addAssets(assets: Asset[]) {
    return this.#runExclusive(async () => {
      const exists = () => this.#findRowNumber(assets[0]!.id, ASSET_TAB);
      if (await exists()) return false;
      const rows = assets.map((a) => [a.id, toSerial(a.date), a.category, a.name, a.location, a.value, a.notes, a.recordedBy, timeToSerial(a.createdAt)]);
      await this.#appendRows(`${ASSET_TAB}!A:I`, rows, exists);
      return true;
    });
  }

  #deleteRow(id: string, tab: string) {
    return this.#runExclusive(async () => {
      const rowNumber = await this.#findRowNumber(id, tab);
      if (!rowNumber) return false;
      const info = await this.#api.spreadsheets.get({ spreadsheetId: this.#spreadsheetId, fields: "sheets.properties" });
      const sheetId = info.data.sheets?.find((s) => s.properties?.title === tab)?.properties?.sheetId;
      if (sheetId === undefined || sheetId === null) throw new Error(`Tab ${tab} tidak ditemukan`);
      await this.#api.spreadsheets.batchUpdate({
        spreadsheetId: this.#spreadsheetId,
        requestBody: {
          requests: [{ deleteDimension: { range: { sheetId, dimension: "ROWS", startIndex: rowNumber - 1, endIndex: rowNumber } } }],
        },
      });
      return true;
    });
  }
}
