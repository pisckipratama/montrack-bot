# Money Tracking BOT (montrack-bot)

Bot Telegram yang mencatat pemasukan, pengeluaran, dan tabungan ke Google Sheets. Rincian kebutuhan ada di [docs/kebutuhan-teknis.md](docs/kebutuhan-teknis.md).

## Menyiapkan (sekali saja)

Perlu Node.js 24 atau lebih baru.

1. **Bot Telegram.** Di [@BotFather](https://t.me/BotFather), jalankan `/newbot` dan simpan tokennya. Lalu `/setprivacy` → pilih bot → **Disable**, supaya bot bisa membaca pesan di grup.
2. **Grup.** Buat grup, lalu masukkan bot. Jika bot sudah masuk sebelum langkah `/setprivacy`, keluarkan dan masukkan lagi.
3. **Google Sheet.** Buat spreadsheet kosong. ID-nya ada di alamat, di antara `/d/` dan `/edit`.
4. **Service account.** Di [Google Cloud Console](https://console.cloud.google.com), buat project, aktifkan **Google Sheets API**, buat service account, lalu unduh kunci JSON ke `secrets/service-account.json`. Bagikan spreadsheet ke email service account sebagai **Editor**.
5. **Isi pengaturan.** Salin `.env.example` menjadi `.env`, lalu isi. `ALLOWED_CHAT_ID` boleh kosong dulu.

```bash
npm install
```

```bash
npm run setup
```

```bash
npm start
```

Kirim `/id` di grup, isi `ALLOWED_CHAT_ID` di `.env`, lalu jalankan ulang `npm start`.

File `.env` dan folder `secrets/` tidak ikut masuk Git. Jangan bagikan isinya.

## Memakai

| Tulis di grup | Hasil |
|---|---|
| `10.000 buat beli batagor` | Pengeluaran, Food |
| `kemarin bensin 50rb, parkir 2rb` | 2 pengeluaran, tanggal kemarin |
| `parkir borma 2rb (masuk food)` | Pengeluaran, kategori dipilih sendiri |
| `catat beli kado buat besok 50rb` | Dicatat walaupun kalimatnya mirip rencana |
| `gajian 5jt` | Pemasukan |
| `nabung dana darurat 500rb` | Tabungan |
| `beli kulkas 3jt pakai tabungan` | Pengeluaran yang tidak mengurangi uang bulanan |
| `bensin 50rb pakai BNI` | Pengeluaran dengan sumber dana BNI |
| `batagor 10rb, parkir 2rb pakai gopay` | Keduanya dari GoPay |
| `gajian 5jt ke BNI` | Pemasukan yang masuk ke BNI |
| `tabungan cash 3jt` | Aset: Dana Tabungan, lokasi Cash |
| `tabungan dana ketenangan 5jt di BSI` | Aset: Dana Ketenangan, lokasi BSI |
| `aset emas 6 gram harga 2.693.000` | Aset: nilainya dihitung bot |
| `/ringkasan` | Total sejak gajian terakhir, per kategori dan per sumber dana |
| `/anggaran` | Sisa anggaran per kategori |
| `/anggaran food 1,5jt` | Mengatur anggaran mulai periode ini |
| `/alokasi` | Pembagian gaji per penerima, dengan tombol untuk menandai yang sudah ditransfer |
| `/aset` | Daftar aset dan total per lokasi |

Kategori bisa ditambah atau diubah di tab `Kategori`. Bot memilih kategori dari kolom `kata_kunci` (dipisah koma), jadi tambahkan kata yang sering Anda pakai di sana. Perubahan berlaku dalam satu menit.

Jika tidak ada kata yang cocok, transaksi masuk `Others` dan bot langsung menampilkan pilihan kategori. Pilihan itu diingat untuk deskripsi yang sama.

### Sumber dana

Daftar bank dan e-wallet ada di tab `Rekening`; tambah barisnya jika perlu. Jika lupa menyebut sumbernya, tekan tombol **💳 Sumber** di balasan bot. Kolom `rekening` di tab `Kategori` bisa diisi sebagai sumber bawaan kategori itu.

Isi saldo, tarik tunai, dan transfer antar rekening sendiri tidak dicatat, supaya tidak terhitung dua kali. Awali dengan `catat` jika memang pengeluaran.

### Anggaran

Isi kolom `jumlah` di tab `Anggaran`, atau pakai `/anggaran`. Angkanya otomatis terbawa ke periode berikutnya sampai ada baris baru dengan `berlaku_mulai` yang lebih baru. Satu kategori boleh punya beberapa pos dengan `berlaku_mulai` yang sama. Kolom `rekening`, `penerima`, dan `kantong` boleh kosong, dan dipakai untuk tabel alokasi.

`/anggaran food 1,5jt` hanya bisa untuk kategori dengan satu pos. Kategori dengan beberapa pos diubah di sheet.

Tombol di `/alokasi` mengisi kolom `transfer_terakhir`. Statusnya kosong lagi dengan sendirinya di periode gajian berikutnya.

Bot menyebut sisa anggaran di setiap balasan, dan memberi peringatan saat terpakai 80% dan 100%. Pengeluaran dari tabungan tidak memotong anggaran.

### Aset

Setiap pesan aset menyimpan **nilai saat itu**, bukan penambahan. Tulis lagi dengan nama dan lokasi yang sama untuk memperbaruinya. Beberapa aset bisa ditulis sekaligus, satu per baris, setelah baris pertama berisi `aset`. Mencatat `nabung …` tidak mengubah nilai aset.

### Tab Ringkasan

Terhitung otomatis. Untuk melihat periode lain, isi sel kuning `B3` dengan tanggal di dalam periode itu. Target aset diisi di sel kuning `I3`. Jangan menaruh catatan sendiri di tab ini.

Jangan mengubah kolom `id` di tab `Transaksi` dan `Aset`.

Periode dihitung dari gajian ke gajian memakai tab `Gajian`, yang sudah terisi sampai Desember 2027. Jika gaji masuk di tanggal lain, ubah tanggalnya di sana. Isi tanggal 2028 setelah daftar cuti bersamanya terbit; bulan yang belum diisi memakai tanggal 25, atau hari Jumat sebelumnya jika jatuh di akhir pekan.

## Memeriksa

```bash
npm test
```

```bash
npm run typecheck
```

`npm run coba` memeriksa 20 contoh kalimat tanpa Telegram dan Google Sheets.

## AI (opsional, berbayar)

Bot tidak memakai AI. Jika nanti ingin memakainya, isi `PAKAI_AI=ya` dan `ANTHROPIC_API_KEY` di `.env`. Isi pesan grup kemudian dikirim ke Claude API.

## Memasang di server

Di laptop, bot berhenti saat laptop mati. Pesan yang masuk disimpan Telegram paling lama 24 jam.

Untuk Cloud Run, pasang dari `Dockerfile` dengan pengaturan berikut:

- Isi variabel yang sama dengan `.env`, ditambah `WEBHOOK_URL` (alamat layanan) dan `WEBHOOK_SECRET` (teks acak minimal 16 karakter). Simpan token dan kunci di Secret Manager.
- `GOOGLE_APPLICATION_CREDENTIALS` tidak perlu diisi. Bagikan spreadsheet ke service account milik layanan Cloud Run.
- Izinkan akses publik, karena Telegram harus bisa menghubungi layanan. Pesan tanpa `WEBHOOK_SECRET` ditolak.
- Batasi maksimum 1 instance, supaya perubahan baris di sheet tetap berurutan.
- Jangan jalankan `npm start` di laptop dengan token yang sama saat webhook aktif.
