/**
 * Tanggal 25, dimajukan ke hari kerja sebelumnya jika libur, tanggal merah, atau cuti bersama.
 * Sumber: SKB 3 Menteri tentang libur nasional dan cuti bersama 2026 dan 2027.
 * Hanya dipakai saat setup; sesudahnya tab Gajian yang berlaku.
 */
export const GAJIAN_AWAL: [tanggal: string, keterangan: string][] = [
  ["2026-12-23", "25 Natal, 24 cuti bersama"],
  ["2027-01-25", ""],
  ["2027-02-25", ""],
  ["2027-03-24", "25 cuti bersama"],
  ["2027-04-23", "25 hari Minggu"],
  ["2027-05-25", ""],
  ["2027-06-25", ""],
  ["2027-07-23", "25 hari Minggu"],
  ["2027-08-25", ""],
  ["2027-09-24", "25 hari Sabtu"],
  ["2027-10-25", ""],
  ["2027-11-25", ""],
  ["2027-12-23", "25 Natal, 24 cuti bersama"],
];
