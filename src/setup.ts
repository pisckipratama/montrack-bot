/** Menyiapkan tab Transaksi, Kategori, Gajian, Rekening, Anggaran, Aset, dan Ringkasan. Aman dijalankan ulang: tab yang sudah berisi tidak diubah. */
import type { sheets_v4 } from "@googleapis/sheets";
import { GAJIAN_AWAL } from "./gajianAwal.ts";
import { KATA_KUNCI_AWAL } from "./kataKunciAwal.ts";
import { KATEGORI_AWAL } from "./kategoriAwal.ts";
import {
  buatKlienSheets, KOLOM_ANGGARAN, KOLOM_ASET, KOLOM_GAJIAN, KOLOM_KATEGORI, KOLOM_REKENING, KOLOM_TRANSAKSI,
  TAB_ANGGARAN, TAB_ASET, TAB_GAJIAN, TAB_KATEGORI, TAB_REKENING, TAB_TRANSAKSI,
} from "./sheets.ts";
import { REKENING_AWAL } from "./rekening.ts";
import { buatTabRingkasan } from "./tabRingkasan.ts";
import { keSerial } from "./tanggal.ts";

export async function siapkanSheet(api: sheets_v4.Sheets, spreadsheetId: string): Promise<string[]> {
  const log: string[] = [];
  const info = await api.spreadsheets.get({ spreadsheetId, fields: "sheets.properties" });
  const ada = new Set(info.data.sheets?.map((s) => s.properties?.title));

  for (const [judul, kolom, isi] of [
    [TAB_TRANSAKSI, KOLOM_TRANSAKSI, []],
    [TAB_KATEGORI, KOLOM_KATEGORI, KATEGORI_AWAL.map((k) => [...k, "", KATA_KUNCI_AWAL[k[0]!] ?? ""])],
    [TAB_GAJIAN, KOLOM_GAJIAN, GAJIAN_AWAL.map(([tanggal, ket]) => [keSerial(tanggal), ket])],
    [TAB_REKENING, KOLOM_REKENING, REKENING_AWAL],
    [TAB_ASET, KOLOM_ASET, []],
    [TAB_ANGGARAN, KOLOM_ANGGARAN, null],
  ] as const) {
    if (!ada.has(judul)) {
      await api.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: { requests: [{ addSheet: { properties: { title: judul, gridProperties: { frozenRowCount: 1 } } } }] },
      });
    }
    const isiLama = (await api.spreadsheets.values.get({ spreadsheetId, range: `${judul}!A1:L1` })).data.values?.[0] ?? [];
    if (isiLama.length) {
      if (isiLama.length < kolom.length && isiLama.every((k, i) => k === kolom[i])) {
        if (judul === TAB_KATEGORI) await tambahKataKunci(api, spreadsheetId);
        else {
          await api.spreadsheets.values.update({
            spreadsheetId, range: `${judul}!${String.fromCharCode(65 + isiLama.length)}1`, valueInputOption: "RAW",
            requestBody: { values: [kolom.slice(isiLama.length)] },
          });
        }
        log.push(`${judul}: kolom ${kolom.slice(isiLama.length).join(", ")} ditambahkan`);
        continue;
      }
      if (kolom.some((k, i) => isiLama[i] !== k)) throw new Error(`Judul kolom di tab ${judul} berbeda dari yang diharapkan`);
      log.push(`${judul}: sudah ada, tidak diubah`);
      continue;
    }
    await api.spreadsheets.values.update({
      spreadsheetId,
      range: `${judul}!A1`,
      valueInputOption: "RAW",
      requestBody: { values: [[...kolom], ...(isi ?? (await anggaranKosong(api, spreadsheetId)))] },
    });
    log.push(`${judul}: dibuat`);
  }

  const baru = await api.spreadsheets.get({ spreadsheetId, fields: "sheets.properties" });
  const sheetId = (judul: string) => baru.data.sheets?.find((s) => s.properties?.title === judul)?.properties?.sheetId;
  const format = (judul: string, kolom: number, type: string, pattern: string): sheets_v4.Schema$Request => ({
    repeatCell: {
      range: { sheetId: sheetId(judul), startRowIndex: 1, startColumnIndex: kolom, endColumnIndex: kolom + 1 },
      cell: { userEnteredFormat: { numberFormat: { type, pattern } } },
      fields: "userEnteredFormat.numberFormat",
    },
  });
  /** Pilihan dari tab lain. Nilai di luar daftar tetap boleh, hanya diberi tanda oleh Google Sheets. */
  const pilihan = (judul: string, kolom: number, sumber: string): sheets_v4.Schema$Request => ({
    setDataValidation: {
      range: { sheetId: sheetId(judul), startRowIndex: 1, startColumnIndex: kolom, endColumnIndex: kolom + 1 },
      rule: { condition: { type: "ONE_OF_RANGE", values: [{ userEnteredValue: `=${sumber}!$A$2:$A` }] }, showCustomUi: true, strict: false },
    },
  });
  const judulTebal = (judul: string): sheets_v4.Schema$Request => ({
    repeatCell: {
      range: { sheetId: sheetId(judul), startRowIndex: 0, endRowIndex: 1 },
      cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: "userEnteredFormat.textFormat.bold",
    },
  });
  await api.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        ...[TAB_TRANSAKSI, TAB_KATEGORI, TAB_GAJIAN, TAB_REKENING, TAB_ANGGARAN, TAB_ASET].map(judulTebal),
        format(TAB_ANGGARAN, 2, "NUMBER", "#,##0"),
        format(TAB_ANGGARAN, 5, "DATE", "dd mmm yyyy"),
        format(TAB_ANGGARAN, 7, "DATE", "dd mmm yyyy"),
        format(TAB_ASET, 1, "DATE", "dd mmm yyyy"),
        format(TAB_ASET, 5, "NUMBER", "#,##0"),
        format(TAB_ASET, 8, "DATE_TIME", "dd mmm yyyy hh:mm"),
        pilihan(TAB_TRANSAKSI, 4, TAB_KATEGORI), pilihan(TAB_TRANSAKSI, 11, TAB_REKENING), pilihan(TAB_KATEGORI, 5, TAB_REKENING),
        pilihan(TAB_ANGGARAN, 0, TAB_KATEGORI), pilihan(TAB_ANGGARAN, 3, TAB_REKENING),
        format(TAB_TRANSAKSI, 1, "DATE", "dd mmm yyyy"),
        format(TAB_TRANSAKSI, 3, "NUMBER", "#,##0"),
        format(TAB_TRANSAKSI, 10, "DATE_TIME", "dd mmm yyyy hh:mm"),
        format(TAB_GAJIAN, 0, "DATE", "ddd, dd mmm yyyy"),
      ],
    },
  });
  log.push(await buatTabRingkasan(api, spreadsheetId));
  return log;
}

