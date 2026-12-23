import type { HasilEkstraksi, KonteksEkstraksi, Temuan, TransactionExtractor } from "./ekstraktor.ts";
import type { Kategori, SumberDana, Tipe, Transaksi } from "./model.ts";
import { nomorPenanda, pindahUang, POLA_PENANDA, tandaiRekening, type Sebutan } from "./rekening.ts";
import { temukanNominal, type NominalDitemukan } from "./nominal.ts";
import { bacaTanggal, geserHari } from "./tanggal.ts";

const BULAN = ["jan", "feb", "mar", "apr", "mei", "jun", "jul", "agu", "sep", "okt", "nov", "des"];
const HARI = ["minggu", "senin", "selasa", "rabu", "kamis", "jumat", "sabtu"];
const POLA_BULAN = "jan(?:uari)?|feb(?:ruari)?|mar(?:et)?|apr(?:il)?|mei|juni?|juli?|agu(?:stus|s)?|sept?(?:ember)?|okt(?:ober)?|nov(?:ember)?|des(?:ember)?";

const DANA_TABUNGAN = /\b(?:pakai|pake|dari|ambil|pakek)\s+(?:uang\s+|dana\s+)?tabungan\b/iu;
export const MENABUNG = /\b(?:nabung|menabung|ditabung|tabung|setor tabungan)\b/iu;
export const KELUAR = /\b(?:pengeluaran|beli|beliin|bayar|bayarin|jajan|belanja|kasih|ngasih|isi|topup|top up|sewa|servis|service|sedekah)\b/iu;
const MASUK = /\b(?:pemasukan|gajian|dapat|dapet|terima|nerima|dikasih|dikirimi|(?:uang|gaji|transferan) masuk|cair|(?:transfer(?:an)?|tf|kiriman) dari)\b/iu;
/** Pesan bernominal yang lebih mirip obrolan atau rencana daripada transaksi. */
export const RAGU = /\?|\b(?:harganya|kalau|kalo|nanti|ntar|besok|mau|rencana(?:nya)?|pengen|pengin|kira-kira|kira2|berapa|gimana|yuk|belum|jangan|batal|misal(?:nya)?|seandainya|(?:nggak|ngga|gak|ga|tidak) jadi)\b/iu;
const PEMISAH = /\n|;|,(?=\s)|\s\+\s|\s+dan\s+/iu;
const PINGGIR = /^(?:[\s,.:;@+-]+|(?:buat|untuk|utk|sama|seharga|harga|sebesar|senilai|total|rupiah|perak|dan|di)\b(?=\s|$))+|(?:[\s,.:;@+-]+|\s(?:buat|untuk|utk|sama|seharga|harga|sebesar|senilai|total|rupiah|dan|di))+$/giu;

