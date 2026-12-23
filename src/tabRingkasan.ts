import type { sheets_v4 } from "@googleapis/sheets";

export const TAB_RINGKASAN = "Ringkasan";
/** Id tab sekaligus menandai versinya. Versi lama buatan setup diganti; tab lain bernama sama tidak disentuh. */
const ID_RINGKASAN = 20270104;
const ID_LAMA = [20270101, 20270102, 20270103];

type Sel = string | number;
const MULAI = "$B$4";
const AKHIR = "$B$5";
const BARIS_KATEGORI = 30;
const BARIS_ASET = 25;
const JUMLAH_PERIODE = 24;
/** Baris judul setiap bagian; isi dimulai dua baris di bawahnya. */
const B = { kpi: 7, kategori: 10, sumber: 10, kelompok: 25, jenis: 33, tabungan: 40, aset: 46, target: 66, alokasi: 75, periode: 90 };

const T = (k: string) => `Transaksi!${k}:${k}`;
const rentang = (mulai: string, akhir: string) => `${T("B")};">="&${mulai};${T("B")};"<="&${akhir}`;
/** Pemisah ";" diterima semua bahasa sheet, asalkan tidak memakai array literal {…}. */
const total = (tipe: string, mulai: string, akhir: string, dana = "") =>
  `SUMIFS(${T("D")};${T("C")};"${tipe}";${rentang(mulai, akhir)}${dana ? `;${T("G")};"${dana}"` : ""})`;
const BULANAN = "<>tabungan";

/** Anggaran satu kategori: baris dengan berlaku_mulai terbaru yang tidak melewati akhir periode. */
const anggaran = (sel: string) =>
  `LET(m;MAXIFS(Anggaran!F:F;Anggaran!A:A;${sel};Anggaran!C:C;">=0";Anggaran!F:F;"<="&${AKHIR});SUMIFS(Anggaran!C:C;Anggaran!A:A;${sel};Anggaran!F:F;m))`;
/** Semua pos anggaran yang berlaku, lalu diolah oleh rumus isi dengan nama b (kategori, pos, jumlah, rekening, penerima, mulai, kantong, transfer). */
const posBerlaku = (isi: string) =>
  `LET(a;FILTER(Anggaran!A:H;ISNUMBER(Anggaran!C:C);ISNUMBER(Anggaran!F:F);Anggaran!F:F<=${AKHIR});k;CHOOSECOLS(a;1);t;CHOOSECOLS(a;6);b;FILTER(a;t=MAP(k;LAMBDA(x;MAX(FILTER(t;k=x)))));${isi})`;
/** Nilai terakhir setiap aset (nama + lokasi) sampai satu tanggal, dengan nama s: kategori, nama, lokasi, nilai, tanggal. */
const asetTerkini = (tanggal: string, isi: string) =>
  `LET(d;FILTER(HSTACK(Aset!C:C;Aset!D:D;IF(Aset!E:E="";"Belum diisi";Aset!E:E);Aset!F:F;Aset!B:B;LOWER(Aset!D:D&"|"&Aset!E:E);ROW(Aset!B:B));ISNUMBER(Aset!B:B);ISNUMBER(Aset!F:F);Aset!B:B<=${tanggal});s;SORTN(SORT(d;5;FALSE;7;FALSE);9999;2;6;TRUE);${isi})`;
const totalAset = (tanggal: string) => `IFERROR(${asetTerkini(tanggal, "SUM(CHOOSECOLS(s;4))")};0)`;
const array = (rumus: string, kosong: string) => `=ARRAYFORMULA(IFERROR(${rumus};"${kosong}"))`;
const kelompokkan = (kolom: number, nilai: number, sumber: string, batas: number) =>
  `QUERY(${sumber};"select Col${kolom}, sum(Col${nilai}) group by Col${kolom} order by sum(Col${nilai}) desc limit ${batas} label sum(Col${nilai}) ''";0)`;
