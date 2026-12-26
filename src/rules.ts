import type { ExtractionResult, ExtractionContext, Finding, TransactionExtractor } from "./extractor.ts";
import type { Category, FundSource, TransactionType, Transaction } from "./model.ts";
import { markerIndexes, isOwnTransfer, MARKER_PATTERN, markAccounts, type AccountMention } from "./accounts.ts";
import { findAmounts, type AmountMatch } from "./amount.ts";
import { parseDate, shiftDays } from "./date.ts";

export const MONTHS = ["jan", "feb", "mar", "apr", "mei", "jun", "jul", "agu", "sep", "okt", "nov", "des"];
const WEEKDAYS = ["minggu", "senin", "selasa", "rabu", "kamis", "jumat", "sabtu"];
export const MONTH_PATTERN = "jan(?:uari)?|feb(?:ruari)?|mar(?:et)?|apr(?:il)?|mei|juni?|juli?|agu(?:stus|s)?|sept?(?:ember)?|okt(?:ober)?|nov(?:ember)?|des(?:ember)?";

const FROM_SAVINGS_PATTERN = /\b(?:pakai|pake|dari|ambil|pakek)\s+(?:uang\s+|dana\s+)?tabungan\b/iu;
export const SAVING_PATTERN = /\b(?:nabung|menabung|ditabung|tabung|setor tabungan)\b/iu;
export const EXPENSE_PATTERN = /\b(?:pengeluaran|beli|beliin|bayar|bayarin|jajan|belanja|kasih|ngasih|isi|topup|top up|sewa|servis|service|sedekah)\b/iu;
const INCOME_PATTERN = /\b(?:pemasukan|gajian|dapat|dapet|terima|nerima|dikasih|dikirimi|(?:uang|gaji|transferan) masuk|cair|(?:transfer(?:an)?|tf|kiriman) dari)\b/iu;
/** Pesan bernominal yang lebih mirip obrolan atau rencana daripada transaksi. */
export const UNCERTAIN_PATTERN = /\?|\b(?:harganya|kalau|kalo|nanti|ntar|besok|mau|rencana(?:nya)?|pengen|pengin|kira-kira|kira2|berapa|gimana|yuk|belum|jangan|batal|misal(?:nya)?|seandainya|(?:nggak|ngga|gak|ga|tidak) jadi)\b/iu;
const SEPARATOR = /\n|;|,(?=\s)|\s\+\s|\s+dan\s+/iu;
const EDGE_WORDS = /^(?:[\s,.:;@+-]+|(?:buat|untuk|utk|sama|seharga|harga|sebesar|senilai|total|rupiah|perak|dan|di)\b(?=\s|$))+|(?:[\s,.:;@+-]+|\s(?:buat|untuk|utk|sama|seharga|harga|sebesar|senilai|total|rupiah|dan|di))+$/giu;

/** Mencari satu keterangan tanggal dan membuangnya dari teks. */
export function extractDate(text: string, today: string): { date: string | null; rest: string } {
  const datePatterns: [RegExp, (m: RegExpExecArray) => string | null][] = [
    [/\b(?:kemarin lusa|kemaren lusa|dua hari (?:yang )?lalu)\b/iu, () => shiftDays(today, -2)],
    [/\b(\d{1,2}) hari (?:yang |yg )?lalu\b/iu, (m) => shiftDays(today, -Number(m[1]))],
    [new RegExp(`\\b(?:hari\\s+(${WEEKDAYS.join("|")})(?:\\s+(?:lalu|kemarin|kemaren))?|(${WEEKDAYS.join("|")})\\s+(?:lalu|kemarin|kemaren))\\b`, "iu"), (m) => {
      const dayDifference = (new Date(`${today}T00:00:00Z`).getUTCDay() - WEEKDAYS.indexOf((m[1] ?? m[2])!.toLowerCase()) + 7) % 7;
      const daysBack = dayDifference === 0 && /lalu|kemar/iu.test(m[0]) ? 7 : dayDifference;
      return shiftDays(today, -daysBack);
    }],
    [/\b(?:kemarin|kemaren|semalam|tadi malam)\b/iu, (m) => (/kemar/iu.test(m[0]) ? shiftDays(today, -1) : today)],
    [/\b(?:hari ini|barusan|tadi(?: (?:pagi|siang|sore))?)\b/iu, () => today],
    [/\b(?:(?:tgl|tanggal)\s+)?(\d{4}-\d{2}-\d{2})\b/iu, (m) => parseDate(m[1]!, today)],
    [new RegExp(`\\b(?:(?:tgl|tanggal)\\.?\\s+)?(\\d{1,2})\\s+(${MONTH_PATTERN})\\b(?:\\s+(\\d{4})\\b)?`, "iu"), (m) => {
      const month = MONTHS.indexOf(m[2]!.slice(0, 3).toLowerCase()) + 1;
      return parseDate(`${m[1]}/${month}${m[3] ? `/${m[3]}` : ""}`, today);
    }],
    [/\b(?:tgl|tanggal)\.?\s+(\d{1,2}(?:[/-]\d{1,2}(?:[/-]\d{4})?)?)(?![\d.,]*\d|\s*(?:rb|ribu|k|jt|juta)\b)/iu, (m) => parseDate(m[1]!, today)],
    [/(?<![\d/])(\d{1,2}[/-]\d{1,2}[/-]\d{4})(?![\d/])/u, (m) => parseDate(m[1]!, today)],
  ];
  for (const [pattern, parse] of datePatterns) {
    const m = pattern.exec(text);
    const date = m && parse(m);
    if (m && date) return { date, rest: `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}` };
  }
  return { date: null, rest: text };
}