/** Mencari satu keterangan tanggal dan membuangnya dari teks. */
export function ambilTanggal(teks: string, hariIni: string): { tanggal: string | null; sisa: string } {
  const coba: [RegExp, (m: RegExpExecArray) => string | null][] = [
    [/\b(?:kemarin lusa|kemaren lusa|dua hari (?:yang )?lalu)\b/iu, () => geserHari(hariIni, -2)],
    [/\b(\d{1,2}) hari (?:yang |yg )?lalu\b/iu, (m) => geserHari(hariIni, -Number(m[1]))],
    [new RegExp(`\\b(?:hari\\s+(${HARI.join("|")})(?:\\s+(?:lalu|kemarin|kemaren))?|(${HARI.join("|")})\\s+(?:lalu|kemarin|kemaren))\\b`, "iu"), (m) => {
      const selisih = (new Date(`${hariIni}T00:00:00Z`).getUTCDay() - HARI.indexOf((m[1] ?? m[2])!.toLowerCase()) + 7) % 7;
      const mundur = selisih === 0 && /lalu|kemar/iu.test(m[0]) ? 7 : selisih;
      return geserHari(hariIni, -mundur);
    }],
    [/\b(?:kemarin|kemaren|semalam|tadi malam)\b/iu, (m) => (/kemar/iu.test(m[0]) ? geserHari(hariIni, -1) : hariIni)],
    [/\b(?:hari ini|barusan|tadi(?: (?:pagi|siang|sore))?)\b/iu, () => hariIni],
    [/\b(?:(?:tgl|tanggal)\s+)?(\d{4}-\d{2}-\d{2})\b/iu, (m) => bacaTanggal(m[1]!, hariIni)],
    [new RegExp(`\\b(?:(?:tgl|tanggal)\\.?\\s+)?(\\d{1,2})\\s+(${POLA_BULAN})\\b(?:\\s+(\\d{4})\\b)?`, "iu"), (m) => {
      const bulan = BULAN.indexOf(m[2]!.slice(0, 3).toLowerCase()) + 1;
      return bacaTanggal(`${m[1]}/${bulan}${m[3] ? `/${m[3]}` : ""}`, hariIni);
    }],
    [/\b(?:tgl|tanggal)\.?\s+(\d{1,2}(?:[/-]\d{1,2}(?:[/-]\d{4})?)?)(?![\d.,]*\d|\s*(?:rb|ribu|k|jt|juta)\b)/iu, (m) => bacaTanggal(m[1]!, hariIni)],
    [/(?<![\d/])(\d{1,2}[/-]\d{1,2}[/-]\d{4})(?![\d/])/u, (m) => bacaTanggal(m[1]!, hariIni)],
  ];
  for (const [pola, baca] of coba) {
    const m = pola.exec(teks);
    const tanggal = m && baca(m);
    if (m && tanggal) return { tanggal, sisa: `${teks.slice(0, m.index)} ${teks.slice(m.index + m[0].length)}` };
  }
  return { tanggal: null, sisa: teks };
}

/** Membaca pilihan kategori yang ditulis sendiri, misalnya "(masuk alokasi food)" atau "ambil dari food". */
export function ambilPilihan(teks: string, kategori: Kategori[]): { pilihan: Kategori | null; sisa: string } {
  const m = /\(?\b(?:masuk(?:in)?|ambil|(?:di)?talangin)\s+(?:ke\s+|dari\s+)?(?:dana\s+|alokasi\s+|kategori\s+)*([\p{L}& ]+)\)?\s*$/iu.exec(teks);
  const nama = m?.[1]!.trim().toLowerCase();
  const pilihan = kategori.find((k) => k.nama.toLowerCase() === nama) ?? null;
  return { pilihan, sisa: pilihan ? teks.slice(0, m!.index) : teks };
}

interface Bagian { deskripsi: string; nominal: NominalDitemukan }

const rapikan = (s: string) => s.replace(/\s+/g, " ").replace(PINGGIR, "").trim();

/** Memecah pesan menjadi satu bagian per nominal. */
export function pecah(teks: string): Bagian[] {
  const hasil: Bagian[] = [];
  let tertunda = "";
  for (const potong of teks.split(PEMISAH)) {
    const nominal = temukanNominal(potong).filter((n) => n.jelas);
    if (nominal.length === 0) {
      // "roti, kopi 50rb" digabung ke nominal sesudahnya; "50rb roti, kopi" ke nominal sebelumnya.
      const akhir = hasil.at(-1);
      if (akhir && hasil.length === 1 && temukanNominal(teks).filter((n) => n.jelas).length === 1) akhir.deskripsi = rapikan(`${akhir.deskripsi}, ${potong}`);
      else tertunda += `${potong}, `;
      continue;
    }
    if (/^\s*(?:jadi\s+)?total(?:nya)?\b/iu.test(potong) && hasil.length > 0) continue;
    const didepan = rapikan(potong.slice(0, nominal[0]!.mulai)) === "";
    nominal.forEach((n, i) => {
      const [dari, sampai] = didepan
        ? [n.akhir, nominal[i + 1]?.mulai ?? potong.length]
        : [nominal[i - 1]?.akhir ?? 0, n.mulai];
      const ekor = !didepan && i === nominal.length - 1 ? potong.slice(n.akhir) : "";
      hasil.push({ deskripsi: rapikan(`${tertunda}${potong.slice(dari, sampai)} ${ekor}`), nominal: n });
      tertunda = "";
    });
  }
  return hasil;
}

