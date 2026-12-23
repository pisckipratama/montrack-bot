import { Bot, GrammyError, InlineKeyboard, type BotConfig, type Context } from "grammy";
import { barisSisa, buatDaftarAlokasi, buatDaftarAnggaran, kategoriDariNama, kunciPos, posBerlaku, sudahTransfer, statusAnggaran, type StatusAnggaran } from "./anggaran.ts";
import { bacaAset, buatDaftarAset, kartuAset } from "./aset.ts";
import type { TransactionExtractor } from "./ekstraktor.ts";
import type { Aset, Kategori, Penyimpanan, Perubahan, Rekening, Transaksi } from "./model.ts";
import { bacaNominal, rupiah, temukanNominal } from "./nominal.ts";
import { periodeBerjalan } from "./periode.ts";
import { buatRingkasan } from "./ringkasan.ts";
import { bacaTanggal, tampilTanggal, tanggalWib } from "./tanggal.ts";

export interface Opsi {
  token: string;
  allowedChatId: number | undefined;
  penyimpanan: Penyimpanan;
  ekstraktor: TransactionExtractor;
  botInfo?: BotConfig<Context>["botInfo"];
}

const IKON = { pengeluaran: "🔴", pemasukan: "🟢", tabungan: "🔵" } as const;
const TANYA_NOMINAL = "Berapa nominalnya?";
const POLA_TANYA = /^\P{L}*Berapa nominalnya\?\n(.+) \((\d{4}-\d{2}-\d{2})\)/su;
const POLA_UBAH = /^\P{L}*(Nominal|Tanggal) baru untuk (.+)\nKode: (\S+)/su;
const HILANG = "Transaksi ini sudah tidak ada di sheet.";
const GAGAL = "⚠️ Perintah gagal dijalankan. Coba lagi sebentar lagi.";

const LETAK = { pengeluaran: "Dari", pemasukan: "Masuk ke", tabungan: "Disimpan di" } as const;

const kartu = (t: Transaksi, judul = "Tercatat", peringatan: string[] = [], sisa: string[] = []) =>
  [
    `✅ ${judul}`,
    `${IKON[t.tipe]} ${rupiah(t.jumlah)} · ${t.kategori}`,
    `${t.deskripsi} · ${tampilTanggal(t.tanggal)}`,
    ...(t.sumberDana === "tabungan" ? ["💰 Dibayar dari tabungan"] : []),
    ...(t.rekening ? [`💳 ${LETAK[t.tipe]} ${t.rekening}`] : []),
    ...sisa,
    ...(peringatan.length ? [`⚠️ Tolong ${peringatan.join(" dan ")}`] : []),
  ].join("\n");

const tombol = (id: string) => new InlineKeyboard().text("✏️ Ubah", `ubah:${id}`).text("💳 Sumber", `sumber:${id}`).text("🗑 Hapus", `hapus:${id}`);

function papanKategori(id: string, kategori: Kategori[]): InlineKeyboard {
  const papan = new InlineKeyboard();
  for (const [i, k] of kategori.entries()) {
    papan.text(k.nama, `kat:${id}:${k.nama}`);
    if (i % 2) papan.row();
  }
  return papan.row().text("« Kembali", `kembali:${id}`);
}

function papanRekening(id: string, rekening: Rekening[]): InlineKeyboard {
  const papan = new InlineKeyboard();
  for (const [i, r] of rekening.entries()) {
    papan.text(r.nama, `rek:${id}:${r.nama}`);
    if (i % 3 === 2) papan.row();
  }
  return papan.row().text("« Kembali", `kembali:${id}`);
}

const BANTUAN = `Tulis saja transaksinya, misalnya:
• 10.000 buat beli batagor
• kemarin bensin 50rb, parkir 2rb
• gajian 5jt
• nabung dana darurat 500rb ke BSI
• bensin 50rb pakai BNI

Catat aset (nilai saat ini):
• tabungan cash 3jt
• tabungan dana ketenangan 5jt di BSI

/ringkasan – total sejak gajian terakhir
/anggaran – sisa anggaran; ubah dengan /anggaran food 1,5jt
/alokasi – pembagian gaji, dan tandai yang sudah ditransfer
/aset – daftar aset per lokasi`;

