# Kebutuhan Teknis: Bot Telegram Pencatat Cashflow

Status: asumsi awal dan urutan fase disetujui product owner; Fase 1 dan Fase 2 sudah dibangun. Aplikasi harus siap dipakai sebelum 1 Januari 2027. Diperbarui: 23 Desember 2026.

## 1. Tujuan

Mencatat pemasukan dan pengeluaran langsung dari grup Telegram, lewat teks atau foto struk. Bot mengklasifikasikan transaksi dan menyimpannya ke Google Sheets. Hasilnya menggantikan dua file Excel yang dipakai sekarang: alokasi, anggaran, spending tracker, aset, dan summary keseluruhan.

**Di luar cakupan:** koneksi ke rekening bank, pembayaran, dan saran investasi.

## 2. Alur utama

```
Grup Telegram (teks / foto struk)
        │
        ▼
Bot (Node.js): cek izin grup, cek duplikat
        │
        ▼
Pembaca pesan: jumlah, tipe, kategori, tanggal
        │
        ▼
Kode: validasi
        │
        ▼
Google Sheets ──► grafik dan ringkasan
        │
        ▼
Bot membalas: "Tercatat: Rp10.000, Food [Ubah] [Hapus]"
```

Pembaca pesan memakai aturan dan kata kunci. Jika AI dipakai nanti, AI hanya membaca dan mengklasifikasikan; semua penjumlahan tetap dikerjakan oleh kode.

## 3. Pelajaran dari Excel yang sudah dipakai

Sumber: `Piscki Home Sweet Home 2026.xlsx` dan `Allocation Piscki & Aulia.xlsx`. Nominal gaji dan aset sengaja tidak ditulis di sini, karena dokumen ini bisa ikut masuk ke repository.

| Temuan | Dampak ke kebutuhan |
|---|---|
| 1.815 transaksi dalam 10 bulan, sekitar 6 per hari, semuanya diketik manual dengan tanggal dan kategori | Pencatatan harian cukup lewat chat; kategori dan tanggal diisi bot |
| Alokasi ada di dua file dengan pengelompokan berbeda (life/fun/improving/gift/saving dan Needs/Wants/Savings). Anggaran grocery Oktober pun berbeda di kedua file | Satu tab `Anggaran` sebagai satu-satunya sumber |
| Kategori Shopping tidak ada di `Snapshot` dan `Summary`, sehingga total di `Report` dan `Assets` berbeda | Semua ringkasan dihitung dari satu tab `Transaksi`, dan kategori baru otomatis ikut |
| Grafik pai di `Report` tidak mencakup Vehicle Service, Shopping, Admin Fee, Wedding, dan Others | Grafik mengambil semua kategori |
| 12 transaksi tidak terhitung: 11 tanpa nominal, 1 nominal berupa teks | Bot tidak menyimpan transaksi tanpa nominal; bot menanyakannya |
| Biaya pernikahan dari tabungan membuat alokasi beberapa bulan jauh di atas 100% | Transaksi bisa ditandai "dari tabungan" dan tidak memotong anggaran bulanan |
| Di file Allocation, travel berlabel fun tetapi dijumlahkan ke life, dan persentase dibagi gaji bulan lain | Persentase dihitung dari label kategori dan pemasukan periode yang sama |
| Aset terakhir diperbarui Februari dan diketik ulang di tempat yang sama | Aset disimpan sebagai riwayat per tanggal |

**Prinsip utama:** pemakaian harian tidak memerlukan Google Sheets sama sekali. Sheet hanya dibuka untuk melihat dashboard atau mengubah anggaran.

## 4. Kebutuhan fungsional

### Fase 1: pencatatan teks

| ID | Kebutuhan | Kriteria diterima |
|---|---|---|
| F1 | Catat transaksi dari teks bebas | "10.000 buat beli batagor" menjadi pengeluaran, Rp10.000, Food |
| F2 | Pahami format angka Indonesia | `10.000`, `10rb`, `10k`, `1,5jt` terbaca benar |
| F3 | Bedakan pemasukan dan pengeluaran | "gajian 5jt" menjadi pemasukan |
| F4 | Beberapa transaksi dalam satu pesan | "batagor 10rb, parkir 2rb" menjadi 2 baris |
| F5 | Pahami tanggal | "kemarin bensin 50rb" memakai tanggal kemarin; tanpa keterangan memakai tanggal pesan (WIB) |
| F6 | Tanyakan nominal yang kosong | "beli buah" dibalas "Berapa nominalnya?" dan belum disimpan |
| F7 | Abaikan obrolan biasa | "nanti makan di mana?" tidak dicatat dan tidak dibalas |
| F8 | Ubah dan hapus transaksi | Tombol Ubah dan Hapus di balasan; nominal, kategori, dan tanggal bisa diubah |
| F9 | `/ringkasan` | Total masuk, keluar, ditabung, selisih, dan per kategori untuk periode berjalan, dalam satu pesan |

