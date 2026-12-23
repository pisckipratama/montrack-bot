import type { sheets_v4 } from "@googleapis/sheets";

export const SUMMARY_TAB = "Ringkasan";
/** Id tab sekaligus menandai versinya. Versi lama buatan setup diganti; tab lain bernama sama tidak disentuh. */
const SUMMARY_SHEET_ID = 20270104;
const OLD_SUMMARY_SHEET_IDS = [20270101, 20270102, 20270103];

type CellValue = string | number;
const START = "$B$4";
const END = "$B$5";
const CATEGORY_ROWS = 30;
const ASSET_ROWS = 25;
const PERIOD_COUNT = 24;
/** Baris judul setiap bagian; isi dimulai dua baris di bawahnya. */
const B = { kpi: 7, category: 10, fundSource: 10, group: 25, kind: 33, savings: 40, assets: 46, target: 66, allocation: 75, period: 90 };

const T = (k: string) => `Transaksi!${k}:${k}`;
const dateRange = (start: string, end: string) => `${T("B")};">="&${start};${T("B")};"<="&${end}`;
/** Pemisah ";" diterima semua bahasa sheet, asalkan tidak memakai array literal {…}. */
const total = (type: string, start: string, end: string, fund = "") =>
  `SUMIFS(${T("D")};${T("C")};"${type}";${dateRange(start, end)}${fund ? `;${T("G")};"${fund}"` : ""})`;
const NOT_FROM_SAVINGS = "<>tabungan";

/** Anggaran satu kategori: baris dengan berlaku_mulai terbaru yang tidak melewati akhir periode. */
const budgetOf = (cell: string) =>
  `LET(m;MAXIFS(Anggaran!F:F;Anggaran!A:A;${cell};Anggaran!C:C;">=0";Anggaran!F:F;"<="&${END});SUMIFS(Anggaran!C:C;Anggaran!A:A;${cell};Anggaran!F:F;m))`;
/** Semua pos anggaran yang berlaku, lalu diolah oleh rumus isi dengan nama b (kategori, pos, jumlah, rekening, penerima, mulai, kantong, transfer). */
const activeBudgetItems = (body: string) =>
  `LET(a;FILTER(Anggaran!A:H;ISNUMBER(Anggaran!C:C);ISNUMBER(Anggaran!F:F);Anggaran!F:F<=${END});k;CHOOSECOLS(a;1);t;CHOOSECOLS(a;6);b;FILTER(a;t=MAP(k;LAMBDA(x;MAX(FILTER(t;k=x)))));${body})`;
/** Nilai terakhir setiap aset (nama + lokasi) sampai satu tanggal, dengan nama s: kategori, nama, lokasi, nilai, tanggal. */
const latestAssets = (date: string, body: string) =>
  `LET(d;FILTER(HSTACK(Aset!C:C;Aset!D:D;IF(Aset!E:E="";"Belum diisi";Aset!E:E);Aset!F:F;Aset!B:B;LOWER(Aset!D:D&"|"&Aset!E:E);ROW(Aset!B:B));ISNUMBER(Aset!B:B);ISNUMBER(Aset!F:F);Aset!B:B<=${date});s;SORTN(SORT(d;5;FALSE;7;FALSE);9999;2;6;TRUE);${body})`;
const totalAssets = (date: string) => `IFERROR(${latestAssets(date, "SUM(CHOOSECOLS(s;4))")};0)`;
const array = (formula: string, emptyText: string) => `=ARRAYFORMULA(IFERROR(${formula};"${emptyText}"))`;
const groupQuery = (column: number, valueColumn: number, source: string, limit: number) =>
  `QUERY(${source};"select Col${column}, sum(Col${valueColumn}) group by Col${column} order by sum(Col${valueColumn}) desc limit ${limit} label sum(Col${valueColumn}) ''";0)`;
const buildRows = (n: number, buildRow: (r: number) => CellValue[], start: number) => Array.from({ length: n }, (_, i) => buildRow(start + i));

