/** Menyiapkan tab Transaksi, Kategori, Gajian, Rekening, Anggaran, Aset, dan Ringkasan. Aman dijalankan ulang: tab yang sudah berisi tidak diubah. */
import type { sheets_v4 } from "@googleapis/sheets";
import { DEFAULT_PAYDAYS } from "./defaultPaydays.ts";
import { DEFAULT_KEYWORDS } from "./defaultKeywords.ts";
import { DEFAULT_CATEGORIES } from "./defaultCategories.ts";
import {
  createSheetsClient, BUDGET_COLUMNS, ASSET_COLUMNS, PAYDAY_COLUMNS, CATEGORY_COLUMNS, ACCOUNT_COLUMNS, TRANSACTION_COLUMNS,
  BUDGET_TAB, ASSET_TAB, PAYDAY_TAB, CATEGORY_TAB, ACCOUNT_TAB, TRANSACTION_TAB,
} from "./sheets.ts";
import { DEFAULT_ACCOUNTS } from "./accounts.ts";
import { createSummarySheet } from "./summarySheet.ts";
import { toSerial } from "./date.ts";

export async function setupSheets(api: sheets_v4.Sheets, spreadsheetId: string): Promise<string[]> {
  const log: string[] = [];
  const info = await api.spreadsheets.get({ spreadsheetId, fields: "sheets.properties" });
  const existingTabs = new Set(info.data.sheets?.map((s) => s.properties?.title));

  for (const [title, columns, rows] of [
    [TRANSACTION_TAB, TRANSACTION_COLUMNS, []],
    [CATEGORY_TAB, CATEGORY_COLUMNS, DEFAULT_CATEGORIES.map((k) => [...k, "", DEFAULT_KEYWORDS[k[0]!] ?? ""])],
    [PAYDAY_TAB, PAYDAY_COLUMNS, DEFAULT_PAYDAYS.map(([date, notes]) => [toSerial(date), notes])],
    [ACCOUNT_TAB, ACCOUNT_COLUMNS, DEFAULT_ACCOUNTS],
    [ASSET_TAB, ASSET_COLUMNS, []],
    [BUDGET_TAB, BUDGET_COLUMNS, null],
  ] as const) {
    if (!existingTabs.has(title)) {
      await api.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: { requests: [{ addSheet: { properties: { title: title, gridProperties: { frozenRowCount: 1 } } } }] },
      });
    }
    const existingHeader = (await api.spreadsheets.values.get({ spreadsheetId, range: `${title}!A1:L1` })).data.values?.[0] ?? [];
    if (existingHeader.length) {
      if (existingHeader.length < columns.length && existingHeader.every((k, i) => k === columns[i])) {
        if (title === CATEGORY_TAB) await addKeywordColumn(api, spreadsheetId);
        else {
          await api.spreadsheets.values.update({
            spreadsheetId, range: `${title}!${String.fromCharCode(65 + existingHeader.length)}1`, valueInputOption: "RAW",
            requestBody: { values: [columns.slice(existingHeader.length)] },
          });
        }
        log.push(`${title}: kolom ${columns.slice(existingHeader.length).join(", ")} ditambahkan`);
        continue;
      }
      if (columns.some((k, i) => existingHeader[i] !== k)) throw new Error(`Judul kolom di tab ${title} berbeda dari yang diharapkan`);
      log.push(`${title}: sudah ada, tidak diubah`);
      continue;
    }
    await api.spreadsheets.values.update({
      spreadsheetId,
      range: `${title}!A1`,
      valueInputOption: "RAW",
      requestBody: { values: [[...columns], ...(rows ?? (await emptyBudgetRows(api, spreadsheetId)))] },
    });
    log.push(`${title}: dibuat`);
  }

  const updated = await api.spreadsheets.get({ spreadsheetId, fields: "sheets.properties" });
  const sheetId = (title: string) => updated.data.sheets?.find((s) => s.properties?.title === title)?.properties?.sheetId;
  const format = (title: string, column: number, type: string, pattern: string): sheets_v4.Schema$Request => ({
    repeatCell: {
      range: { sheetId: sheetId(title), startRowIndex: 1, startColumnIndex: column, endColumnIndex: column + 1 },
      cell: { userEnteredFormat: { numberFormat: { type, pattern } } },
      fields: "userEnteredFormat.numberFormat",
    },
  });
  /** Pilihan dari tab lain. Nilai di luar daftar tetap boleh, hanya diberi tanda oleh Google Sheets. */
  const dropdown = (title: string, column: number, sourceTab: string): sheets_v4.Schema$Request => ({
    setDataValidation: {
      range: { sheetId: sheetId(title), startRowIndex: 1, startColumnIndex: column, endColumnIndex: column + 1 },
      rule: { condition: { type: "ONE_OF_RANGE", values: [{ userEnteredValue: `=${sourceTab}!$A$2:$A` }] }, showCustomUi: true, strict: false },
    },
  });
  const boldHeader = (title: string): sheets_v4.Schema$Request => ({
    repeatCell: {
      range: { sheetId: sheetId(title), startRowIndex: 0, endRowIndex: 1 },
      cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: "userEnteredFormat.textFormat.bold",
    },
  });
  await api.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        ...[TRANSACTION_TAB, CATEGORY_TAB, PAYDAY_TAB, ACCOUNT_TAB, BUDGET_TAB, ASSET_TAB].map(boldHeader),
        format(BUDGET_TAB, 2, "NUMBER", "#,##0"),
        format(BUDGET_TAB, 5, "DATE", "dd mmm yyyy"),
        format(BUDGET_TAB, 7, "DATE", "dd mmm yyyy"),
        format(ASSET_TAB, 1, "DATE", "dd mmm yyyy"),
        format(ASSET_TAB, 5, "NUMBER", "#,##0"),
        format(ASSET_TAB, 8, "DATE_TIME", "dd mmm yyyy hh:mm"),
        dropdown(TRANSACTION_TAB, 4, CATEGORY_TAB), dropdown(TRANSACTION_TAB, 11, ACCOUNT_TAB), dropdown(CATEGORY_TAB, 5, ACCOUNT_TAB),
        dropdown(BUDGET_TAB, 0, CATEGORY_TAB), dropdown(BUDGET_TAB, 3, ACCOUNT_TAB),
        format(TRANSACTION_TAB, 1, "DATE", "dd mmm yyyy"),
        format(TRANSACTION_TAB, 3, "NUMBER", "#,##0"),
        format(TRANSACTION_TAB, 10, "DATE_TIME", "dd mmm yyyy hh:mm"),
        format(PAYDAY_TAB, 0, "DATE", "ddd, dd mmm yyyy"),
      ],
    },
  });
  log.push(await createSummarySheet(api, spreadsheetId));
  return log;
}