### Fase 2: anggaran, aset, dan dashboard

| ID | Kebutuhan | Pengganti sheet lama | Kriteria diterima |
|---|---|---|---|
| F10 | Anggaran per periode | `Budgeting`, `Rumus Dasar` | Anggaran terbawa ke periode berikutnya; pengguna hanya mengubah yang berbeda |
| F11 | Alokasi gaji | `2026` | Setiap pos punya penerima, rekening, kantong, dan status transfer (`/alokasi`); terlihat total per penerima dan sisa yang belum dialokasikan |
| F12 | Summary per alokasi | `Summary` | Nominal dan persentase per kelompok, per Needs/Wants/Charity/Savings, dan per rekening |
| F13 | Spending tracker | `Spending` | Terisi otomatis dari chat, bisa disaring per bulan, kategori, dan pencatat |
| F14 | Anggaran vs realisasi | `Report` | Anggaran, realisasi, sisa, dan persentase tiap kategori |
| F15 | Sisa anggaran di balasan bot | baru | "Tercatat Rp10.000, Food. Sisa Food: Rp…" |
| F16 | Peringatan anggaran | baru | Satu pesan saat kategori mencapai 80% dan satu saat 100%, tidak berulang |
| F17 | Pencatatan aset | `Assets` | "tabungan cash 3jt" dan "aset emas 6 gram harga 2.693.000" menambah catatan baru dengan kategori dan lokasi; terlihat total per kategori dan per lokasi |
| F18 | Progres target aset | `Assets` | Total aset, persentase target, dan perubahan sejak catatan sebelumnya |
| F19 | Dashboard keseluruhan | `Report`, `Assets` | Satu halaman: pemasukan, pengeluaran, tabungan, anggaran vs realisasi, tren bulanan, dan aset |
| F20 | Pengeluaran dari tabungan | baru | Terlihat di laporan, tetapi tidak memotong anggaran bulanan |
| F28 | Sumber dana transaksi | baru | "bensin 50rb pakai BNI" mencatat BNI; bisa dipilih lewat tombol |
| F29 | Pengeluaran per sumber dana | baru | Terlihat di `/ringkasan` dan tab `Ringkasan` |
| F30 | Jumlah dan rata-rata transaksi per rentang waktu | baru | `/transaksi` untuk hari ini, `/transaksi 7 hari` untuk rentang lain, dan `/transaksi 28` atau `/transaksi 10-12` untuk tanggal tertentu, sampai 3 bulan ke belakang; rentang juga bisa dipilih lewat tombol |
| F31 | Transaksi per anggaran | baru | `/transaksi coffee & hangout 25 desember` menampilkan jumlah, total, dan rincian satu kategori; pilihan waktunya sama dengan F30, dan tanpa waktu berarti hari ini. Alias: `jajan` (Coffee & Hangout), `makan` (Food), `belanja` (Groceries), `pegangan piscki` (Others) |
| F32 | Anggaran di `/transaksi` | baru | Balasan memuat anggaran yang diset, terpakai, dan sisanya untuk satu periode gajian penuh; angkanya sama dengan `/anggaran` |
| F33 | Transaksi per sumber dana | baru | `/transaksi cash 28 desember` menampilkan jumlah, total, dan rincian satu rekening dari tab `Rekening`; tanpa info anggaran, karena anggaran diset per kategori |

### Fase 3: struk dan rekomendasi AI

| ID | Kebutuhan | Kriteria diterima |
|---|---|---|
| F22 | Baca foto struk | Nama toko, tanggal, total, dan daftar barang terbaca |
| F23 | Konfirmasi sebelum disimpan | Hasil ditampilkan dengan tombol Simpan / Batal |
| F24 | Cek kewajaran | Jika barang, diskon, dan pajak tidak cocok dengan total, bot memberi peringatan |
| F25 | Foto buram atau bukan struk | Bot meminta foto ulang dan tidak menebak angka |
| F26 | Rekomendasi bulanan | Berdasarkan angka hasil hitungan kode, menyebut kategori dan nominalnya |
| F27 | Tanya jawab, misalnya "bulan ini jajan berapa?" | Angka jawaban sama dengan angka di sheet |

**Belum termasuk:** daftar wishlist tempat makan/jalan-jalan di file Allocation.

## 5. Teknologi