const deret = (n: number, buat: (r: number) => Sel[], mulai: number) => Array.from({ length: n }, (_, i) => buat(mulai + i));

/** Isi tab Ringkasan: [alamat awal, baris-baris]. Tanda "=" di depan berarti rumus. */
export function isiRingkasan(): [string, Sel[][]][] {
  const kat = B.kategori + 3;
  const katAkhir = kat + BARIS_KATEGORI - 1;
  const perLabel = (kolomKategori: number) => (r: number): Sel[] => [
    `=IFERROR(${posBerlaku(`SUM(FILTER(CHOOSECOLS(b;3);IFERROR(VLOOKUP(CHOOSECOLS(b;1);Kategori!$A:$D;${kolomKategori};FALSE);"")=$H${r}))`)};0)`,
    `=IF($H${r}="";"";SUMPRODUCT((${T("B")}>=${MULAI})*(${T("B")}<=${AKHIR})*(${T("G")}<>"tabungan")*(${T("C")}<>"pemasukan")*(IFERROR(VLOOKUP(${T("E")};Kategori!$A:$D;${kolomKategori};FALSE);"")=$H${r});${T("D")}))`,
    `=IF($A$8=0;"";I${r}/$A$8)`,
  ];
  const alokasi = (kolom: number) =>
    array(posBerlaku(kelompokkan(1, 2, `HSTACK(IF(CHOOSECOLS(b;${kolom})="";"Belum diisi";CHOOSECOLS(b;${kolom}));CHOOSECOLS(b;3))`, 12)), "Anggaran belum diisi");
  const tertransfer = (syarat: string) =>
    `IFERROR(${posBerlaku(`SUM(FILTER(CHOOSECOLS(b;3);ISNUMBER(CHOOSECOLS(b;8));CHOOSECOLS(b;8)>=${MULAI};CHOOSECOLS(b;8)<=${AKHIR}${syarat}))`)};0)`;
  const tabel = (label: string[], kolomKategori: number, mulai: number): Sel[][] => label.map((l, i) => [l, ...perLabel(kolomKategori)(mulai + i)]);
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
        `=${total("pemasukan", MULAI, AKHIR)}`, `=${total("pengeluaran", MULAI, AKHIR, BULANAN)}`, `=${total("tabungan", MULAI, AKHIR)}`, "=A8-B8-C8",
        `=IF(B${kat - 1}=0;"-";D${kat - 1})`, `=IF(B${kat - 1}+I${B.tabungan + 2}=0;"-";A8-B${kat - 1}-I${B.tabungan + 2})`,
      ],
    ]],
    [`H${B.kpi}`, [["Total aset", "Dari periode lalu", "Dari tabungan", "Sudah ditransfer"], [`=${totalAset(AKHIR)}`, `=H8-${totalAset(`${MULAI}-1`)}`, `=${total("pengeluaran", MULAI, AKHIR, "tabungan")}`, `=${tertransfer("")}`]]],

    [`A${B.kategori}`, [
      ["Anggaran dan pengeluaran per kategori"],
      ["Kategori", "Anggaran", "Terpakai", "Sisa", "% terpakai", ""],
      ["Total", `=SUM(B${kat}:B${katAkhir})`, `=B8`, `=IF(B${kat - 1}=0;"";B${kat - 1}-C${kat - 1})`, `=IF(N(B${kat - 1})=0;"";C${kat - 1}/B${kat - 1})`, `=IF(E${kat - 1}="";"";REPT("█";ROUND(10*MIN(1;E${kat - 1}))))`],
      [`=IFERROR(LET(k;UNIQUE(VSTACK(FILTER(Kategori!A:A;Kategori!B:B="pengeluaran");IFERROR(FILTER(${T("E")};${T("C")}="pengeluaran";${T("G")}<>"tabungan";${T("B")}>=${MULAI};${T("B")}<=${AKHIR});"")));n;FILTER(k;k<>"");p;MAP(n;LAMBDA(x;SUMIFS(${T("D")};${T("E")};x;${T("C")};"pengeluaran";${T("G")};"${BULANAN}";${rentang(MULAI, AKHIR)})));g;MAP(n;LAMBDA(x;${anggaran("x")}));ARRAY_CONSTRAIN(FILTER(SORT(n;p;FALSE;g;FALSE);SORT(p+g;p;FALSE;g;FALSE)>0);${BARIS_KATEGORI};1));"")`],
    ]],
    [`B${kat}`, deret(BARIS_KATEGORI, (r) => [
      `=IF($A${r}="";"";LET(n;${anggaran(`$A${r}`)};IF(n=0;"";n)))`,
      `=IF($A${r}="";"";SUMIFS(${T("D")};${T("E")};$A${r};${T("C")};"pengeluaran";${T("G")};"${BULANAN}";${rentang(MULAI, AKHIR)}))`,
      `=IF(N(B${r})=0;"";B${r}-C${r})`,
      `=IF(N(B${r})=0;"";C${r}/B${r})`,
      `=IF(E${r}="";"";REPT("█";ROUND(10*MIN(1;E${r}))))`,
    ], kat)],

    [`H${B.sumber}`, [
      ["Pengeluaran per sumber dana (termasuk dari tabungan)"],
      ["Sumber dana", "Jumlah", "% keluar"],
      [array(kelompokkan(1, 2, `FILTER(HSTACK(IF(${T("L")}="";"Belum diisi";${T("L")});${T("D")});${T("C")}="pengeluaran";ISNUMBER(${T("D")});${T("B")}>=${MULAI};${T("B")}<=${AKHIR})`, 12), "Belum ada pengeluaran")],
    ]],
    [`J${B.sumber + 2}`, deret(12, (r) => [`=IF(N(I${r})=0;"";I${r}/($B$8+$J$8))`], B.sumber + 2)],
    [`H${B.kelompok}`, [["Per kelompok"], ["Kelompok", "Anggaran", "Terpakai", "Anggaran / masuk"], ...tabel(["Life", "Fun", "Improving", "Gift", "Saving"], 3, B.kelompok + 2)]],
    [`H${B.jenis}`, [["Kebutuhan, keinginan, sedekah, tabungan"], ["Jenis", "Anggaran", "Terpakai", "Anggaran / masuk"], ...tabel(["Needs", "Wants", "Charity", "Savings"], 4, B.jenis + 2)]],
    // Baris total di atas daftar supaya kategori tabungan baru bisa bertambah ke bawah.
    [`H${B.tabungan}`, [
      ["Target tabungan"],
      ["Tabungan", "Target", "Terisi"],
      ["Total", `=IFERROR(${posBerlaku(`SUM(IFERROR(FILTER(CHOOSECOLS(b;3);COUNTIFS(Kategori!A:A;CHOOSECOLS(b;1);Kategori!B:B;"tabungan")>0);0))`)};0)`, "=C8"],
      [`=IFERROR(ARRAY_CONSTRAIN(FILTER(Kategori!A:A;Kategori!B:B="tabungan");3;1);"")`],
    ]],
    [`I${B.tabungan + 3}`, deret(3, (r) => [
      `=IF($H${r}="";"";${anggaran(`$H${r}`)})`,
      `=IF($H${r}="";"";SUMIFS(${T("D")};${T("E")};$H${r};${T("C")};"tabungan";${rentang(MULAI, AKHIR)}))`,
    ], B.tabungan + 3)],

    [`A${B.aset}`, [
      ["Aset (nilai terakhir)"],
      ["Kategori", "Nama", "Lokasi", "Nilai", "Dicatat"],
      [array(asetTerkini(AKHIR, `ARRAY_CONSTRAIN(CHOOSECOLS(SORT(FILTER(s;CHOOSECOLS(s;4)>0);4;FALSE);1;2;3;4;5);${BARIS_ASET};5)`), "Belum ada aset")],
    ]],
    [`H${B.aset}`, [["Aset per lokasi"], ["Lokasi", "Jumlah", "% aset"], [array(asetTerkini(AKHIR, kelompokkan(3, 4, "FILTER(s;CHOOSECOLS(s;4)>0)", 8)), "Belum ada aset")]]],
    [`J${B.aset + 2}`, deret(8, (r) => [`=IF(N(I${r})=0;"";I${r}/$H$8)`], B.aset + 2)],
    [`H${B.aset + 11}`, [["Aset per kategori"], ["Kategori", "Jumlah", "% aset"], [array(asetTerkini(AKHIR, kelompokkan(1, 4, "FILTER(s;CHOOSECOLS(s;4)>0)", 6)), "Belum ada aset")]]],
    [`J${B.aset + 13}`, deret(6, (r) => [`=IF(N(I${r})=0;"";I${r}/$H$8)`], B.aset + 13)],
    [`H${B.target}`, [["Target aset"], ["Target", "Terkumpul", "% target"], [`=IF(N($I$3)=0;"Belum diisi";$I$3)`, "=$H$8", `=IF(N($I$3)=0;"";$H$8/$I$3)`]]],

    [`A${B.alokasi}`, [
      ["Alokasi per rekening"],
      ["Rekening", "Jumlah"],
      [alokasi(4)],
    ]],
    [`D${B.alokasi}`, [["Alokasi per kantong"], ["Kantong", "Jumlah"], [alokasi(7)]]],
    [`H${B.alokasi}`, [
      ["Alokasi per penerima"],
      ["Penerima", "Jumlah", "Ditransfer"],
      [alokasi(5)],
    ]],
    [`J${B.alokasi + 2}`, deret(12, (r) => [`=IF(N($I${r})=0;"";${tertransfer(`;IF(CHOOSECOLS(b;5)="";"Belum diisi";CHOOSECOLS(b;5))=$H${r}`)})`], B.alokasi + 2)],

    [`A${B.periode}`, [
      ["Per periode gajian"],
      ["Mulai", "Akhir", "Pemasukan", "Pengeluaran", "Ditabung", "Selisih", "", "Total aset"],
      ...deret(JUMLAH_PERIODE, (r) => {
        const i = r - B.periode - 2;
        const g = `INDEX(Gajian!$A:$A;${i + 2})`;
        const berikut = `INDEX(Gajian!$A:$A;${i + 3})`;
        const ada = (rumus: string) => `=IF($A${r}="";"";${rumus})`;
        return [
          `=IF(OR(${g}="";${g}>TODAY());"";${g})`,
          ada(`IF(${berikut}="";EDATE($A${r};1);${berikut})-1`),
          ada(total("pemasukan", `$A${r}`, `$B${r}`)),
          ada(total("pengeluaran", `$A${r}`, `$B${r}`, BULANAN)),
          ada(total("tabungan", `$A${r}`, `$B${r}`)),
          ada(`C${r}-D${r}-E${r}`),
          "",
          ada(totalAset(`$B${r}`)),
        ];
      }, B.periode + 2),
    ]],
  ];
}