/** Isi tab Ringkasan: [alamat awal, baris-baris]. Tanda "=" di depan berarti rumus. */
export function summaryCells(): [string, CellValue[][]][] {
  const firstCategoryRow = B.category + 3;
  const lastCategoryRow = firstCategoryRow + CATEGORY_ROWS - 1;
  const rowForLabel = (categoryColumn: number) => (r: number): CellValue[] => [
    `=IFERROR(${activeBudgetItems(`SUM(FILTER(CHOOSECOLS(b;3);IFERROR(VLOOKUP(CHOOSECOLS(b;1);Kategori!$A:$D;${categoryColumn};FALSE);"")=$H${r}))`)};0)`,
    `=IF($H${r}="";"";SUMPRODUCT((${T("B")}>=${START})*(${T("B")}<=${END})*(${T("G")}<>"tabungan")*(${T("C")}<>"pemasukan")*(IFERROR(VLOOKUP(${T("E")};Kategori!$A:$D;${categoryColumn};FALSE);"")=$H${r});${T("D")}))`,
    `=IF($A$8=0;"";I${r}/$A$8)`,
  ];
  const allocationBy = (column: number) =>
    array(activeBudgetItems(groupQuery(1, 2, `HSTACK(IF(CHOOSECOLS(b;${column})="";"Belum diisi";CHOOSECOLS(b;${column}));CHOOSECOLS(b;3))`, 12)), "Anggaran belum diisi");
  const transferredTotal = (conditionalFormat: string) =>
    `IFERROR(${activeBudgetItems(`SUM(FILTER(CHOOSECOLS(b;3);ISNUMBER(CHOOSECOLS(b;8));CHOOSECOLS(b;8)>=${START};CHOOSECOLS(b;8)<=${END}${conditionalFormat}))`)};0)`;
  const buildTable = (label: string[], categoryColumn: number, start: number): CellValue[][] => label.map((l, i) => [l, ...rowForLabel(categoryColumn)(start + i)]);
  return [
    ["A1", [["Ringkasan Keuangan"]]],
    ["A3", [
      ["Lihat tanggal (kosong = hari ini)", ""],
      ["Awal periode", `=MAXIFS(Gajian!A:A;Gajian!A:A;"<="&IF($B$3="";TODAY();$B$3))`],
      ["Akhir periode", `=IF(COUNTIF(Gajian!A:A;">"&$B$4)=0;EDATE($B$4;1);MINIFS(Gajian!A:A;Gajian!A:A;">"&$B$4))-1`],
    ]],
    ["H3", [
      ["Target aset (boleh kosong)", ""],
      ["Transaksi tidak terhitung", `=COUNTIF(${T("A")};"?*")-1-COUNTIFS(${T("A")};"?*";${T("B")};">0";${T("D")};">0")`],
      ["Anggaran tidak terhitung", `=SUMPRODUCT(--(LEN(Anggaran!C2:C)>0))-COUNTIFS(Anggaran!A2:A;"?*";Anggaran!C2:C;">=0";Anggaran!F2:F;">0")`],
    ]],
    [`A${B.kpi}`, [
      ["Pemasukan", "Pengeluaran", "Ditabung", "Selisih", "Sisa anggaran", "Belum dialokasikan"],
      [
        `=${total("pemasukan", START, END)}`, `=${total("pengeluaran", START, END, NOT_FROM_SAVINGS)}`, `=${total("tabungan", START, END)}`, "=A8-B8-C8",
        `=IF(B${firstCategoryRow - 1}=0;"-";D${firstCategoryRow - 1})`, `=IF(B${firstCategoryRow - 1}+I${B.savings + 2}=0;"-";A8-B${firstCategoryRow - 1}-I${B.savings + 2})`,
      ],
    ]],
    [`H${B.kpi}`, [["Total aset", "Dari periode lalu", "Dari tabungan", "Sudah ditransfer"], [`=${totalAssets(END)}`, `=H8-${totalAssets(`${START}-1`)}`, `=${total("pengeluaran", START, END, "tabungan")}`, `=${transferredTotal("")}`]]],

    [`A${B.category}`, [
      ["Anggaran dan pengeluaran per kategori"],
      ["Kategori", "Anggaran", "Terpakai", "Sisa", "% terpakai", ""],
      ["Total", `=SUM(B${firstCategoryRow}:B${lastCategoryRow})`, `=B8`, `=IF(B${firstCategoryRow - 1}=0;"";B${firstCategoryRow - 1}-C${firstCategoryRow - 1})`, `=IF(N(B${firstCategoryRow - 1})=0;"";C${firstCategoryRow - 1}/B${firstCategoryRow - 1})`, `=IF(E${firstCategoryRow - 1}="";"";REPT("█";ROUND(10*MIN(1;E${firstCategoryRow - 1}))))`],
      [`=IFERROR(LET(k;UNIQUE(VSTACK(FILTER(Kategori!A:A;Kategori!B:B="pengeluaran");IFERROR(FILTER(${T("E")};${T("C")}="pengeluaran";${T("G")}<>"tabungan";${T("B")}>=${START};${T("B")}<=${END});"")));n;FILTER(k;k<>"");p;MAP(n;LAMBDA(x;SUMIFS(${T("D")};${T("E")};x;${T("C")};"pengeluaran";${T("G")};"${NOT_FROM_SAVINGS}";${dateRange(START, END)})));g;MAP(n;LAMBDA(x;${budgetOf("x")}));ARRAY_CONSTRAIN(FILTER(SORT(n;p;FALSE;g;FALSE);SORT(p+g;p;FALSE;g;FALSE)>0);${CATEGORY_ROWS};1));"")`],
    ]],
    [`B${firstCategoryRow}`, buildRows(CATEGORY_ROWS, (r) => [
      `=IF($A${r}="";"";LET(n;${budgetOf(`$A${r}`)};IF(n=0;"";n)))`,
      `=IF($A${r}="";"";SUMIFS(${T("D")};${T("E")};$A${r};${T("C")};"pengeluaran";${T("G")};"${NOT_FROM_SAVINGS}";${dateRange(START, END)}))`,
      `=IF(N(B${r})=0;"";B${r}-C${r})`,
      `=IF(N(B${r})=0;"";C${r}/B${r})`,
      `=IF(E${r}="";"";REPT("█";ROUND(10*MIN(1;E${r}))))`,
    ], firstCategoryRow)],

    [`H${B.fundSource}`, [
      ["Pengeluaran per sumber dana (termasuk dari tabungan)"],
      ["Sumber dana", "Jumlah", "% keluar"],
      [array(groupQuery(1, 2, `FILTER(HSTACK(IF(${T("L")}="";"Belum diisi";${T("L")});${T("D")});${T("C")}="pengeluaran";ISNUMBER(${T("D")});${T("B")}>=${START};${T("B")}<=${END})`, 12), "Belum ada pengeluaran")],
    ]],
    [`J${B.fundSource + 2}`, buildRows(12, (r) => [`=IF(N(I${r})=0;"";I${r}/($B$8+$J$8))`], B.fundSource + 2)],
    [`H${B.group}`, [["Per kelompok"], ["Kelompok", "Anggaran", "Terpakai", "Anggaran / masuk"], ...buildTable(["Life", "Fun", "Improving", "Gift", "Saving"], 3, B.group + 2)]],
    [`H${B.kind}`, [["Kebutuhan, keinginan, sedekah, tabungan"], ["Jenis", "Anggaran", "Terpakai", "Anggaran / masuk"], ...buildTable(["Needs", "Wants", "Charity", "Savings"], 4, B.kind + 2)]],
    // Baris total di atas daftar supaya kategori tabungan baru bisa bertambah ke bawah.
    [`H${B.savings}`, [
      ["Target tabungan"],
      ["Tabungan", "Target", "Terisi"],
      ["Total", `=IFERROR(${activeBudgetItems(`SUM(IFERROR(FILTER(CHOOSECOLS(b;3);COUNTIFS(Kategori!A:A;CHOOSECOLS(b;1);Kategori!B:B;"tabungan")>0);0))`)};0)`, "=C8"],
      [`=IFERROR(ARRAY_CONSTRAIN(FILTER(Kategori!A:A;Kategori!B:B="tabungan");3;1);"")`],
    ]],
    [`I${B.savings + 3}`, buildRows(3, (r) => [
      `=IF($H${r}="";"";${budgetOf(`$H${r}`)})`,
      `=IF($H${r}="";"";SUMIFS(${T("D")};${T("E")};$H${r};${T("C")};"tabungan";${dateRange(START, END)}))`,
    ], B.savings + 3)],

    [`A${B.assets}`, [
      ["Aset (nilai terakhir)"],
      ["Kategori", "Nama", "Lokasi", "Nilai", "Dicatat"],
      [array(latestAssets(END, `ARRAY_CONSTRAIN(CHOOSECOLS(SORT(FILTER(s;CHOOSECOLS(s;4)>0);4;FALSE);1;2;3;4;5);${ASSET_ROWS};5)`), "Belum ada aset")],
    ]],
    [`H${B.assets}`, [["Aset per lokasi"], ["Lokasi", "Jumlah", "% aset"], [array(latestAssets(END, groupQuery(3, 4, "FILTER(s;CHOOSECOLS(s;4)>0)", 8)), "Belum ada aset")]]],
    [`J${B.assets + 2}`, buildRows(8, (r) => [`=IF(N(I${r})=0;"";I${r}/$H$8)`], B.assets + 2)],
    [`H${B.assets + 11}`, [["Aset per kategori"], ["Kategori", "Jumlah", "% aset"], [array(latestAssets(END, groupQuery(1, 4, "FILTER(s;CHOOSECOLS(s;4)>0)", 6)), "Belum ada aset")]]],
    [`J${B.assets + 13}`, buildRows(6, (r) => [`=IF(N(I${r})=0;"";I${r}/$H$8)`], B.assets + 13)],
    [`H${B.target}`, [["Target aset"], ["Target", "Terkumpul", "% target"], [`=IF(N($I$3)=0;"Belum diisi";$I$3)`, "=$H$8", `=IF(N($I$3)=0;"";$H$8/$I$3)`]]],

    [`A${B.allocation}`, [
      ["Alokasi per rekening"],
      ["Rekening", "Jumlah"],
      [allocationBy(4)],
    ]],
    [`D${B.allocation}`, [["Alokasi per kantong"], ["Kantong", "Jumlah"], [allocationBy(7)]]],
    [`H${B.allocation}`, [
      ["Alokasi per penerima"],
      ["Penerima", "Jumlah", "Ditransfer"],
      [allocationBy(5)],
    ]],
    [`J${B.allocation + 2}`, buildRows(12, (r) => [`=IF(N($I${r})=0;"";${transferredTotal(`;IF(CHOOSECOLS(b;5)="";"Belum diisi";CHOOSECOLS(b;5))=$H${r}`)})`], B.allocation + 2)],

    [`A${B.period}`, [
      ["Per periode gajian"],
      ["Mulai", "Akhir", "Pemasukan", "Pengeluaran", "Ditabung", "Selisih", "", "Total aset"],
      ...buildRows(PERIOD_COUNT, (r) => {
        const i = r - B.period - 2;
        const g = `INDEX(Gajian!$A:$A;${i + 2})`;
        const nextPayday = `INDEX(Gajian!$A:$A;${i + 3})`;
        const ifActive = (formula: string) => `=IF($A${r}="";"";${formula})`;
        return [
          `=IF(OR(${g}="";${g}>TODAY());"";${g})`,
          ifActive(`IF(${nextPayday}="";EDATE($A${r};1);${nextPayday})-1`),
          ifActive(total("pemasukan", `$A${r}`, `$B${r}`)),
          ifActive(total("pengeluaran", `$A${r}`, `$B${r}`, NOT_FROM_SAVINGS)),
          ifActive(total("tabungan", `$A${r}`, `$B${r}`)),
          ifActive(`C${r}-D${r}-E${r}`),
          "",
          ifActive(totalAssets(`$B${r}`)),
        ];
      }, B.period + 2),
    ]],
  ];
}

