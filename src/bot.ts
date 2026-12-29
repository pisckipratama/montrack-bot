import { Bot, GrammyError, InlineKeyboard, type BotConfig, type Context } from "grammy";
import { budgetInfoLines, remainingBudgetLines, formatAllocationList, formatBudgetList, findCategoryByName, budgetItemKey, activeBudgetItems, isTransferred, calculateBudgetStatuses, type BudgetStatus } from "./budget.ts";
import { parseAssets, formatAssetList, formatAssetCard } from "./assets.ts";
import type { TransactionExtractor } from "./extractor.ts";
import type { Asset, Category, Storage, TransactionChanges, Account, Transaction } from "./model.ts";
import { parseAmount, formatRupiah, findAmounts } from "./amount.ts";
import { getCurrentPeriod, type Period } from "./period.ts";
import { formatSummary } from "./summary.ts";
import { formatRecentTransactions, parseDateRange, parseFilterQuery, RANGE_OPTIONS, type TransactionFilter } from "./recentTransactions.ts";
import { parseDate, formatDate, toWibDate } from "./date.ts";

export interface BotOptions {
  token: string;
  allowedChatId: number | undefined;
  storage: Storage;
  extractor: TransactionExtractor;
  botInfo?: BotConfig<Context>["botInfo"];
}

const ICONS = { pengeluaran: "🔴", pemasukan: "🟢", tabungan: "🔵" } as const;
const ASK_AMOUNT = "Berapa nominalnya?";
const ASK_PATTERN = /^\P{L}*Berapa nominalnya\?\n(.+) \((\d{4}-\d{2}-\d{2})\)/su;
const EDIT_PATTERN = /^\P{L}*(Nominal|Tanggal) baru untuk (.+)\nKode: (\S+)/su;
const NOT_FOUND = "Transaksi ini sudah tidak ada di sheet.";
const COMMAND_FAILED = "⚠️ Perintah gagal dijalankan. Coba lagi sebentar lagi.";

const ACCOUNT_LABELS = { pengeluaran: "Dari", pemasukan: "Masuk ke", tabungan: "Disimpan di" } as const;

const formatTransactionCard = (t: Transaction, heading = "Tercatat", warnings: string[] = [], budgetLines: string[] = []) =>
  [
    `✅ ${heading}`,
    `${ICONS[t.type]} ${formatRupiah(t.amount)} · ${t.category}`,
    `${t.description} · ${formatDate(t.date)}`,
    ...(t.fundSource === "tabungan" ? ["💰 Dibayar dari tabungan"] : []),
    ...(t.account ? [`💳 ${ACCOUNT_LABELS[t.type]} ${t.account}`] : []),
    ...budgetLines,
    ...(warnings.length ? [`⚠️ Tolong ${warnings.join(" dan ")}`] : []),
  ].join("\n");

const actionKeyboard = (id: string) => new InlineKeyboard().text("✏️ Ubah", `ubah:${id}`).text("💳 Sumber", `sumber:${id}`).text("🗑 Hapus", `hapus:${id}`);

function categoryKeyboard(id: string, categories: Category[]): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  for (const [i, k] of categories.entries()) {
    keyboard.text(k.name, `kat:${id}:${k.name}`);
    if (i % 2) keyboard.row();
  }
  return keyboard.row().text("« Kembali", `kembali:${id}`);
}

function accountKeyboard(id: string, accounts: Account[]): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  for (const [i, r] of accounts.entries()) {
    keyboard.text(r.name, `rek:${id}:${r.name}`);
    if (i % 3 === 2) keyboard.row();
  }
  return keyboard.row().text("« Kembali", `kembali:${id}`);
}

const HELP_TEXT = `Tulis saja transaksinya, misalnya:
• 10.000 buat beli batagor
• kemarin bensin 50rb, parkir 2rb
• gajian 5jt
• nabung dana darurat 500rb ke BSI
• bensin 50rb pakai BNI

Catat aset (nilai saat ini):
• tabungan cash 3jt
• tabungan dana ketenangan 5jt di BSI

/ringkasan – total sejak gajian terakhir
/transaksi – jumlah, rata-rata, dan sisa anggaran hari ini; waktu lain dengan /transaksi 7 hari, /transaksi 28, atau /transaksi 10-12 (maksimal 3 bulan ke belakang)
/transaksi food 7 hari – rincian satu anggaran; waktunya sama seperti di atas. Bisa juga jajan (Coffee & Hangout), makan (Food), belanja (Groceries), dan pegangan piscki (Others)
/transaksi cash 28 des – rincian satu sumber dana, misalnya cash, BNI, Jago, atau Super Bank
/anggaran – sisa anggaran; ubah dengan /anggaran food 1,5jt
/alokasi – pembagian gaji, dan tandai yang sudah ditransfer
/aset – daftar aset per lokasi`;