const warna = (hex: string) => ({ red: parseInt(hex.slice(1, 3), 16) / 255, green: parseInt(hex.slice(3, 5), 16) / 255, blue: parseInt(hex.slice(5, 7), 16) / 255 });
const BIRU = "#257de0", ORANYE = "#f47230", HIJAU = "#00b894", TINTA = "#191919", ABU = "#666666", MERAH = "#dc3c3d", KUNING = "#fff5cc", KEPALA = "#e8f1fc";

function tampilan(sheetId: number): sheets_v4.Schema$Request[] {
  const range = (b1: number, b2: number, k1: number, k2: number) =>
    ({ sheetId, startRowIndex: b1 - 1, endRowIndex: b2, startColumnIndex: k1, endColumnIndex: k2 });
  const gaya = (r: object, userEnteredFormat: sheets_v4.Schema$CellFormat): sheets_v4.Schema$Request =>
    ({ repeatCell: { range: r, cell: { userEnteredFormat }, fields: Object.keys(userEnteredFormat).map((k) => `userEnteredFormat.${k}`).join(",") } });
  const teks = (hex: string, bold = false, fontSize = 10) => ({ textFormat: { foregroundColorStyle: { rgbColor: warna(hex) }, bold, fontSize } });
  const latar = (hex: string) => ({ backgroundColorStyle: { rgbColor: warna(hex) } });
  const angka = (r: object, type = "NUMBER", pattern = "#,##0") => gaya(r, { numberFormat: { type, pattern }, horizontalAlignment: "RIGHT" });
  const lebar = (k1: number, k2: number, pixelSize: number): sheets_v4.Schema$Request =>
    ({ updateDimensionProperties: { range: { sheetId, dimension: "COLUMNS", startIndex: k1, endIndex: k2 }, properties: { pixelSize }, fields: "pixelSize" } });
  const bagian = (baris: number, k1: number, k2: number) => [
    gaya(range(baris, baris, k1, k1 + 1), teks(TINTA, true, 12)),
    gaya(range(baris + 1, baris + 1, k1, k2), { ...teks(TINTA, true), ...latar(KEPALA) }),
    gaya(range(baris + 1, baris + 1, k1 + 1, k2), { horizontalAlignment: "RIGHT" }),
  ];
  const syarat = (r: object, rumus: string, hex: string): sheets_v4.Schema$Request => ({
    addConditionalFormatRule: {
      index: 0,
      rule: { ranges: [r], booleanRule: { condition: { type: "CUSTOM_FORMULA", values: [{ userEnteredValue: rumus }] }, format: { textFormat: { foregroundColorStyle: { rgbColor: warna(hex) }, bold: true } } } },
    },
  });

  const data = (b1: number, b2: number, k: number, kepala: number) =>
    ({ sourceRange: { sources: kepala === b1 - 1 ? [range(kepala, b2, k, k + 1)] : [range(kepala, kepala, k, k + 1), range(b1, b2, k, k + 1)] } });
  const grafik = (
    judul: string, baris: number, tinggi: number, chartType: "BAR" | "COLUMN",
    [kepala, b1, b2, label]: [number, number, number, number], seri: [number, string][],
  ): sheets_v4.Schema$Request => ({
    addChart: {
      chart: {
        position: { overlayPosition: { anchorCell: { sheetId, rowIndex: baris - 1, columnIndex: 12 }, widthPixels: 620, heightPixels: tinggi } },
        spec: {
          title: judul,
          titleTextFormat: { bold: true, fontSize: 12, foregroundColorStyle: { rgbColor: warna(TINTA) } },
          basicChart: {
            chartType, headerCount: 1, legendPosition: seri.length > 1 ? "TOP_LEGEND" : "NO_LEGEND",
            domains: [{ domain: data(b1, b2, label, kepala) }],
            series: seri.map(([kolom, hex]) => ({
              series: data(b1, b2, kolom, kepala), targetAxis: chartType === "BAR" ? "BOTTOM_AXIS" : "LEFT_AXIS", color: warna(hex), colorStyle: { rgbColor: warna(hex) },
            })),
          },
        },
      },
    },
  });

  const kat = B.kategori + 2;
  const katAkhir = kat + BARIS_KATEGORI;
  const per = B.periode + 2;
  return [
    lebar(0, 1, 210), lebar(1, 5, 120), lebar(5, 6, 135), lebar(6, 7, 24), lebar(7, 8, 200), lebar(8, 10, 125), lebar(10, 11, 125), lebar(11, 12, 24),
    gaya(range(1, 1, 0, 1), teks(TINTA, true, 18)),
    gaya(range(3, 5, 0, 1), teks(ABU)), gaya(range(3, 5, 7, 8), teks(ABU)),
    angka(range(3, 5, 1, 2), "DATE", "d mmm yyyy"), angka(range(3, 5, 8, 9)),
    gaya(range(3, 3, 1, 2), latar(KUNING)), gaya(range(3, 3, 8, 9), latar(KUNING)),
    ...[[0, 6], [7, 11]].flatMap(([k1, k2]) => [
      gaya(range(7, 7, k1!, k2!), { ...teks(ABU), ...latar(KEPALA), horizontalAlignment: "LEFT" }),
      gaya(range(8, 8, k1!, k2!), { ...teks(TINTA, true, 13), ...latar(KEPALA), numberFormat: { type: "NUMBER", pattern: "#,##0" }, horizontalAlignment: "LEFT" }),
    ]),
    ...bagian(B.kategori, 0, 6), ...bagian(B.sumber, 7, 10), ...bagian(B.kelompok, 7, 11), ...bagian(B.jenis, 7, 11), ...bagian(B.tabungan, 7, 10),
    ...bagian(B.aset, 0, 5), ...bagian(B.aset, 7, 10), ...bagian(B.aset + 11, 7, 10), ...bagian(B.target, 7, 10),
    ...bagian(B.alokasi, 0, 2), ...bagian(B.alokasi, 3, 5), ...bagian(B.alokasi, 7, 10), ...bagian(B.periode, 0, 6), ...bagian(B.periode, 7, 8),
    gaya(range(B.periode + 1, B.periode + 1, 7, 8), { horizontalAlignment: "RIGHT" }),

    angka(range(kat, katAkhir, 1, 4)), angka(range(kat, katAkhir, 4, 5), "PERCENT", "0%"),
    gaya(range(kat, katAkhir, 5, 6), teks(BIRU)), gaya(range(kat, kat, 0, 5), teks(TINTA, true)),
    angka(range(B.sumber + 2, B.kelompok - 1, 8, 9)), angka(range(B.sumber + 2, B.kelompok - 1, 9, 10), "PERCENT", "0%"),
    ...[B.kelompok, B.jenis].flatMap((b) => [angka(range(b + 2, b + 6, 8, 10)), angka(range(b + 2, b + 6, 10, 11), "PERCENT", "0%")]),
    angka(range(B.tabungan + 2, B.tabungan + 5, 8, 10)), gaya(range(B.tabungan + 2, B.tabungan + 2, 7, 10), teks(TINTA, true)),
    gaya(range(B.aset + 2, B.aset + 1 + BARIS_ASET, 1, 3), { horizontalAlignment: "RIGHT", wrapStrategy: "CLIP" }),
    angka(range(B.aset + 2, B.aset + 1 + BARIS_ASET, 3, 4)), angka(range(B.aset + 2, B.aset + 1 + BARIS_ASET, 4, 5), "DATE", "d mmm yyyy"),
    angka(range(B.aset + 2, B.target + 2, 8, 9)), angka(range(B.aset + 2, B.target + 2, 9, 10), "PERCENT", "0%"),
    gaya(range(B.target + 2, B.target + 2, 7, 8), { numberFormat: { type: "NUMBER", pattern: "#,##0" }, horizontalAlignment: "LEFT" }),
    angka(range(B.alokasi + 2, B.alokasi + 13, 1, 2)), angka(range(B.alokasi + 2, B.alokasi + 13, 4, 5)), angka(range(B.alokasi + 2, B.alokasi + 13, 8, 10)),
    angka(range(per, per + JUMLAH_PERIODE - 1, 0, 2), "DATE", "d mmm yyyy"), gaya(range(per, per + JUMLAH_PERIODE - 1, 0, 1), { horizontalAlignment: "LEFT" }),
    angka(range(per, per + JUMLAH_PERIODE - 1, 2, 6)), angka(range(per, per + JUMLAH_PERIODE - 1, 7, 8)),

    // Tanda minus dan angka persen tetap terlihat, jadi makna tidak hanya bergantung pada warna.
    syarat(range(kat, katAkhir, 5, 6), `=AND(ISNUMBER($E${kat});$E${kat}>=0.8)`, ORANYE),
    syarat(range(kat, katAkhir, 3, 6), `=AND(ISNUMBER($E${kat});$E${kat}>=1)`, MERAH),
    syarat(range(8, 8, 3, 6), `=AND(ISNUMBER(D8);D8<0)`, MERAH),
    syarat(range(4, 5, 8, 9), `=N(I4)>0`, MERAH),

    grafik("Anggaran dan pengeluaran per kategori", 3, 420, "BAR", [B.kategori + 1, kat + 1, kat + 12, 0], [[1, BIRU], [2, ORANYE]]),
    grafik("Pengeluaran per sumber dana", 25, 300, "BAR", [B.sumber + 1, B.sumber + 2, B.sumber + 9, 7], [[8, BIRU]]),
    grafik("Per periode gajian", 46, 340, "COLUMN", [B.periode + 1, per, per + 11, 0], [[2, BIRU], [3, ORANYE], [4, HIJAU]]),
  ];
}