const toRgb = (hex: string) => ({ red: parseInt(hex.slice(1, 3), 16) / 255, green: parseInt(hex.slice(3, 5), 16) / 255, blue: parseInt(hex.slice(5, 7), 16) / 255 });
const BLUE = "#257de0", ORANGE = "#f47230", GREEN = "#00b894", INK = "#191919", GRAY = "#666666", RED = "#dc3c3d", YELLOW = "#fff5cc", HEADER_COLOR = "#e8f1fc";

function formattingRequests(sheetId: number): sheets_v4.Schema$Request[] {
  const range = (b1: number, b2: number, k1: number, k2: number) =>
    ({ sheetId, startRowIndex: b1 - 1, endRowIndex: b2, startColumnIndex: k1, endColumnIndex: k2 });
  const style = (r: object, userEnteredFormat: sheets_v4.Schema$CellFormat): sheets_v4.Schema$Request =>
    ({ repeatCell: { range: r, cell: { userEnteredFormat }, fields: Object.keys(userEnteredFormat).map((k) => `userEnteredFormat.${k}`).join(",") } });
  const textStyle = (hex: string, bold = false, fontSize = 10) => ({ textFormat: { foregroundColorStyle: { rgbColor: toRgb(hex) }, bold, fontSize } });
  const background = (hex: string) => ({ backgroundColorStyle: { rgbColor: toRgb(hex) } });
  const numberStyle = (r: object, type = "NUMBER", pattern = "#,##0") => style(r, { numberFormat: { type, pattern }, horizontalAlignment: "RIGHT" });
  const columnWidth = (k1: number, k2: number, pixelSize: number): sheets_v4.Schema$Request =>
    ({ updateDimensionProperties: { range: { sheetId, dimension: "COLUMNS", startIndex: k1, endIndex: k2 }, properties: { pixelSize }, fields: "pixelSize" } });
  const section = (row: number, k1: number, k2: number) => [
    style(range(row, row, k1, k1 + 1), textStyle(INK, true, 12)),
    style(range(row + 1, row + 1, k1, k2), { ...textStyle(INK, true), ...background(HEADER_COLOR) }),
    style(range(row + 1, row + 1, k1 + 1, k2), { horizontalAlignment: "RIGHT" }),
  ];
  const conditionalFormat = (r: object, formula: string, hex: string): sheets_v4.Schema$Request => ({
    addConditionalFormatRule: {
      index: 0,
      rule: { ranges: [r], booleanRule: { condition: { type: "CUSTOM_FORMULA", values: [{ userEnteredValue: formula }] }, format: { textFormat: { foregroundColorStyle: { rgbColor: toRgb(hex) }, bold: true } } } },
    },
  });

  const data = (b1: number, b2: number, k: number, headerRow: number) =>
    ({ sourceRange: { sources: headerRow === b1 - 1 ? [range(headerRow, b2, k, k + 1)] : [range(headerRow, headerRow, k, k + 1), range(b1, b2, k, k + 1)] } });
  const buildChart = (
    title: string, row: number, height: number, chartType: "BAR" | "COLUMN",
    [headerRow, b1, b2, label]: [number, number, number, number], seriesDefinitions: [number, string][],
  ): sheets_v4.Schema$Request => ({
    addChart: {
      chart: {
        position: { overlayPosition: { anchorCell: { sheetId, rowIndex: row - 1, columnIndex: 12 }, widthPixels: 620, heightPixels: height } },
        spec: {
          title: title,
          titleTextFormat: { bold: true, fontSize: 12, foregroundColorStyle: { rgbColor: toRgb(INK) } },
          basicChart: {
            chartType, headerCount: 1, legendPosition: seriesDefinitions.length > 1 ? "TOP_LEGEND" : "NO_LEGEND",
            domains: [{ domain: data(b1, b2, label, headerRow) }],
            series: seriesDefinitions.map(([column, hex]) => ({
              series: data(b1, b2, column, headerRow), targetAxis: chartType === "BAR" ? "BOTTOM_AXIS" : "LEFT_AXIS", color: toRgb(hex), colorStyle: { rgbColor: toRgb(hex) },
            })),
          },
        },
      },
    },
  });

  const firstCategoryRow = B.category + 2;
  const lastCategoryRow = firstCategoryRow + CATEGORY_ROWS;
  const firstPeriodRow = B.period + 2;
  return [
    columnWidth(0, 1, 210), columnWidth(1, 5, 120), columnWidth(5, 6, 135), columnWidth(6, 7, 24), columnWidth(7, 8, 200), columnWidth(8, 10, 125), columnWidth(10, 11, 125), columnWidth(11, 12, 24),
    style(range(1, 1, 0, 1), textStyle(INK, true, 18)),
    style(range(3, 5, 0, 1), textStyle(GRAY)), style(range(3, 5, 7, 8), textStyle(GRAY)),
    numberStyle(range(3, 5, 1, 2), "DATE", "d mmm yyyy"), numberStyle(range(3, 5, 8, 9)),
    style(range(3, 3, 1, 2), background(YELLOW)), style(range(3, 3, 8, 9), background(YELLOW)),
    ...[[0, 6], [7, 11]].flatMap(([k1, k2]) => [
      style(range(7, 7, k1!, k2!), { ...textStyle(GRAY), ...background(HEADER_COLOR), horizontalAlignment: "LEFT" }),
      style(range(8, 8, k1!, k2!), { ...textStyle(INK, true, 13), ...background(HEADER_COLOR), numberFormat: { type: "NUMBER", pattern: "#,##0" }, horizontalAlignment: "LEFT" }),
    ]),
    ...section(B.category, 0, 6), ...section(B.fundSource, 7, 10), ...section(B.group, 7, 11), ...section(B.kind, 7, 11), ...section(B.savings, 7, 10),
    ...section(B.assets, 0, 5), ...section(B.assets, 7, 10), ...section(B.assets + 11, 7, 10), ...section(B.target, 7, 10),
    ...section(B.allocation, 0, 2), ...section(B.allocation, 3, 5), ...section(B.allocation, 7, 10), ...section(B.period, 0, 6), ...section(B.period, 7, 8),
    style(range(B.period + 1, B.period + 1, 7, 8), { horizontalAlignment: "RIGHT" }),

    numberStyle(range(firstCategoryRow, lastCategoryRow, 1, 4)), numberStyle(range(firstCategoryRow, lastCategoryRow, 4, 5), "PERCENT", "0%"),
    style(range(firstCategoryRow, lastCategoryRow, 5, 6), textStyle(BLUE)), style(range(firstCategoryRow, firstCategoryRow, 0, 5), textStyle(INK, true)),
    numberStyle(range(B.fundSource + 2, B.group - 1, 8, 9)), numberStyle(range(B.fundSource + 2, B.group - 1, 9, 10), "PERCENT", "0%"),
    ...[B.group, B.kind].flatMap((b) => [numberStyle(range(b + 2, b + 6, 8, 10)), numberStyle(range(b + 2, b + 6, 10, 11), "PERCENT", "0%")]),
    numberStyle(range(B.savings + 2, B.savings + 5, 8, 10)), style(range(B.savings + 2, B.savings + 2, 7, 10), textStyle(INK, true)),
    style(range(B.assets + 2, B.assets + 1 + ASSET_ROWS, 1, 3), { horizontalAlignment: "RIGHT", wrapStrategy: "CLIP" }),
    numberStyle(range(B.assets + 2, B.assets + 1 + ASSET_ROWS, 3, 4)), numberStyle(range(B.assets + 2, B.assets + 1 + ASSET_ROWS, 4, 5), "DATE", "d mmm yyyy"),
    numberStyle(range(B.assets + 2, B.target + 2, 8, 9)), numberStyle(range(B.assets + 2, B.target + 2, 9, 10), "PERCENT", "0%"),
    style(range(B.target + 2, B.target + 2, 7, 8), { numberFormat: { type: "NUMBER", pattern: "#,##0" }, horizontalAlignment: "LEFT" }),
    numberStyle(range(B.allocation + 2, B.allocation + 13, 1, 2)), numberStyle(range(B.allocation + 2, B.allocation + 13, 4, 5)), numberStyle(range(B.allocation + 2, B.allocation + 13, 8, 10)),
    numberStyle(range(firstPeriodRow, firstPeriodRow + PERIOD_COUNT - 1, 0, 2), "DATE", "d mmm yyyy"), style(range(firstPeriodRow, firstPeriodRow + PERIOD_COUNT - 1, 0, 1), { horizontalAlignment: "LEFT" }),
    numberStyle(range(firstPeriodRow, firstPeriodRow + PERIOD_COUNT - 1, 2, 6)), numberStyle(range(firstPeriodRow, firstPeriodRow + PERIOD_COUNT - 1, 7, 8)),

    // Tanda minus dan angka persen tetap terlihat, jadi makna tidak hanya bergantung pada warna.
    conditionalFormat(range(firstCategoryRow, lastCategoryRow, 5, 6), `=AND(ISNUMBER($E${firstCategoryRow});$E${firstCategoryRow}>=0.8)`, ORANGE),
    conditionalFormat(range(firstCategoryRow, lastCategoryRow, 3, 6), `=AND(ISNUMBER($E${firstCategoryRow});$E${firstCategoryRow}>=1)`, RED),
    conditionalFormat(range(8, 8, 3, 6), `=AND(ISNUMBER(D8);D8<0)`, RED),
    conditionalFormat(range(4, 5, 8, 9), `=N(I4)>0`, RED),

    buildChart("Anggaran dan pengeluaran per kategori", 3, 420, "BAR", [B.category + 1, firstCategoryRow + 1, firstCategoryRow + 12, 0], [[1, BLUE], [2, ORANGE]]),
    buildChart("Pengeluaran per sumber dana", 25, 300, "BAR", [B.fundSource + 1, B.fundSource + 2, B.fundSource + 9, 7], [[8, BLUE]]),
    buildChart("Per periode gajian", 46, 340, "COLUMN", [B.period + 1, firstPeriodRow, firstPeriodRow + 11, 0], [[2, BLUE], [3, ORANGE], [4, GREEN]]),
  ];
}