/** Membaca pilihan kategori yang ditulis sendiri, misalnya "(masuk alokasi food)" atau "ambil dari food". */
export function extractCategoryChoice(text: string, categories: Category[]): { choice: Category | null; rest: string } {
  const m = /\(?\b(?:masuk(?:in)?|ambil|(?:di)?talangin)\s+(?:ke\s+|dari\s+)?(?:dana\s+|alokasi\s+|kategori\s+)*([\p{L}& ]+)\)?\s*$/iu.exec(text);
  const name = m?.[1]!.trim().toLowerCase();
  const choice = categories.find((k) => k.name.toLowerCase() === name) ?? null;
  return { choice, rest: choice ? text.slice(0, m!.index) : text };
}

interface Segment { description: string; amountMatch: AmountMatch }

const tidy = (s: string) => s.replace(/\s+/g, " ").replace(EDGE_WORDS, "").trim();

/** Memecah pesan menjadi satu bagian per nominal. */
export function splitSegments(text: string): Segment[] {
  const result: Segment[] = [];
  let pending = "";
  for (const part of text.split(SEPARATOR)) {
    const amountMatches = findAmounts(part).filter((n) => n.isClear);
    if (amountMatches.length === 0) {
      // "roti, kopi 50rb" digabung ke nominal sesudahnya; "50rb roti, kopi" ke nominal sebelumnya.
      const last = result.at(-1);
      if (last && result.length === 1 && findAmounts(text).filter((n) => n.isClear).length === 1) last.description = tidy(`${last.description}, ${part}`);
      else pending += `${part}, `;
      continue;
    }
    if (/^\s*(?:jadi\s+)?total(?:nya)?\b/iu.test(part) && result.length > 0) continue;
    const isAmountFirst = tidy(part.slice(0, amountMatches[0]!.start)) === "";
    amountMatches.forEach((n, i) => {
      const [from, to] = isAmountFirst
        ? [n.end, amountMatches[i + 1]?.start ?? part.length]
        : [amountMatches[i - 1]?.end ?? 0, n.start];
      const tail = !isAmountFirst && i === amountMatches.length - 1 ? part.slice(n.end) : "";
      result.push({ description: tidy(`${pending}${part.slice(from, to)} ${tail}`), amountMatch: n });
      pending = "";
    });
  }
  return result;
}

const historyKey = (s: string) => s.toLowerCase().replace(/^(?:beli|bayar)\s+/u, "").replace(/\s+/g, " ").trim();

/**
 * Kata kunci yang muncul paling awal menang ("grab ke kost" = Transportation).
 * Jika mulai di tempat yang sama, yang terpanjang menang ("kopi seduh" mengalahkan "kopi").
 */
export function matchCategory(description: string, categories: Category[]): Category | null {
  const text = ` ${description.toLowerCase().replace(/[^\p{L}\p{N}-]+/gu, " ").trim()} `;
  let best: { k: Category; position: number; termLength: number } | null = null;
  for (const k of categories) {
    for (const keyword of k.keywords) {
      const position = text.indexOf(` ${keyword} `);
      if (position < 0) continue;
      const isBetter = !best || position < best.position || (position === best.position && keyword.length > best.termLength);
      if (isBetter) best = { k, position, termLength: keyword.length };
    }
  }
  return best?.k ?? null;
}

function detectType(text: string): TransactionType | null {
  if (SAVING_PATTERN.test(text)) return "tabungan";
  if (EXPENSE_PATTERN.test(text)) return "pengeluaran";
  return INCOME_PATTERN.test(text) ? "pemasukan" : null;
}

function chooseCategory(description: string, categories: Category[], history: Transaction[]): { k: Category; isCertain: boolean } {
  const key = historyKey(description);
  const previousTransaction = key && history.findLast((t) => historyKey(t.description) === key);
  const categoryFromHistory = previousTransaction && categories.find((k) => k.name === previousTransaction.category);
  if (categoryFromHistory) return { k: categoryFromHistory, isCertain: true };

  const type = detectType(description);
  // "pemasukan gaji": kata pertama hanya menyebut tipenya, jadi kategorinya dicari dari kata sesudahnya.
  const coreDescription = description.replace(/^(?:pemasukan|pengeluaran|uang masuk)\s+(?:(?:dari|buat|untuk)\s+)?/iu, "");
  const matched = matchCategory(coreDescription, type ? categories.filter((k) => k.type === type) : categories);
  if (matched) return { k: matched, isCertain: true };

  const fallbackName = { pengeluaran: "Others", pemasukan: "Other Income", tabungan: "General Savings" }[type ?? "pengeluaran"];
  const k = categories.find((x) => x.name === fallbackName) ?? categories.find((x) => x.type === (type ?? "pengeluaran"));
  if (!k) throw new Error(`Tab Kategori tidak punya kategori bertipe ${type ?? "pengeluaran"}`);
  return { k, isCertain: type === "pemasukan" || type === "tabungan" };
}