/** Satu baris per kategori pengeluaran dan tabungan, tinggal diisi nominalnya. */
async function emptyBudgetRows(api: sheets_v4.Sheets, spreadsheetId: string): Promise<(string | number)[][]> {
  const categoryRows = (await api.spreadsheets.values.get({ spreadsheetId, range: `${CATEGORY_TAB}!A2:B` })).data.values ?? [];
  return categoryRows
    .filter(([name, type]) => name && type !== "pemasukan")
    .map(([name]) => [String(name).trim(), "", "", "", "", toSerial(DEFAULT_PAYDAYS[0]![0]), "", ""]);
}

/** Melengkapi tab Kategori dari versi sebelumnya, dicocokkan lewat nama kategori. */
async function addKeywordColumn(api: sheets_v4.Sheets, spreadsheetId: string) {
  const name = (await api.spreadsheets.values.get({ spreadsheetId, range: `${CATEGORY_TAB}!A2:A` })).data.values ?? [];
  await api.spreadsheets.values.update({
    spreadsheetId,
    range: `${CATEGORY_TAB}!G1`,
    valueInputOption: "RAW",
    requestBody: { values: [["kata_kunci"], ...name.map(([n]) => [DEFAULT_KEYWORDS[String(n ?? "").trim()] ?? ""])] },
  });
}

if (import.meta.main) {
  const id = process.env.SPREADSHEET_ID;
  if (!id) throw new Error("SPREADSHEET_ID belum diisi di .env");
  for (const line of await setupSheets(createSheetsClient(), id)) console.log(line);
}