/** Satu baris per kategori pengeluaran dan tabungan, tinggal diisi nominalnya. */
async function anggaranKosong(api: sheets_v4.Sheets, spreadsheetId: string): Promise<(string | number)[][]> {
  const kategori = (await api.spreadsheets.values.get({ spreadsheetId, range: `${TAB_KATEGORI}!A2:B` })).data.values ?? [];
  return kategori
    .filter(([nama, tipe]) => nama && tipe !== "pemasukan")
    .map(([nama]) => [String(nama).trim(), "", "", "", "", keSerial(GAJIAN_AWAL[0]![0]), "", ""]);
}

/** Melengkapi tab Kategori dari versi sebelumnya, dicocokkan lewat nama kategori. */
async function tambahKataKunci(api: sheets_v4.Sheets, spreadsheetId: string) {
  const nama = (await api.spreadsheets.values.get({ spreadsheetId, range: `${TAB_KATEGORI}!A2:A` })).data.values ?? [];
  await api.spreadsheets.values.update({
    spreadsheetId,
    range: `${TAB_KATEGORI}!G1`,
    valueInputOption: "RAW",
    requestBody: { values: [["kata_kunci"], ...nama.map(([n]) => [KATA_KUNCI_AWAL[String(n ?? "").trim()] ?? ""])] },
  });
}

if (import.meta.main) {
  const id = process.env.SPREADSHEET_ID;
  if (!id) throw new Error("SPREADSHEET_ID belum diisi di .env");
  for (const baris of await siapkanSheet(buatKlienSheets(), id)) console.log(baris);
}