/** Membaca pesan dengan aturan dan kata kunci. Gratis dan tidak mengirim isi chat ke layanan AI. */
export class RuleExtractor implements TransactionExtractor {
  async extract(originalText: string, { today, categories, accounts = [], history }: ExtractionContext): Promise<ExtractionResult> {
    const forcePrefix = /^\s*catat\b[\s:]*/iu;
    const { text, mentions } = markAccounts(originalText.replace(forcePrefix, ""), accounts);
    const dateMatch = extractDate(text, today);
    const segments = splitSegments(dateMatch.rest);

    if (segments.length === 0) {
      // Tanpa nominal, hanya pesan pendek yang jelas berupa pembelian yang ditanyakan.
      const content = tidy(dateMatch.rest);
      const isPurchase = /^(?:beli|bayar)\s/iu.test(content) || (EXPENSE_PATTERN.test(content) && /\s\d{1,3}$/u.test(content));
      const isLikelyPurchase = isPurchase && content.split(" ").length <= 6 && !UNCERTAIN_PATTERN.test(content);
      if (!isLikelyPurchase && !forcePrefix.test(originalText)) return { findings: [] };
      if (!content) return { findings: [] };
      if (!forcePrefix.test(originalText) && isOwnTransfer(content, mentions.length > 0)) return { findings: [] };
      return { findings: [this.#buildFinding(content, mentions, null, dateMatch.date ?? today, today, categories, await history())] };
    }
    if (!forcePrefix.test(originalText) && UNCERTAIN_PATTERN.test(dateMatch.rest)) return { findings: [], isUncertain: true };

    // "batagor 10rb, parkir 2rb pakai gopay": satu sebutan di ujung berlaku untuk semuanya.
    if (mentions.length === 1 && markerIndexes(dateMatch.rest).length === 1) {
      const marker = String.fromCharCode(0xe100);
      const lastAmount = findAmounts(dateMatch.rest).findLast((n) => n.isClear)!;
      if (dateMatch.rest.indexOf(marker) >= lastAmount.end) {
        for (const b of segments) if (!b.description.includes(marker)) b.description += ` ${marker}`;
      }
    }

    const recordable = forcePrefix.test(originalText) ? segments : segments.filter((b) => !isOwnTransfer(b.description, markerIndexes(b.description).length > 0));
    const isTransfer = recordable.length < segments.length;
    if (recordable.length === 0) return { findings: [], isTransfer };

    const pastTransactions = await history();
    const findings = recordable.map((b) => {
      const ownDate = extractDate(b.description, today);
      return this.#buildFinding(tidy(ownDate.rest), mentions, b.amountMatch.value, ownDate.date ?? dateMatch.date ?? today, today, categories, pastTransactions);
    });
    return isTransfer ? { findings, isTransfer } : { findings };
  }

  #buildFinding(markedText: string, mentions: AccountMention[], amount: number | null, date: string, today: string, categories: Category[], history: Transaction[]): Finding {
    const mentioned = markerIndexes(markedText).map((n) => mentions[n]!);
    const withoutAccounts = (shouldRemove: (s: AccountMention) => boolean) =>
      tidy(markedText.replace(MARKER_PATTERN, (p) => {
        const s = mentions[markerIndexes(p)[0]!]!;
        return shouldRemove(s) ? " " : ` ${s.original} `;
      }));
    const content = withoutAccounts(() => true);
    const fromSavings = FROM_SAVINGS_PATTERN.test(content);
    const { choice, rest } = extractCategoryChoice(tidy(content.replace(FROM_SAVINGS_PATTERN, " ")), categories);
    const description = tidy(rest);
    const { k, isCertain } = choice ? { k: choice, isCertain: true } : chooseCategory(description, categories, history);
    // "transfer ibu 1jt ke BNI": BNI milik penerima, bukan sumber dana, jadi tetap di deskripsi.
    const isExpense = k.type === "pengeluaran";
    const primary = isExpense ? mentioned.findLast((s) => s.direction === "dari") : (mentioned.findLast((s) => s.direction === "ke") ?? mentioned.at(-1));
    const account = primary?.name ?? k.account;
    const shownDescription = isExpense && mentioned.some((s) => s.direction === "ke")
      ? extractCategoryChoice(tidy(withoutAccounts((s) => s.direction === "dari").replace(FROM_SAVINGS_PATTERN, " ")), categories).rest
      : description;
    const fundSource: FundSource = fromSavings && k.type === "pengeluaran" ? "tabungan" : "bulanan";
    return {
      description: tidy(shownDescription).slice(0, 200) || k.name,
      amount,
      category: k,
      date,
      fundSource,
      account,
      warnings: date > today ? ["cek tanggalnya, karena belum lewat"] : [],
      isCategoryUncertain: !isCertain,
    };
  }
}
