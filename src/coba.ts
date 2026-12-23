/** Mengukur ketepatan pembaca pesan dengan contoh kalimat, tanpa Telegram dan Google Sheets. Memakai AI hanya jika PAKAI_AI=ya. */
import { AturanExtractor } from "./aturan.ts";
import { ClaudeExtractor } from "./ekstraktor.ts";
import { KATA_KUNCI_AWAL } from "./kataKunciAwal.ts";
import { KATEGORI_AWAL } from "./kategoriAwal.ts";
import type { Kategori, Tipe } from "./model.ts";

const HARI_INI = "2027-01-06"; // Rabu
type Harapan = [jumlah: number | null, kategori: string, tanggal?: string, dana?: string];
const KASUS: [string, Harapan[]][] = [
  ["10.000 buat beli batagor", [[10000, "Food"]]],
  ["batagor 10rb, parkir 2rb", [[10000, "Food"], [2000, "Others"]]],
  ["kemarin bensin 50rb", [[50000, "Transportation", "2027-01-05"]]],
  ["gajian 5jt", [[5000000, "Monthly Salary"]]],
  ["bayar kontrakan 1.360.000", [[1360000, "Home Loan Bill"]]],
  ["token listrik 102k", [[102000, "Electricity Token"]]],
  ["kopi tomoro berdua 45rb", [[45000, "Coffee & Hangout"]]],
  ["sedekah jumat 20rb", [[20000, "Charity"]]],
  ["transfer ibu 1,25jt", [[1250000, "Family"]]],
  ["nabung dana darurat 500rb", [[500000, "Emergency Funds"]]],
  ["beli kulkas 3,2jt pakai tabungan", [[3200000, "Shopping", HARI_INI, "tabungan"]]],
  ["langganan netflix 40rb", [[40000, "Entertainment"]]],
  ["tgl 2 laundry 54.200", [[54200, "Laundry", "2027-01-02"]]],
  ["tanggal 30 desember beli sabun sama sampo 38rb", [[38000, "Supplies", "2026-12-30"]]],
  ["dapet bayaran freelance 300 ribu", [[300000, "Freelance"]]],
  ["beli buah", [[null, "Food"]]],
  ["beli batagor 10", [[null, "Food"]]],
  ["nanti makan di mana?", []],
  ["wah kulkas itu harganya 5jt ya, mahal", []],
  ["besok jadi ke dokter jam 10", []],
];

const kategori: Kategori[] = KATEGORI_AWAL.map(([nama, tipe, kelompok, , keterangan]) => ({
  nama: nama!, tipe: tipe as Tipe, kelompok: kelompok!, keterangan: keterangan!, rekening: "", kataKunci: (KATA_KUNCI_AWAL[nama!] ?? "").split(", "),
}));
const ai = process.env.PAKAI_AI === "ya" ? new ClaudeExtractor() : new AturanExtractor();
let benar = 0;
for (let i = 0; i < KASUS.length; i += 5) {
  const hasil = await Promise.all(
    KASUS.slice(i, i + 5).map(async ([teks, harapan]) => {
      const mulai = performance.now();
      const dapat = (await ai.ekstrak(teks, { hariIni: HARI_INI, kategori, riwayat: async () => [] })).temuan.map((t) => [t.jumlah, t.kategori.nama, t.tanggal, t.sumberDana]);
      const target = harapan.map(([j, k, tgl = HARI_INI, dana = "bulanan"]) => [j, k, tgl, dana]);
      return { teks, dapat, ok: JSON.stringify(dapat) === JSON.stringify(target), ms: Math.round(performance.now() - mulai) };
    }),
  );
  for (const h of hasil) {
    if (h.ok) benar++;
    console.log(`${h.ok ? "✅" : "❌"} ${h.teks} (${h.ms} ms)${h.ok ? "" : ` → ${JSON.stringify(h.dapat)}`}`);
  }
}
console.log(`\n${benar} dari ${KASUS.length} benar`);