const kunciRiwayat = (s: string) => s.toLowerCase().replace(/^(?:beli|bayar)\s+/u, "").replace(/\s+/g, " ").trim();

/**
 * Kata kunci yang muncul paling awal menang ("grab ke kost" = Transportation).
 * Jika mulai di tempat yang sama, yang terpanjang menang ("kopi seduh" mengalahkan "kopi").
 */
export function cariKategori(deskripsi: string, kategori: Kategori[]): Kategori | null {
  const teks = ` ${deskripsi.toLowerCase().replace(/[^\p{L}\p{N}-]+/gu, " ").trim()} `;
  let terbaik: { k: Kategori; posisi: number; panjang: number } | null = null;
  for (const k of kategori) {
    for (const kata of k.kataKunci) {
      const posisi = teks.indexOf(` ${kata} `);
      if (posisi < 0) continue;
      const lebihBaik = !terbaik || posisi < terbaik.posisi || (posisi === terbaik.posisi && kata.length > terbaik.panjang);
      if (lebihBaik) terbaik = { k, posisi, panjang: kata.length };
    }
  }
  return terbaik?.k ?? null;
}

function tentukanTipe(teks: string): Tipe | null {
  if (MENABUNG.test(teks)) return "tabungan";
  if (KELUAR.test(teks)) return "pengeluaran";
  return MASUK.test(teks) ? "pemasukan" : null;
}

function pilihKategori(deskripsi: string, kategori: Kategori[], riwayat: Transaksi[]): { k: Kategori; yakin: boolean } {
  const kunci = kunciRiwayat(deskripsi);
  const lama = kunci && riwayat.findLast((t) => kunciRiwayat(t.deskripsi) === kunci);
  const dariRiwayat = lama && kategori.find((k) => k.nama === lama.kategori);
  if (dariRiwayat) return { k: dariRiwayat, yakin: true };

  const tipe = tentukanTipe(deskripsi);
  // "pemasukan gaji": kata pertama hanya menyebut tipenya, jadi kategorinya dicari dari kata sesudahnya.
  const inti = deskripsi.replace(/^(?:pemasukan|pengeluaran|uang masuk)\s+(?:(?:dari|buat|untuk)\s+)?/iu, "");
  const cocok = cariKategori(inti, tipe ? kategori.filter((k) => k.tipe === tipe) : kategori);
  if (cocok) return { k: cocok, yakin: true };

  const cadangan = { pengeluaran: "Others", pemasukan: "Other Income", tabungan: "General Savings" }[tipe ?? "pengeluaran"];
  const k = kategori.find((x) => x.nama === cadangan) ?? kategori.find((x) => x.tipe === (tipe ?? "pengeluaran"));
  if (!k) throw new Error(`Tab Kategori tidak punya kategori bertipe ${tipe ?? "pengeluaran"}`);
  return { k, yakin: tipe === "pemasukan" || tipe === "tabungan" };
}

