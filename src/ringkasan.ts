import type { Transaksi } from "./model.ts";
import { rupiah } from "./nominal.ts";
import type { Periode } from "./periode.ts";
import { tampilTanggal } from "./tanggal.ts";

const jumlahkan = (t: Transaksi[]) => t.reduce((n, x) => n + x.jumlah, 0);

/** Ringkasan satu periode gajian, berupa teks biasa. */
export function buatRingkasan(semua: Transaksi[], periode: Periode, barisRusak: number[] = []): string {
  const isiPeriode = semua.filter((t) => t.tanggal >= periode.mulai && t.tanggal <= periode.akhir);
  const masuk = jumlahkan(isiPeriode.filter((t) => t.tipe === "pemasukan"));
  const ditabung = jumlahkan(isiPeriode.filter((t) => t.tipe === "tabungan"));
  const keluar = isiPeriode.filter((t) => t.tipe === "pengeluaran");
  const bulanan = keluar.filter((t) => t.sumberDana === "bulanan");
  const dariTabungan = jumlahkan(keluar.filter((t) => t.sumberDana === "tabungan"));

  const baris = [`📊 Ringkasan ${tampilTanggal(periode.mulai)} – ${tampilTanggal(periode.akhir)}`, ""];
  if (isiPeriode.length === 0) baris.push("Belum ada transaksi di periode ini.");
  else {
    baris.push(`Masuk: ${rupiah(masuk)}`, `Keluar: ${rupiah(jumlahkan(bulanan))}`);
    if (ditabung) baris.push(`Ditabung: ${rupiah(ditabung)}`);
    baris.push(`Selisih: ${rupiah(masuk - jumlahkan(bulanan) - ditabung)}`);
    if (dariTabungan) baris.push(`Dibayar dari tabungan: ${rupiah(dariTabungan)} (tidak mengurangi selisih)`);

    const perKategori = new Map<string, number>();
    for (const t of bulanan) perKategori.set(t.kategori, (perKategori.get(t.kategori) ?? 0) + t.jumlah);
    if (perKategori.size) {
      baris.push("", "Pengeluaran per kategori:");
      for (const [k, n] of [...perKategori].sort((a, b) => b[1] - a[1])) baris.push(`• ${k}: ${rupiah(n)}`);
    }

    const perRekening = new Map<string, number>();
    for (const t of keluar) perRekening.set(t.rekening || "Belum diisi", (perRekening.get(t.rekening || "Belum diisi") ?? 0) + t.jumlah);
    if (perRekening.size) {
      baris.push("", `Pengeluaran per sumber dana${dariTabungan ? " (termasuk dari tabungan)" : ""}:`);
      for (const [r, n] of [...perRekening].sort((a, b) => b[1] - a[1])) baris.push(`• ${r}: ${rupiah(n)}`);
    }
  }
  if (barisRusak.length) {
    baris.push("", `⚠️ Baris yang tidak terhitung di tab Transaksi: ${barisRusak.slice(0, 10).join(", ")}${barisRusak.length > 10 ? ", …" : ""}`);
  }
  return baris.join("\n");
}
