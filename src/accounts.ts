import type { Account } from "./model.ts";

/** nama, jenis, keterangan, kata_kunci. Hanya dipakai saat setup; sesudahnya tab Rekening yang berlaku. */
export const DEFAULT_ACCOUNTS: string[][] = [
  ["BNI", "Bank", "", ""],
  ["Mandiri", "Bank", "", "livin"],
  ["Jago", "Bank", "", "bank jago", "jago"],
  ["SuperBank", "Bank", "", "super bank", "supa"],
  ["BSI", "Bank", "", "byond"],
  ["GoPay", "E-wallet", "", "go pay, go-pay"],
  ["DANA", "E-wallet", "", ""],
  ["Cash", "Tunai", "", "tunai, kas"],
];

/** Nama yang juga kata biasa ("dana darurat", "ayam jago"), jadi perlu petunjuk lebih jelas. */
const COMMON_WORDS = new Set(["dana", "jago"]);
const STRONG_WORDS = "pakai|pake|pakek|pk|via|lewat";
const WEAK_WORDS = "dari|dr|by|dengan|dgn|di|ke";
const TOP_UP_WORDS = "topup|top up|isi|isi saldo|isi ulang";
/** Yang boleh mengikuti nama rekening: akhir kalimat, tanda baca, nominal, atau kata sambung. */
const FOLLOW_PATTERN = /^\s*(?:$|[,.;:()+\n\ue100-\ue1ff]|rp|\d|(?:beli|bayar|buat|untuk|utk|ke|dari|dr|di|pakai|pake|via|lewat|tgl|tanggal|kemarin|kemaren|tadi|hari|dan)\b)/iu;
const AMOUNT_BEFORE = /\d[\d.,]*\s*(?:ribu|rebu|rb|k|juta|jt)?\s*$/iu;

export interface AccountMention {
  name: string;
  direction: "dari" | "ke";
  /** Tulisan aslinya, untuk dikembalikan ke deskripsi bila ternyata bukan sumber dana. */
  original: string;
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
const MARKER_BASE = 0xe100;
export const MARKER_PATTERN = /[\ue100-\ue1ff]/gu;

/** Mengganti setiap sebutan rekening dengan satu penanda, supaya posisinya tetap diketahui saat pesan dipecah. */
export function markAccounts(text: string, accounts: Account[]): { text: string; mentions: AccountMention[] } {
  const mentions: AccountMention[] = [];
  const terms = accounts.flatMap((r) => [r.name, ...r.keywords].map((k) => ({ name: r.name, term: k }))).sort((a, b) => b.term.length - a.term.length);
  let result = text;
  for (const { name, term: k } of terms) {
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}-])(?:(?:ambil\\s+)?(${STRONG_WORDS}|${WEAK_WORDS})\\s+)?((?:(?:rekening|rek|bank|saldo|uang|debit|qris)\\s+)*)${escapeRegex(k)}(?![\\p{L}\\p{N}-])`, "giu");
    result = result.replace(pattern, (original: string, preposition: string | undefined, accountWord: string, position: number, fullText: string) => {
      const before = fullText.slice(0, position);
      const hasValidFollowUp = FOLLOW_PATTERN.test(fullText.slice(position + original.length));
      const isCommonWord = COMMON_WORDS.has(k.toLowerCase());
      const isStrong = preposition && new RegExp(`^(?:${STRONG_WORDS})$`, "iu").test(preposition);
      const isTopUp = new RegExp(`(?:^|\\s)(?:${TOP_UP_WORDS})\\s*$`, "iu").test(before);
      const isAccepted = isCommonWord
        ? hasValidFollowUp && Boolean(preposition || accountWord || isTopUp || AMOUNT_BEFORE.test(before))
        : isStrong || accountWord ? true : hasValidFollowUp;
      if (!isAccepted || mentions.length > 200) return original;
      mentions.push({ name, direction: isTopUp || /^(?:ke|di)$/iu.test(preposition ?? "") ? "ke" : "dari", original });
      return ` ${String.fromCharCode(MARKER_BASE + mentions.length - 1)} `;
    });
  }
  return { text: result, mentions };
}

export const markerIndexes = (s: string): number[] => [...s.matchAll(MARKER_PATTERN)].map((m) => m[0].charCodeAt(0) - MARKER_BASE);

/** Hanya memindahkan uang sendiri: "topup gopay 100rb", "transfer dari BNI ke Jago 1jt", "tarik tunai 500rb". */
export function isOwnTransfer(description: string, hasAccount: boolean): boolean {
  const rest = description.replace(MARKER_PATTERN, " ").replace(/\s+/g, " ").trim();
  if (/^(?:tarik|ambil) (?:uang )?(?:tunai|cash)$|^tarik$/iu.test(rest)) return true;
  return hasAccount && /^(?:topup|top up|isi(?: saldo| ulang)?|saldo|pindah(?:kan|in)?|transfer|tf|kirim|tarik)(?: (?:uang|saldo|dana|tunai|cash))*$/iu.test(rest);
}