| Bagian | Pilihan | Alasan |
|---|---|---|
| Bahasa | TypeScript di Node.js 24 LTS | Tipe data membantu mencegah salah hitung; LTS lebih aman untuk server daripada versi 25 |
| Library Telegram | grammY | Dukungan TypeScript baik, bisa polling dan webhook |
| Pembaca pesan | Aturan dan kata kunci, tanpa AI | Gratis, dan isi chat tidak dikirim ke layanan AI |
| AI (Fase 3) | Claude Haiku 5.5 (`claude-haiku-5-5`), mati secara bawaan | Untuk struk dan rekomendasi bila anggaran sudah ada |
| Validasi | Zod | Memastikan format keluaran AI sebelum disimpan |
| Penyimpanan | Google Sheets API dengan service account | Data mudah dilihat dan diedit langsung |
| Dashboard | Grafik Google Sheets, lalu Looker Studio bila perlu | Tidak perlu membuat web sendiri |
| Hosting | Laptop saat pengembangan, lalu Google Cloud Run | Bot tetap aktif saat laptop mati |
| Tes | Vitest dan contoh kalimat buatan sendiri (`npm run sample-check`) | Akurasi bisa diukur, bukan dikira-kira |

Kode AI dibungkus satu antarmuka (`TransactionExtractor`) supaya penyedia AI bisa diganti tanpa mengubah bagian lain.

## 6. Struktur Google Sheets

| Tab | Isi | Fase | Diisi oleh |
|---|---|---|---|
| `Transaksi` | Semua pemasukan dan pengeluaran | 1 | Bot |
| `Kategori` | Kategori, kelompok, jenis, rekening, kata kunci | 1 | Pengguna |
| `Ringkasan` | Dashboard: total, anggaran, sumber dana, tabungan, aset, alokasi, dan tren per periode gajian | 1–2 | Rumus otomatis |
| `Rekening` | Bank, e-wallet, dan tunai | 2 | Pengguna |
| `Anggaran` | Anggaran dan alokasi, berlaku mulai tanggal tertentu | 2 | Pengguna atau bot (`/anggaran`) |
| `Aset` | Riwayat nilai aset per tanggal | 2 | Bot |
| `Gajian` | Tanggal gajian per bulan, sebagai awal periode | 1 | Terisi sampai Desember 2027, pengguna mengubah bila perlu |
| `ItemStruk` | Rincian barang per struk | 3 | Bot |

**Kolom `Transaksi`:** `id`, `tanggal`, `tipe`, `jumlah`, `kategori`, `deskripsi`, `sumber_dana` (bulanan/tabungan), `dicatat_oleh`, `sumber` (teks/struk), `telegram_file_id`, `dibuat_pada`, `rekening`.

`tipe` berisi pemasukan, pengeluaran, atau tabungan. Menabung dipisahkan supaya tidak terhitung sebagai pengeluaran.

**Kolom `Anggaran`:** `kategori`, `pos`, `jumlah`, `rekening`, `penerima`, `berlaku_mulai`, `kantong`, `transfer_terakhir`.

**Kolom `Aset`:** `id`, `tanggal`, `kategori`, `nama`, `lokasi`, `nilai`, `keterangan`, `dicatat_oleh`, `dibuat_pada`.

### Kategori awal

Nama kategori Excel dipertahankan supaya tetap akrab, tanpa Wedding. Pemetaan ini usulan dan bisa diubah di tab `Kategori`.

| Kelompok | Kategori | Pos di file Allocation |
|---|---|---|
| Life | Food | food & beverage |
| Life | Supplies | grocery |
| Life | Home Loan Bill | kontrakan |
| Life | Phone Token, Electricity Token | kuota, listrik |
| Life | Transportation | transport / bensin |
| Life | Admin Fee | subscribe email |
| Life | Laundry, Internet bill, Vehicle Service, Others | – |
| Fun | Coffee & Hangout | makan enak / jajan |
| Fun | Entertainment | Vidio, Netflix |
| Fun | Travel, Shopping | travel |
| Improving | Course | buku / course |
| Gift | Family | keluarga kedua pihak |
| Gift | Charity | sedekah |
| Gift | Gifts | – |
| Saving | General Savings, Emergency Funds | dana darurat |

- "Pegangan pribadi" dianggarkan di kategori Others. Pengeluarannya tetap dicatat ke kategori sebenarnya.
- Aturan Food dan Coffee & Hangout mengikuti kebiasaan lama: jajanan seperti batagor masuk Food, sedangkan kafe masuk Coffee & Hangout.
- Kategori pemasukan: Monthly Salary, Freelance, Dividen, Other Income.
- Kategori tabungan awal: General Savings dan Emergency Funds.

## 7. Kebutuhan non-fungsional