export function buatBot(o: Opsi): Bot {
  const { penyimpanan, ekstraktor } = o;
  const bot = new Bot(o.token, o.botInfo ? { botInfo: o.botInfo } : {});
  const diproses = new Set<string>();

  bot.command("id", (ctx) => ctx.reply(`ID chat ini: ${ctx.chat.id}`));

  // Semua di bawah ini hanya untuk grup yang terdaftar.
  const grup = bot.filter((ctx) => o.allowedChatId !== undefined && ctx.chat?.id === o.allowedChatId);

  grup.on("message:migrate_to_chat_id", (ctx) => {
    console.warn(`Grup berubah menjadi supergroup. Ganti ALLOWED_CHAT_ID menjadi ${ctx.message.migrate_to_chat_id}`);
  });

  grup.command(["start", "bantuan"], (ctx) => ctx.reply(BANTUAN));

  grup.command("ringkasan", async (ctx) => {
    try {
      const [{ transaksi, barisRusak }, gajian] = await Promise.all([penyimpanan.semua(), penyimpanan.gajian()]);
      const periode = periodeBerjalan(tanggalWib(ctx.msg.date), gajian);
      await ctx.reply(buatRingkasan(transaksi, periode, barisRusak));
    } catch (e) {
      console.error("Ringkasan gagal:", e);
      await ctx.reply(GAGAL);
    }
  });

  grup.command("aset", async (ctx) => {
    try {
      await ctx.reply(buatDaftarAset(await penyimpanan.aset(), tanggalWib(ctx.msg.date)));
    } catch (e) {
      console.error("Daftar aset gagal:", e);
      await ctx.reply(GAGAL);
    }
  });

  async function tampilanAlokasi(hariIni: string) {
    const [pos, gajian] = await Promise.all([penyimpanan.anggaran(), penyimpanan.gajian()]);
    const periode = periodeBerjalan(hariIni, gajian);
    const papan = new InlineKeyboard();
    for (const [i, p] of posBerlaku(pos, periode).filter((x) => x.jumlah > 0).entries()) {
      papan.text(`${sudahTransfer(p, periode) ? "✅" : "⬜"} ${p.pos || p.kategori}`, `tf:${p.nomor}:${kunciPos(p)}`);
      if (i % 2) papan.row();
    }
    return { teks: buatDaftarAlokasi(pos, periode), papan, pos, periode };
  }

  grup.command("alokasi", async (ctx) => {
    try {
      const { teks, papan } = await tampilanAlokasi(tanggalWib(ctx.msg.date));
      await ctx.reply(teks, { reply_markup: papan });
    } catch (e) {
      console.error("Alokasi gagal:", e);
      await ctx.reply(GAGAL);
    }
  });

  grup.command("anggaran", async (ctx) => {
    try {
      const [kategori, gajian] = await Promise.all([penyimpanan.kategori(), penyimpanan.gajian()]);
      const periode = periodeBerjalan(tanggalWib(ctx.msg.date), gajian);
      const isi = ctx.match.trim();
      if (isi) {
        const nominal = temukanNominal(isi).filter((n) => n.jelas);
        const n = nominal[0];
        const k = n && kategoriDariNama(isi.slice(0, n.mulai), kategori.filter((x) => x.tipe !== "pemasukan"));
        if (!n || nominal.length > 1 || !k) {
          await ctx.reply("Kategori atau nominalnya tidak terbaca. Contoh: /anggaran food 1,5jt");
          return;
        }
        if (!(await penyimpanan.aturAnggaran(k.nama, n.nilai, periode))) {
          await ctx.reply(`${k.nama} punya beberapa pos anggaran. Ubah langsung di tab Anggaran.`);
          return;
        }
        await ctx.reply(`✅ Anggaran ${k.nama}: ${rupiah(n.nilai)} mulai ${tampilTanggal(periode.mulai)}`);
        return;
      }
      const [{ transaksi }, pos] = await Promise.all([penyimpanan.semua(), penyimpanan.anggaran()]);
      await ctx.reply(buatDaftarAnggaran(transaksi, pos, kategori, periode));
    } catch (e) {
      console.error("Anggaran gagal:", e);
      await ctx.reply(GAGAL);
    }
  });

  /** Sisa anggaran hanya pelengkap: kegagalan di sini tidak boleh membuat transaksi terlihat gagal dicatat. */
  async function hitungSisa(daftar: Transaksi[]): Promise<(StatusAnggaran | undefined)[]> {
    try {
      const pos = await penyimpanan.anggaran();
      if (!pos.length) return [];
      const [{ transaksi }, gajian] = await Promise.all([penyimpanan.semua(), penyimpanan.gajian()]);
      return daftar.map((t, i) => {
        // Transaksi sesudahnya dari pesan yang sama belum dihitung, supaya peringatan muncul tepat satu kali.
        const berikutnya = new Set(daftar.slice(i + 1).map((x) => x.id));
        const status = statusAnggaran(transaksi.filter((x) => !berikutnya.has(x.id)), pos, periodeBerjalan(t.tanggal, gajian));
        return status.find((s) => s.kategori === t.kategori);
      });
    } catch (e) {
      console.error("Sisa anggaran tidak terhitung:", e);
      return [];
    }
  }

  const kartuDiubah = async (t: Transaksi) => kartu(t, "Diubah", [], barisSisa(t, (await hitungSisa([t]))[0], false));

  async function catatAset(ctx: Context, teks: string, awalan: string, balas: object): Promise<boolean> {
    if (!/\b(?:aset|asset|tabungan)\b/iu.test(teks)) return false;
    const pesan = ctx.message!;
    const [rekening, lama] = await Promise.all([penyimpanan.rekening(), penyimpanan.aset()]);
    const hasil = bacaAset(teks, { hariIni: tanggalWib(pesan.date), rekening, lama });
    if (!hasil) return false;
    const aset: Aset[] = hasil.aset.map((a, i) => ({ ...a, id: `${awalan}${i + 1}`, dicatatOleh: ctx.from?.first_name ?? "", dibuatPada: pesan.date }));
    if (aset.length && !(await penyimpanan.tambahAset(aset))) return true;
    for (const a of aset) {
      await ctx.reply(kartuAset(a, lama), { ...balas, reply_markup: new InlineKeyboard().text("🗑 Hapus", `asethapus:${a.id}`) });
    }
    if (hasil.kurang.length) {
      await ctx.reply(`Aset ini belum dicatat:\n${hasil.kurang.map((x) => `• ${x}`).join("\n")}\n\nContoh: tabungan dana ketenangan 5jt di BSI`, balas);
    }
    return true;
  }

  async function catat(ctx: Context, teks: string) {
    const pesan = ctx.message!;
    const balas = { reply_parameters: { message_id: pesan.message_id, allow_sending_without_reply: true } };
    // Tanggal ikut dalam id karena nomor pesan dimulai ulang saat grup menjadi supergroup.
    const awalan = `${pesan.date}-${pesan.message_id}-`;
    if (diproses.has(awalan)) return;
    diproses.add(awalan);
    try {
      const hariIni = tanggalWib(pesan.date);
      if (await catatAset(ctx, teks, awalan, balas)) return;
      const [kategori, rekening] = await Promise.all([penyimpanan.kategori(), penyimpanan.rekening()]);
      const { temuan, ragu, pindah } = await ekstraktor.ekstrak(teks, {
        hariIni,
        kategori,
        rekening,
        riwayat: async () => (await penyimpanan.semua()).transaksi,
      });
      if (ragu) {
        await ctx.reply("Belum dicatat, karena terbaca seperti rencana atau obrolan. Awali dengan “catat” jika ini transaksi.", balas);
        return;
      }
      const kabarPindah = () => ctx.reply("Pindah uang antar rekening tidak dicatat, karena belum menjadi pengeluaran. Awali dengan “catat” jika ini memang pengeluaran.", balas);
      if (temuan.length === 0) {
        if (pindah) await kabarPindah();
        return;
      }
      // Telegram mengirim ulang pesan jika jawaban sebelumnya gagal sampai.
      if (await penyimpanan.sudahAda(awalan)) return;

      const lengkap = temuan.flatMap((t, i) =>
        t.jumlah === null
          ? []
          : [{
              peringatan: t.peringatan,
              belumPasti: t.kategoriBelumPasti ?? false,
              transaksi: {
                id: `${awalan}${i + 1}`,
                tanggal: t.tanggal,
                tipe: t.kategori.tipe,
                jumlah: t.jumlah,
                kategori: t.kategori.nama,
                deskripsi: t.deskripsi,
                sumberDana: t.sumberDana,
                rekening: t.rekening ?? "",
                dicatatOleh: ctx.from?.first_name ?? "",
                sumber: "teks",
                dibuatPada: pesan.date,
              } satisfies Transaksi,
            }],
      );
      if (lengkap.length) await penyimpanan.tambah(lengkap.map((x) => x.transaksi));
      const sisa = await hitungSisa(lengkap.map((x) => x.transaksi));
      for (const [i, { transaksi, peringatan, belumPasti }] of lengkap.entries()) {
        const isi = kartu(transaksi, "Tercatat", peringatan, belumPasti ? [] : barisSisa(transaksi, sisa[i], true)) + (belumPasti ? "\n🏷 Kategorinya apa? Pilihan ini akan diingat." : "");
        await ctx.reply(isi, { ...balas, reply_markup: belumPasti ? papanKategori(transaksi.id, kategori) : tombol(transaksi.id) });
      }
      for (const t of temuan.filter((x) => x.jumlah === null)) {
        const dana = t.sumberDana === "tabungan" ? " pakai tabungan" : "";
        const lewat = t.rekening ? ` ${t.kategori.tipe === "pengeluaran" ? "pakai" : "ke"} rekening ${t.rekening}` : "";
        await ctx.reply(`❓ ${TANYA_NOMINAL}\n${t.deskripsi}${dana}${lewat} (${t.tanggal})\nBalas pesan ini, misalnya: 25rb`, {
          ...balas,
          reply_markup: { force_reply: true, selective: true },
        });
      }
      if (pindah) await kabarPindah();
    } catch (e) {
      console.error("Gagal mencatat:", e);
      const tersimpan = await Promise.all([penyimpanan.sudahAda(awalan), penyimpanan.aset()])
        .then(([ada, aset]) => ada || aset.some((a) => a.id.startsWith(awalan)), () => null);
      const status =
        tersimpan === null ? "Status pencatatan belum bisa dipastikan. Cek sheet sebelum mengirim ulang."
        : tersimpan ? "Transaksi sudah tercatat, tetapi balasannya gagal ditampilkan lengkap."
        : "Transaksi belum tercatat. Coba kirim ulang sebentar lagi.";
      await ctx.reply(`⚠️ ${status}`, balas);
    } finally {
      diproses.delete(awalan);
    }
  }

  async function terapkanUbahan(ctx: Context, jenis: string, id: string, jawaban: string) {
    const perubahan: Perubahan = {};
    if (jenis === "Nominal") {
      const n = bacaNominal(jawaban);
      if (n === null) return ctx.reply("Nominal tidak terbaca. Balas lagi pertanyaan tadi, misalnya: 25rb");
      perubahan.jumlah = n;
    } else {
      const t = bacaTanggal(jawaban, tanggalWib(ctx.message!.date));
      if (t === null) return ctx.reply("Tanggal tidak terbaca. Balas lagi pertanyaan tadi, misalnya: kemarin atau 25/12");
      perubahan.tanggal = t;
    }
    const hasil = await penyimpanan.ubah(id, perubahan);
    return hasil ? ctx.reply(await kartuDiubah(hasil), { reply_markup: tombol(id) }) : ctx.reply(HILANG);
  }

  grup.on("message:text", async (ctx) => {
    const teks = ctx.message.text;
    if (teks.startsWith("/")) return;

    const asal = ctx.message.reply_to_message;
    if (asal?.from?.id === ctx.me.id && asal.text) {
      const ubah = POLA_UBAH.exec(asal.text);
      if (ubah) {
        try {
          await terapkanUbahan(ctx, ubah[1]!, ubah[3]!, teks);
        } catch (e) {
          console.error("Gagal mengubah:", e);
          await ctx.reply(GAGAL);
        }
        return;
      }
      const tanya = POLA_TANYA.exec(asal.text);
      if (tanya) {
        const nominal = bacaNominal(teks);
        if (nominal === null) {
          await ctx.reply("Nominal tidak terbaca. Balas lagi pertanyaan tadi, misalnya: 25rb");
          return;
        }
        return catat(ctx, `catat ${tanya[1]} Rp${nominal} tanggal ${tanya[2]}`);
      }
    }
    return catat(ctx, teks);
  });

  grup.on("callback_query:data", async (ctx) => {
    const [, aksi = "", id = "", nilai] = /^([^:]+):([^:]+)(?::(.+))?$/s.exec(ctx.callbackQuery.data) ?? [];
    try {
      if (aksi === "hapusya") {
        const ada = await penyimpanan.hapus(id);
        await ctx.editMessageText(ada ? "🗑 Transaksi dihapus." : HILANG);
        return await ctx.answerCallbackQuery();
      }
      if (aksi === "tf") {
        const hariIni = tanggalWib(Math.floor(Date.now() / 1000));
        const { pos, periode } = await tampilanAlokasi(hariIni);
        const p = pos.find((x) => x.nomor === Number(id) && kunciPos(x) === nilai);
        if (!p || !(await penyimpanan.tandaiTransfer(p, sudahTransfer(p, periode) ? null : hariIni))) {
          return await ctx.answerCallbackQuery({ text: "Tab Anggaran sudah berubah. Kirim /alokasi lagi.", show_alert: true });
        }
        const baru = await tampilanAlokasi(hariIni);
        await ctx.editMessageText(baru.teks, { reply_markup: baru.papan });
        return await ctx.answerCallbackQuery();
      }
      if (aksi === "asethapus" || aksi === "asetbatal") {
        const papan = aksi === "asethapus"
          ? new InlineKeyboard().text("Ya, hapus", `asethapusya:${id}`).text("Batal", `asetbatal:${id}`)
          : new InlineKeyboard().text("🗑 Hapus", `asethapus:${id}`);
        await ctx.editMessageReplyMarkup({ reply_markup: papan });
        return await ctx.answerCallbackQuery();
      }
      if (aksi === "asethapusya") {
        await ctx.editMessageText((await penyimpanan.hapusAset(id)) ? "🗑 Catatan aset dihapus." : "Catatan aset ini sudah tidak ada di sheet.");
        return await ctx.answerCallbackQuery();
      }
      const t = await penyimpanan.cari(id);
      if (!t) return await ctx.answerCallbackQuery({ text: HILANG, show_alert: true });

      if (aksi === "ubah") {
        await ctx.editMessageReplyMarkup({
          reply_markup: new InlineKeyboard()
            .text("Nominal", `nominal:${id}`).text("Kategori", `pilih:${id}`).text("Tanggal", `tanggal:${id}`)
            .row().text("« Kembali", `kembali:${id}`),
        });
      } else if (aksi === "hapus") {
        await ctx.editMessageReplyMarkup({
          reply_markup: new InlineKeyboard().text("Ya, hapus", `hapusya:${id}`).text("Batal", `kembali:${id}`),
        });
      } else if (aksi === "kembali") {
        await ctx.editMessageReplyMarkup({ reply_markup: tombol(id) });
      } else if (aksi === "pilih") {
        await ctx.editMessageReplyMarkup({ reply_markup: papanKategori(id, await penyimpanan.kategori()) });
      } else if (aksi === "kat") {
        const kategori = (await penyimpanan.kategori()).find((k) => k.nama === nilai);
        const hasil = kategori && (await penyimpanan.ubah(id, { kategori }));
        if (!hasil) return await ctx.answerCallbackQuery({ text: "Kategori atau transaksi sudah tidak ada.", show_alert: true });
        await ctx.editMessageText(await kartuDiubah(hasil), { reply_markup: tombol(id) });
      } else if (aksi === "sumber") {
        await ctx.editMessageReplyMarkup({ reply_markup: papanRekening(id, await penyimpanan.rekening()) });
      } else if (aksi === "rek") {
        const hasil = await penyimpanan.ubah(id, { rekening: nilai ?? "" });
        if (!hasil) return await ctx.answerCallbackQuery({ text: HILANG, show_alert: true });
        await ctx.editMessageText(await kartuDiubah(hasil), { reply_markup: tombol(id) });
      } else if (aksi === "nominal" || aksi === "tanggal") {
        const jenis = aksi === "nominal" ? "Nominal" : "Tanggal";
        const contoh = aksi === "nominal" ? "25rb" : "kemarin atau 25/12";
        const isi = `✏️ ${jenis} baru untuk ${t.deskripsi}\nKode: ${id}\nBalas pesan ini, misalnya: ${contoh}\n`;
        // Menyebut nama penekan tombol supaya kotak balasan tidak muncul di HP anggota lain.
        await ctx.reply(isi + ctx.from.first_name, {
          entities: [{ type: "text_mention", offset: isi.length, length: ctx.from.first_name.length, user: ctx.from }],
          reply_markup: { force_reply: true, selective: true },
        });
        await ctx.editMessageReplyMarkup({ reply_markup: tombol(id) });
      }
      await ctx.answerCallbackQuery();
    } catch (e) {
      // Memilih nilai yang sama tidak mengubah isi pesan; itu bukan kegagalan.
      if (e instanceof GrammyError && e.description.includes("message is not modified")) {
        return await ctx.answerCallbackQuery();
      }
      console.error("Tombol gagal:", e);
      await ctx.answerCallbackQuery({ text: GAGAL, show_alert: true });
    }
  });

  bot.catch((e) => console.error("Kesalahan bot:", e.error));
  return bot;
}