function rangeKeyboard(filter: TransactionFilter | null): InlineKeyboard {
  const action = filter?.kind === "account" ? "rentangrek" : "rentang";
  const keyboard = new InlineKeyboard();
  for (const [i, label] of RANGE_OPTIONS.entries()) {
    keyboard.text(label, filter ? `${action}:${label}:${filter.name}` : `${action}:${label}`);
    if (i % 3 === 2) keyboard.row();
  }
  return keyboard;
}

export function createBot(o: BotOptions): Bot {
  const { storage, extractor } = o;
  const bot = new Bot(o.token, o.botInfo ? { botInfo: o.botInfo } : {});
  const inProgress = new Set<string>();

  bot.command("id", (ctx) => ctx.reply(`ID chat ini: ${ctx.chat.id}`));

  // Semua di bawah ini hanya untuk grup yang terdaftar.
  const group = bot.filter((ctx) => o.allowedChatId !== undefined && ctx.chat?.id === o.allowedChatId);

  group.on("message:migrate_to_chat_id", (ctx) => {
    console.warn(`Grup berubah menjadi supergroup. Ganti ALLOWED_CHAT_ID menjadi ${ctx.message.migrate_to_chat_id}`);
  });

  group.command(["start", "bantuan"], (ctx) => ctx.reply(HELP_TEXT));

  group.command("ringkasan", async (ctx) => {
    try {
      const [{ transactions, invalidRows }, paydays] = await Promise.all([storage.getAll(), storage.getPaydays()]);
      const period = getCurrentPeriod(toWibDate(ctx.msg.date), paydays);
      await ctx.reply(formatSummary(transactions, period, invalidRows));
    } catch (e) {
      console.error("Ringkasan gagal:", e);
      await ctx.reply(COMMAND_FAILED);
    }
  });

  async function buildTransactionReport(range: Period, today: string, filter: TransactionFilter | null): Promise<string> {
    const { transactions, invalidRows } = await storage.getAll();
    let budgetLines: string[] = [];
    // Anggaran diset per kategori, jadi tidak ada sisa anggaran untuk satu sumber dana.
    if (filter?.kind !== "account") {
      try {
        const [budgetItems, categories, paydays] = await Promise.all([storage.getBudgetItems(), storage.getCategories(), storage.getPaydays()]);
        budgetLines = budgetInfoLines(transactions, budgetItems, categories, getCurrentPeriod(range.end, paydays), filter?.name);
      } catch (e) {
        // Anggaran hanya pelengkap: isi tab Anggaran yang salah tidak boleh menggagalkan daftar transaksi.
        console.error("Info anggaran tidak terhitung:", e);
        budgetLines = ["⚠️ Info anggaran belum bisa dihitung."];
      }
    }
    return formatRecentTransactions(transactions, range, today, invalidRows, filter, budgetLines);
  }

  group.command("transaksi", async (ctx) => {
    try {
      const today = toWibDate(ctx.msg.date);
      let range = parseDateRange(ctx.match, today);
      let filter: TransactionFilter | null = null;
      if (range === "invalid") {
        const [categories, accounts] = await Promise.all([storage.getCategories(), storage.getAccounts()]);
        const query = parseFilterQuery(ctx.match, categories, accounts, today);
        if (!query) {
          await ctx.reply(`Anggaran, sumber dana, atau rentang waktunya tidak terbaca. Contoh: /transaksi 7 hari, /transaksi coffee & hangout 25 des, atau /transaksi cash 10-12\n\nNama anggaran: ${categories.map((k) => k.name).join(", ")}\n\nSumber dana: ${accounts.map((a) => a.name).join(", ")}`);
          return;
        }
        range = query.range;
        filter = query.filter;
      }
      if (range === "tooLong") {
        await ctx.reply("Rentangnya maksimal 3 bulan ke belakang. Contoh: /transaksi 3 bulan");
        return;
      }
      if (range === "future") {
        await ctx.reply("Tanggal itu belum lewat. Contoh: /transaksi 28 atau /transaksi 10-12");
        return;
      }
      if (range === "invalid") {
        await ctx.reply("Rentang waktunya tidak terbaca. Contoh: /transaksi 7 hari, /transaksi 28, /transaksi 10-12, atau /transaksi 28/11 - 3/12");
        return;
      }
      await ctx.reply(await buildTransactionReport(range, today, filter), { reply_markup: rangeKeyboard(filter) });
    } catch (e) {
      console.error("Daftar transaksi gagal:", e);
      await ctx.reply(COMMAND_FAILED);
    }
  });

  group.command("aset", async (ctx) => {
    try {
      await ctx.reply(formatAssetList(await storage.getAssets(), toWibDate(ctx.msg.date)));
    } catch (e) {
      console.error("Daftar aset gagal:", e);
      await ctx.reply(COMMAND_FAILED);
    }
  });

  async function buildAllocationView(today: string) {
    const [budgetItems, paydays] = await Promise.all([storage.getBudgetItems(), storage.getPaydays()]);
    const period = getCurrentPeriod(today, paydays);
    const keyboard = new InlineKeyboard();
    for (const [i, p] of activeBudgetItems(budgetItems, period).filter((x) => x.amount > 0).entries()) {
      keyboard.text(`${isTransferred(p, period) ? "✅" : "⬜"} ${p.item || p.category}`, `tf:${p.rowNumber}:${budgetItemKey(p)}`);
      if (i % 2) keyboard.row();
    }
    return { text: formatAllocationList(budgetItems, period), keyboard, budgetItems, period };
  }

  group.command("alokasi", async (ctx) => {
    try {
      const { text, keyboard } = await buildAllocationView(toWibDate(ctx.msg.date));
      await ctx.reply(text, { reply_markup: keyboard });
    } catch (e) {
      console.error("Alokasi gagal:", e);
      await ctx.reply(COMMAND_FAILED);
    }
  });

  group.command("anggaran", async (ctx) => {
    try {
      const [categories, paydays] = await Promise.all([storage.getCategories(), storage.getPaydays()]);
      const period = getCurrentPeriod(toWibDate(ctx.msg.date), paydays);
      const content = ctx.match.trim();
      if (content) {
        const amountMatches = findAmounts(content).filter((n) => n.isClear);
        const n = amountMatches[0];
        const k = n && findCategoryByName(content.slice(0, n.start), categories.filter((x) => x.type !== "pemasukan"));
        if (!n || amountMatches.length > 1 || !k) {
          await ctx.reply("Kategori atau nominalnya tidak terbaca. Contoh: /anggaran food 1,5jt");
          return;
        }
        if (!(await storage.setBudget(k.name, n.value, period))) {
          await ctx.reply(`${k.name} punya beberapa pos anggaran. Ubah langsung di tab Anggaran.`);
          return;
        }
        await ctx.reply(`✅ Anggaran ${k.name}: ${formatRupiah(n.value)} mulai ${formatDate(period.start)}`);
        return;
      }
      const [{ transactions }, budgetItems] = await Promise.all([storage.getAll(), storage.getBudgetItems()]);
      await ctx.reply(formatBudgetList(transactions, budgetItems, categories, period));
    } catch (e) {
      console.error("Anggaran gagal:", e);
      await ctx.reply(COMMAND_FAILED);
    }
  });

  /** Sisa anggaran hanya pelengkap: kegagalan di sini tidak boleh membuat transaksi terlihat gagal dicatat. */
  async function getBudgetStatuses(recorded: Transaction[]): Promise<(BudgetStatus | undefined)[]> {
    try {
      const budgetItems = await storage.getBudgetItems();
      if (!budgetItems.length) return [];
      const [{ transactions }, paydays] = await Promise.all([storage.getAll(), storage.getPaydays()]);
      return recorded.map((t, i) => {
        // Transaksi sesudahnya dari pesan yang sama belum dihitung, supaya peringatan muncul tepat satu kali.
        const laterIds = new Set(recorded.slice(i + 1).map((x) => x.id));
        const status = calculateBudgetStatuses(transactions.filter((x) => !laterIds.has(x.id)), budgetItems, getCurrentPeriod(t.date, paydays));
        return status.find((s) => s.category === t.category);
      });
    } catch (e) {
      console.error("Sisa anggaran tidak terhitung:", e);
      return [];
    }
  }

  const formatUpdatedCard = async (t: Transaction) => formatTransactionCard(t, "Diubah", [], remainingBudgetLines(t, (await getBudgetStatuses([t]))[0], false));

  async function recordAssets(ctx: Context, text: string, idPrefix: string, replyOptions: object): Promise<boolean> {
    if (!/\b(?:aset|asset|tabungan)\b/iu.test(text)) return false;
    const message = ctx.message!;
    const [accounts, previousAssets] = await Promise.all([storage.getAccounts(), storage.getAssets()]);
    const result = parseAssets(text, { today: toWibDate(message.date), accounts, previousAssets });
    if (!result) return false;
    const assets: Asset[] = result.assets.map((a, i) => ({ ...a, id: `${idPrefix}${i + 1}`, recordedBy: ctx.from?.first_name ?? "", createdAt: message.date }));
    if (assets.length && !(await storage.addAssets(assets))) return true;
    for (const a of assets) {
      await ctx.reply(formatAssetCard(a, previousAssets), { ...replyOptions, reply_markup: new InlineKeyboard().text("🗑 Hapus", `asethapus:${a.id}`) });
    }
    if (result.incomplete.length) {
      await ctx.reply(`Aset ini belum dicatat:\n${result.incomplete.map((x) => `• ${x}`).join("\n")}\n\nContoh: tabungan dana ketenangan 5jt di BSI`, replyOptions);
    }
    return true;
  }

  async function recordMessage(ctx: Context, text: string) {
    const message = ctx.message!;
    const replyOptions = { reply_parameters: { message_id: message.message_id, allow_sending_without_reply: true } };
    // Tanggal ikut dalam id karena nomor pesan dimulai ulang saat grup menjadi supergroup.
    const idPrefix = `${message.date}-${message.message_id}-`;
    if (inProgress.has(idPrefix)) return;
    inProgress.add(idPrefix);
    try {
      const today = toWibDate(message.date);
      if (await recordAssets(ctx, text, idPrefix, replyOptions)) return;
      const [categories, accounts] = await Promise.all([storage.getCategories(), storage.getAccounts()]);
      const { findings, isUncertain, isTransfer } = await extractor.extract(text, {
        today,
        categories,
        accounts,
        history: async () => (await storage.getAll()).transactions,
      });
      if (isUncertain) {
        await ctx.reply("Belum dicatat, karena terbaca seperti rencana atau obrolan. Awali dengan “catat” jika ini transaksi.", replyOptions);
        return;
      }
      const notifyTransfer = () => ctx.reply("Pindah uang antar rekening tidak dicatat, karena belum menjadi pengeluaran. Awali dengan “catat” jika ini memang pengeluaran.", replyOptions);
      if (findings.length === 0) {
        if (isTransfer) await notifyTransfer();
        return;
      }
      // Telegram mengirim ulang pesan jika jawaban sebelumnya gagal sampai.
      if (await storage.existsByPrefix(idPrefix)) return;

      const complete = findings.flatMap((t, i) =>
        t.amount === null
          ? []
          : [{
              warnings: t.warnings,
              isUncategorized: t.isCategoryUncertain ?? false,
              transaction: {
                id: `${idPrefix}${i + 1}`,
                date: t.date,
                type: t.category.type,
                amount: t.amount,
                category: t.category.name,
                description: t.description,
                fundSource: t.fundSource,
                account: t.account ?? "",
                recordedBy: ctx.from?.first_name ?? "",
                source: "teks",
                createdAt: message.date,
              } satisfies Transaction,
            }],
      );
      if (complete.length) await storage.addTransactions(complete.map((x) => x.transaction));
      const statuses = await getBudgetStatuses(complete.map((x) => x.transaction));
      for (const [i, { transaction, warnings, isUncategorized }] of complete.entries()) {
        const content = formatTransactionCard(transaction, "Tercatat", warnings, isUncategorized ? [] : remainingBudgetLines(transaction, statuses[i], true)) + (isUncategorized ? "\n🏷 Kategorinya apa? Pilihan ini akan diingat." : "");
        await ctx.reply(content, { ...replyOptions, reply_markup: isUncategorized ? categoryKeyboard(transaction.id, categories) : actionKeyboard(transaction.id) });
      }
      for (const t of findings.filter((x) => x.amount === null)) {
        const fundText = t.fundSource === "tabungan" ? " pakai tabungan" : "";
        const accountText = t.account ? ` ${t.category.type === "pengeluaran" ? "pakai" : "ke"} rekening ${t.account}` : "";
        await ctx.reply(`❓ ${ASK_AMOUNT}\n${t.description}${fundText}${accountText} (${t.date})\nBalas pesan ini, misalnya: 25rb`, {
          ...replyOptions,
          reply_markup: { force_reply: true, selective: true },
        });
      }
      if (isTransfer) await notifyTransfer();
    } catch (e) {
      console.error("Gagal mencatat:", e);
      const isSaved = await Promise.all([storage.existsByPrefix(idPrefix), storage.getAssets()])
        .then(([exists, assets]) => exists || assets.some((a) => a.id.startsWith(idPrefix)), () => null);
      const status =
        isSaved === null ? "Status pencatatan belum bisa dipastikan. Cek sheet sebelum mengirim ulang."
        : isSaved ? "Transaksi sudah tercatat, tetapi balasannya gagal ditampilkan lengkap."
        : "Transaksi belum tercatat. Coba kirim ulang sebentar lagi.";
      await ctx.reply(`⚠️ ${status}`, replyOptions);
    } finally {
      inProgress.delete(idPrefix);
    }
  }

  async function applyEdit(ctx: Context, field: string, id: string, answer: string) {
    const changes: TransactionChanges = {};
    if (field === "Nominal") {
      const n = parseAmount(answer);
      if (n === null) return ctx.reply("Nominal tidak terbaca. Balas lagi pertanyaan tadi, misalnya: 25rb");
      changes.amount = n;
    } else {
      const t = parseDate(answer, toWibDate(ctx.message!.date));
      if (t === null) return ctx.reply("Tanggal tidak terbaca. Balas lagi pertanyaan tadi, misalnya: kemarin atau 25/12");
      changes.date = t;
    }
    const result = await storage.updateTransaction(id, changes);
    return result ? ctx.reply(await formatUpdatedCard(result), { reply_markup: actionKeyboard(id) }) : ctx.reply(NOT_FOUND);
  }

  group.on("message:text", async (ctx) => {
    const text = ctx.message.text;
    if (text.startsWith("/")) return;

    const repliedMessage = ctx.message.reply_to_message;
    if (repliedMessage?.from?.id === ctx.me.id && repliedMessage.text) {
      const editMatch = EDIT_PATTERN.exec(repliedMessage.text);
      if (editMatch) {
        try {
          await applyEdit(ctx, editMatch[1]!, editMatch[3]!, text);
        } catch (e) {
          console.error("Gagal mengubah:", e);
          await ctx.reply(COMMAND_FAILED);
        }
        return;
      }
      const askMatch = ASK_PATTERN.exec(repliedMessage.text);
      if (askMatch) {
        const parsedAmount = parseAmount(text);
        if (parsedAmount === null) {
          await ctx.reply("Nominal tidak terbaca. Balas lagi pertanyaan tadi, misalnya: 25rb");
          return;
        }
        return recordMessage(ctx, `catat ${askMatch[1]} Rp${parsedAmount} tanggal ${askMatch[2]}`);
      }
    }
    return recordMessage(ctx, text);
  });

  group.on("callback_query:data", async (ctx) => {
    const [, action = "", id = "", value] = /^([^:]+):([^:]+)(?::(.+))?$/s.exec(ctx.callbackQuery.data) ?? [];
    try {
      if (action === "hapusya") {
        const isDeleted = await storage.deleteTransaction(id);
        await ctx.editMessageText(isDeleted ? "🗑 Transaksi dihapus." : NOT_FOUND);
        return await ctx.answerCallbackQuery();
      }
      if (action === "tf") {
        const today = toWibDate(Math.floor(Date.now() / 1000));
        const { budgetItems, period } = await buildAllocationView(today);
        const p = budgetItems.find((x) => x.rowNumber === Number(id) && budgetItemKey(x) === value);
        if (!p || !(await storage.markTransferred(p, isTransferred(p, period) ? null : today))) {
          return await ctx.answerCallbackQuery({ text: "Tab Anggaran sudah berubah. Kirim /alokasi lagi.", show_alert: true });
        }
        const refreshed = await buildAllocationView(today);
        await ctx.editMessageText(refreshed.text, { reply_markup: refreshed.keyboard });
        return await ctx.answerCallbackQuery();
      }
      if (action === "rentang" || action === "rentangrek") {
        const today = toWibDate(Math.floor(Date.now() / 1000));
        const range = parseDateRange(id, today);
        if (typeof range === "string") return await ctx.answerCallbackQuery({ text: "Tombol ini sudah tidak berlaku. Kirim /transaksi lagi.", show_alert: true });
        const filter: TransactionFilter | null = value ? { kind: action === "rentangrek" ? "account" : "category", name: value } : null;
        await ctx.editMessageText(await buildTransactionReport(range, today, filter), { reply_markup: rangeKeyboard(filter) });
        return await ctx.answerCallbackQuery();
      }
      if (action === "asethapus" || action === "asetbatal") {
        const keyboard = action === "asethapus"
          ? new InlineKeyboard().text("Ya, hapus", `asethapusya:${id}`).text("Batal", `asetbatal:${id}`)
          : new InlineKeyboard().text("🗑 Hapus", `asethapus:${id}`);
        await ctx.editMessageReplyMarkup({ reply_markup: keyboard });
        return await ctx.answerCallbackQuery();
      }
      if (action === "asethapusya") {
        await ctx.editMessageText((await storage.deleteAsset(id)) ? "🗑 Catatan aset dihapus." : "Catatan aset ini sudah tidak ada di sheet.");
        return await ctx.answerCallbackQuery();
      }
      const t = await storage.findTransaction(id);
      if (!t) return await ctx.answerCallbackQuery({ text: NOT_FOUND, show_alert: true });

      if (action === "ubah") {
        await ctx.editMessageReplyMarkup({
          reply_markup: new InlineKeyboard()
            .text("Nominal", `nominal:${id}`).text("Kategori", `pilih:${id}`).text("Tanggal", `tanggal:${id}`)
            .row().text("« Kembali", `kembali:${id}`),
        });
      } else if (action === "hapus") {
        await ctx.editMessageReplyMarkup({
          reply_markup: new InlineKeyboard().text("Ya, hapus", `hapusya:${id}`).text("Batal", `kembali:${id}`),
        });
      } else if (action === "kembali") {
        await ctx.editMessageReplyMarkup({ reply_markup: actionKeyboard(id) });
      } else if (action === "pilih") {
        await ctx.editMessageReplyMarkup({ reply_markup: categoryKeyboard(id, await storage.getCategories()) });
      } else if (action === "kat") {
        const category = (await storage.getCategories()).find((k) => k.name === value);
        const result = category && (await storage.updateTransaction(id, { category }));
        if (!result) return await ctx.answerCallbackQuery({ text: "Kategori atau transaksi sudah tidak ada.", show_alert: true });
        await ctx.editMessageText(await formatUpdatedCard(result), { reply_markup: actionKeyboard(id) });
      } else if (action === "sumber") {
        await ctx.editMessageReplyMarkup({ reply_markup: accountKeyboard(id, await storage.getAccounts()) });
      } else if (action === "rek") {
        const result = await storage.updateTransaction(id, { account: value ?? "" });
        if (!result) return await ctx.answerCallbackQuery({ text: NOT_FOUND, show_alert: true });
        await ctx.editMessageText(await formatUpdatedCard(result), { reply_markup: actionKeyboard(id) });
      } else if (action === "nominal" || action === "tanggal") {
        const field = action === "nominal" ? "Nominal" : "Tanggal";
        const example = action === "nominal" ? "25rb" : "kemarin atau 25/12";
        const content = `✏️ ${field} baru untuk ${t.description}\nKode: ${id}\nBalas pesan ini, misalnya: ${example}\n`;
        // Menyebut nama penekan tombol supaya kotak balasan tidak muncul di HP anggota lain.
        await ctx.reply(content + ctx.from.first_name, {
          entities: [{ type: "text_mention", offset: content.length, length: ctx.from.first_name.length, user: ctx.from }],
          reply_markup: { force_reply: true, selective: true },
        });
        await ctx.editMessageReplyMarkup({ reply_markup: actionKeyboard(id) });
      }
      await ctx.answerCallbackQuery();
    } catch (e) {
      // Memilih nilai yang sama tidak mengubah isi pesan; itu bukan kegagalan.
      if (e instanceof GrammyError && e.description.includes("message is not modified")) {
        return await ctx.answerCallbackQuery();
      }
      console.error("Tombol gagal:", e);
      await ctx.answerCallbackQuery({ text: COMMAND_FAILED, show_alert: true });
    }
  });

  bot.catch((e) => console.error("Kesalahan bot:", e.error));
  return bot;
}