/** Membaca pesan dengan aturan dan kata kunci. Gratis dan tidak mengirim isi chat ke layanan AI. */
export class AturanExtractor implements TransactionExtractor {
  async ekstrak(teksAsli: string, { hariIni, kategori, rekening = [], riwayat }: KonteksEkstraksi): Promise<HasilEkstraksi> {
    const dipaksa = /^\s*catat\b[\s:]*/iu;
    const { teks, sebutan } = tandaiRekening(teksAsli.replace(dipaksa, ""), rekening);
    const waktu = ambilTanggal(teks, hariIni);
    const bagian = pecah(waktu.sisa);

    if (bagian.length === 0) {
      // Tanpa nominal, hanya pesan pendek yang jelas berupa pembelian yang ditanyakan.
      const isi = rapikan(waktu.sisa);
      const pembelian = /^(?:beli|bayar)\s/iu.test(isi) || (KELUAR.test(isi) && /\s\d{1,3}$/u.test(isi));
      const mungkin = pembelian && isi.split(" ").length <= 6 && !RAGU.test(isi);
      if (!mungkin && !dipaksa.test(teksAsli)) return { temuan: [] };
      if (!isi) return { temuan: [] };
      if (!dipaksa.test(teksAsli) && pindahUang(isi, sebutan.length > 0)) return { temuan: [] };
      return { temuan: [this.#temuan(isi, sebutan, null, waktu.tanggal ?? hariIni, hariIni, kategori, await riwayat())] };
    }
    if (!dipaksa.test(teksAsli) && RAGU.test(waktu.sisa)) return { temuan: [], ragu: true };

    // "batagor 10rb, parkir 2rb pakai gopay": satu sebutan di ujung berlaku untuk semuanya.
    if (sebutan.length === 1 && nomorPenanda(waktu.sisa).length === 1) {
      const penanda = String.fromCharCode(0xe100);
      const nominalAkhir = temukanNominal(waktu.sisa).findLast((n) => n.jelas)!;
      if (waktu.sisa.indexOf(penanda) >= nominalAkhir.akhir) {
        for (const b of bagian) if (!b.deskripsi.includes(penanda)) b.deskripsi += ` ${penanda}`;
      }
    }

    const dicatat = dipaksa.test(teksAsli) ? bagian : bagian.filter((b) => !pindahUang(b.deskripsi, nomorPenanda(b.deskripsi).length > 0));
    const pindah = dicatat.length < bagian.length;
    if (dicatat.length === 0) return { temuan: [], pindah };

    const lama = await riwayat();
    const temuan = dicatat.map((b) => {
      const sendiri = ambilTanggal(b.deskripsi, hariIni);
      return this.#temuan(rapikan(sendiri.sisa), sebutan, b.nominal.nilai, sendiri.tanggal ?? waktu.tanggal ?? hariIni, hariIni, kategori, lama);
    });
    return pindah ? { temuan, pindah } : { temuan };
  }

  #temuan(tertanda: string, sebutan: Sebutan[], jumlah: number | null, tanggal: string, hariIni: string, kategori: Kategori[], riwayat: Transaksi[]): Temuan {
    const disebut = nomorPenanda(tertanda).map((n) => sebutan[n]!);
    const tanpaRekening = (buang: (s: Sebutan) => boolean) =>
      rapikan(tertanda.replace(POLA_PENANDA, (p) => {
        const s = sebutan[nomorPenanda(p)[0]!]!;
        return buang(s) ? " " : ` ${s.asli} `;
      }));
    const isi = tanpaRekening(() => true);
    const dariTabungan = DANA_TABUNGAN.test(isi);
    const { pilihan, sisa } = ambilPilihan(rapikan(isi.replace(DANA_TABUNGAN, " ")), kategori);
    const deskripsi = rapikan(sisa);
    const { k, yakin } = pilihan ? { k: pilihan, yakin: true } : pilihKategori(deskripsi, kategori, riwayat);
    // "transfer ibu 1jt ke BNI": BNI milik penerima, bukan sumber dana, jadi tetap di deskripsi.
    const keluar = k.tipe === "pengeluaran";
    const utama = keluar ? disebut.findLast((s) => s.arah === "dari") : (disebut.findLast((s) => s.arah === "ke") ?? disebut.at(-1));
    const rekening = utama?.nama ?? k.rekening;
    const tampil = keluar && disebut.some((s) => s.arah === "ke")
      ? ambilPilihan(rapikan(tanpaRekening((s) => s.arah === "dari").replace(DANA_TABUNGAN, " ")), kategori).sisa
      : deskripsi;
    const sumberDana: SumberDana = dariTabungan && k.tipe === "pengeluaran" ? "tabungan" : "bulanan";
    return {
      deskripsi: rapikan(tampil).slice(0, 200) || k.nama,
      jumlah,
      kategori: k,
      tanggal,
      sumberDana,
      rekening,
      peringatan: tanggal > hariIni ? ["cek tanggalnya, karena belum lewat"] : [],
      kategoriBelumPasti: !yakin,
    };
  }
}