- **Akses:** hanya grup yang ID-nya terdaftar yang dilayani. Webhook diverifikasi dengan `secret_token`.
- **Rahasia:** token dan kunci API disimpan di `.env` atau Secret Manager dan tidak masuk Git.
- **Tanpa duplikat:** Telegram dapat mengirim ulang pesan jika webhook gagal, jadi `id` dicek sebelum baris ditulis.
- **Penulisan aman:** data ditulis dengan mode `RAW` agar teks pengguna tidak dijalankan sebagai rumus. Tanggal ditulis sebagai nilai tanggal, bukan teks.
- **Kegagalan terlihat:** jika AI atau Sheets gagal setelah dicoba ulang, bot memberi tahu bahwa transaksi belum tercatat.
- **Kecepatan (target):** teks di bawah 5 detik, struk di bawah 15 detik.
- **Akurasi (target):** jumlah benar minimal 98% dan kategori minimal 90% setelah kata kunci disesuaikan. Tanpa AI, hasil awal sekitar 70% pada catatan Juli–Oktober 2026.
- **Privasi:** tanpa AI, isi pesan hanya melewati Telegram dan Google Sheets. Jika AI dinyalakan, pesan dan foto struk dikirim ke penyedia AI, dan anggota grup perlu tahu.

## 8. Batasan yang perlu diketahui

- Privacy mode bot aktif secara default, sehingga bot tidak membaca pesan biasa di grup. Solusinya: matikan lewat BotFather lalu masukkan ulang bot, atau jadikan bot admin.
- Bot hanya bisa mengunduh file sampai 20 MB.
- Google Sheets API dibatasi 60 permintaan baca dan 60 tulis per menit per pengguna. Ini cukup untuk keluarga atau grup kecil, tetapi tidak untuk layanan publik.
- Foto struk tidak disimpan ke Google Drive pada tahap awal; hanya `file_id` Telegram yang dicatat. Arsip Drive pribadi memerlukan login OAuth pemilik.

## 9. Perkiraan biaya

Asumsi: 300 pesan teks dan 60 struk per bulan. Struk baru dipakai di Fase 3. Data lama rata-rata 180 transaksi per bulan, jadi asumsi ini masih longgar.

| Komponen | Biaya |
|---|---|
| Telegram Bot API | Gratis |
| Google Sheets API | Gratis dalam batas kuota |
| Cloud Run | Kemungkinan besar masuk jatah gratis; tetap perlu billing account |
| Pembaca pesan tanpa AI | Gratis |
| Claude Haiku 5.5, hanya jika dinyalakan | Kurang dari US$1 per bulan (estimasi) |

Dasar estimasi AI: harga US$0,10 per 1 juta token masuk dan US$0,50 per 1 juta token keluar. Asumsi teks 1.000 masuk / 300 keluar dan struk 3.000 masuk / 1.500 keluar menghasilkan sekitar US$0,14 per bulan. Obrolan grup yang bukan transaksi juga dibaca AI, jadi grup yang ramai akan menambah biaya. Angka ini perlu diukur ulang setelah bot berjalan.

**Alternatif tanpa biaya AI:** free tier Gemini API. Konsekuensinya, data dipakai Google untuk meningkatkan produknya dan jumlah permintaan dibatasi.

## 10. Yang perlu disiapkan product owner

1. Bot dan token dari [@BotFather](https://t.me/BotFather).
2. Grup Telegram berisi bot tersebut.
3. Google Cloud project dengan Sheets API aktif dan service account.
4. Google Sheet yang dibagikan ke email service account sebagai Editor.
5. API key Claude dari Claude Console, hanya jika AI dinyalakan.
6. Billing account Google Cloud, hanya saat akan dipasang ke Cloud Run.

Token dan kunci diisi sendiri ke file `.env`, jangan dikirim lewat chat.

## 11. Keputusan yang sudah disetujui

| Topik | Asumsi |
|---|---|
| Pengguna | Satu grup, satu Google Sheet, data digabung dengan nama pencatat |
| Penyimpanan teks | Langsung disimpan, dapat diubah atau dihapus |
| Penyimpanan struk | Konfirmasi dulu, karena risiko salah baca lebih tinggi |
| Satu struk | Satu baris transaksi, rincian barang di tab `ItemStruk` |
| Mata uang dan zona waktu | Rupiah, WIB |
| AI | Tidak dipakai dulu supaya gratis. Bisa dinyalakan dengan `PAKAI_AI=ya` |
| Awal periode | Gajian ke gajian: tanggal 25, atau hari kerja sebelumnya jika libur, tanggal merah, atau cuti bersama. Tanggalnya bisa diubah di tab `Gajian` |
| Mulai dipakai | 1 Januari 2027 dari nol, tanpa impor data 2026 |

## Sumber

- [Telegram Bot API](https://core.telegram.org/bots/api) dan [Bots FAQ](https://core.telegram.org/bots/faq)
- [Batas Google Sheets API](https://developers.google.com/workspace/sheets/api/limits)
- [Harga Cloud Run](https://cloud.google.com/run/pricing)
- [Harga Gemini API](https://ai.google.dev/gemini-api/docs/pricing)