/** Membuat tab Ringkasan di posisi paling depan, atau menggantinya bila masih versi lama buatan setup. */
export async function buatTabRingkasan(api: sheets_v4.Sheets, spreadsheetId: string, judul = TAB_RINGKASAN, id = ID_RINGKASAN): Promise<string> {
  const info = await api.spreadsheets.get({ spreadsheetId, fields: "sheets.properties" });
  const lama = info.data.sheets?.find((s) => s.properties?.title === judul)?.properties;
  if (lama && !ID_LAMA.includes(lama.sheetId!)) return `${judul}: sudah ada, tidak diubah`;
  // Isian pengguna di dua sel kuning dibawa ke versi baru. Sebelum versi 2, I3 bukan sel isian.
  const isian: [number, number][] = [];
  for (const [alamat, kolom] of [["B3", 1], ["I3", 8]] as const) {
    if (!lama || (alamat === "I3" && lama.sheetId === ID_LAMA[0])) continue;
    const v = (await api.spreadsheets.values.get({ spreadsheetId, range: `${judul}!${alamat}`, valueRenderOption: "UNFORMATTED_VALUE" })).data.values?.[0]?.[0];
    if (typeof v === "number") isian.push([kolom, v]);
  }
  // Rumus, format, dan grafik dikirim dalam satu permintaan: semua berhasil, atau tab lama tetap utuh.
  await api.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        ...(lama ? [{ deleteSheet: { sheetId: lama.sheetId! } }] : []),
        { addSheet: { properties: { sheetId: id, title: judul, index: 0, gridProperties: { rowCount: B.periode + JUMLAH_PERIODE + 5, columnCount: 20, hideGridlines: true } } } },
        ...tampilan(id),
        ...isiRingkasan().map(([alamat, baris]) => ({
          updateCells: {
            start: { sheetId: id, rowIndex: Number(alamat.slice(1)) - 1, columnIndex: alamat.charCodeAt(0) - 65 },
            rows: baris.map((b) => ({
              values: b.map((v) => ({ userEnteredValue: typeof v === "number" ? { numberValue: v } : v.startsWith("=") ? { formulaValue: v } : v ? { stringValue: v } : {} })),
            })),
            fields: "userEnteredValue",
          },
        })),
        ...isian.map(([columnIndex, numberValue]) => ({
          updateCells: { start: { sheetId: id, rowIndex: 2, columnIndex }, rows: [{ values: [{ userEnteredValue: { numberValue } }] }], fields: "userEnteredValue" },
        })),
      ],
    },
  });
  return `${judul}: ${lama ? "diganti dengan versi baru" : "dibuat"}`;
}