/** Membuat tab Ringkasan di posisi paling depan, atau menggantinya bila masih versi lama buatan setup. */
export async function createSummarySheet(api: sheets_v4.Sheets, spreadsheetId: string, title = SUMMARY_TAB, id = SUMMARY_SHEET_ID): Promise<string> {
  const info = await api.spreadsheets.get({ spreadsheetId, fields: "sheets.properties" });
  const previous = info.data.sheets?.find((s) => s.properties?.title === title)?.properties;
  if (previous && !OLD_SUMMARY_SHEET_IDS.includes(previous.sheetId!)) return `${title}: sudah ada, tidak diubah`;
  // Isian pengguna di dua sel kuning dibawa ke versi baru. Sebelum versi 2, I3 bukan sel isian.
  const userInputs: [number, number][] = [];
  for (const [address, column] of [["B3", 1], ["I3", 8]] as const) {
    if (!previous || (address === "I3" && previous.sheetId === OLD_SUMMARY_SHEET_IDS[0])) continue;
    const v = (await api.spreadsheets.values.get({ spreadsheetId, range: `${title}!${address}`, valueRenderOption: "UNFORMATTED_VALUE" })).data.values?.[0]?.[0];
    if (typeof v === "number") userInputs.push([column, v]);
  }
  // Rumus, format, dan grafik dikirim dalam satu permintaan: semua berhasil, atau tab lama tetap utuh.
  await api.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        ...(previous ? [{ deleteSheet: { sheetId: previous.sheetId! } }] : []),
        { addSheet: { properties: { sheetId: id, title: title, index: 0, gridProperties: { rowCount: B.period + PERIOD_COUNT + 5, columnCount: 20, hideGridlines: true } } } },
        ...formattingRequests(id),
        ...summaryCells().map(([address, rows]) => ({
          updateCells: {
            start: { sheetId: id, rowIndex: Number(address.slice(1)) - 1, columnIndex: address.charCodeAt(0) - 65 },
            rows: rows.map((b) => ({
              values: b.map((v) => ({ userEnteredValue: typeof v === "number" ? { numberValue: v } : v.startsWith("=") ? { formulaValue: v } : v ? { stringValue: v } : {} })),
            })),
            fields: "userEnteredValue",
          },
        })),
        ...userInputs.map(([columnIndex, numberValue]) => ({
          updateCells: { start: { sheetId: id, rowIndex: 2, columnIndex }, rows: [{ values: [{ userEnteredValue: { numberValue } }] }], fields: "userEnteredValue" },
        })),
      ],
    },
  });
  return `${title}: ${previous ? "diganti dengan versi baru" : "dibuat"}`;
}
