import { extractDate, EXPENSE_PATTERN, SAVING_PATTERN, UNCERTAIN_PATTERN } from "./rules.ts";
import type { Asset, Account } from "./model.ts";
import { formatRupiah, findAmounts } from "./amount.ts";
import { MARKER_PATTERN, markAccounts, markerIndexes } from "./accounts.ts";
import { formatDate } from "./date.ts";

const ASSET_PREFIX = /^\s*(?:(?:catat|update|perbarui|ada|punya)\s+)*(aset|asset|tabungan)\b[\s:]*/iu;
const ASSET_CATEGORIES: [RegExp, string][] = [
  [/\b(?:emas|logam mulia|antam|lm)\b/iu, "Emas"],
  [/\b(?:reksa ?dana|rd)\b/iu, "Reksa Dana"],
  [/\bsaham\b/iu, "Saham"],
  [/\b(?:deposito|obligasi|sbn|sukuk|ori|crypto|kripto|bitcoin)\b/iu, "Investasi Lain"],
  [/\b(?:bpjs|jht|pensiun|dplk)\b/iu, "BPJS & Pensiun"],
  [/\b(?:rumah|tanah|apartemen|mobil|motor|laptop)\b/iu, "Properti & Kendaraan"],
  [/\bpiutang\b/iu, "Piutang"],
];
export const SAVINGS_FUND = "Dana Tabungan";

export type NewAsset = Pick<Asset, "category" | "name" | "location" | "value" | "notes" | "date">;
export interface AssetParseResult {
  assets: NewAsset[];
  /** Baris yang belum lengkap, beserta alasannya. */
  incomplete: string[];
}

const cleanUp = (s: string) => s.replace(MARKER_PATTERN, " ").replace(/[()]/g, " ").replace(/\s+/g, " ").replace(/^[\s,.:;=-]+|[\s,.:;=-]+$/g, "").trim();
const titleCase = (s: string) => s.replace(/\p{L}[\p{L}\p{N}]*/gu, (k) => (/^\p{Ll}/u.test(k) ? k[0]!.toUpperCase() + k.slice(1) : k));
export const assetKey = (a: { name: string; location: string }) => `${a.name}|${a.location}`.toLowerCase();

/** Nilai terakhir setiap aset (nama + lokasi) sampai tanggal tertentu. Aset bernilai nol dianggap sudah habis. */
export function latestAssets(allAssets: Asset[], until: string): Asset[] {
  const latest = new Map<string, Asset>();
  for (const a of allAssets) {
    if (a.date > until) continue;
    const existing = latest.get(assetKey(a));
    if (!existing || a.date >= existing.date) latest.set(assetKey(a), a);
  }
  return [...latest.values()].filter((a) => a.value > 0);
}

/** null berarti pesan ini bukan catatan aset. */
export function parseAssets(text: string, k: { today: string; accounts: Account[]; previousAssets: Asset[] }): AssetParseResult | null {
  const opening = ASSET_PREFIX.exec(text);
  if (!opening) return null;
  const isExplicit = !/^tabungan$/iu.test(opening[1]!);
  // "tabungan" juga dipakai dalam obrolan, jadi hanya dianggap aset bila ada nilainya dan bukan rencana.
  if (!isExplicit && (UNCERTAIN_PATTERN.test(text) || SAVING_PATTERN.test(text) || EXPENSE_PATTERN.test(text) || !findAmounts(text).some((n) => n.isClear))) return null;

  const content = isExplicit ? text.slice(opening[0].length) : text.slice(opening[0].length - opening[0].trimStart().length + opening[0].trimStart().toLowerCase().indexOf("tabungan"));
  const result: AssetParseResult = { assets: [], incomplete: [] };
  for (const line of content.split(/\n|;/).filter((b) => b.trim())) {
    const dateMatch = extractDate(line, k.today);
    let rest = dateMatch.rest;
    let value: number | null = null;
    let notes = "";

    const unit = /(\d+(?:[.,]\d+)?)\s*(gram|gr|g|lot|lembar|unit)\b\s*(.*)$/iu.exec(rest);
    const clearAmounts = (s: string) => findAmounts(s).filter((n) => n.isClear);
    if (unit) {
      const isPerUnit = /(?:^|\s)(?:harga|@|x|per)\s*/iu.test(unit[3]!);
      const [price, ...others] = clearAmounts(unit[3]!);
      const quantity = Number(unit[1]!.replace(",", "."));
      if (price && !others.length) {
        value = isPerUnit ? Math.round(quantity * price.value) : price.value;
        notes = `${unit[1]} ${unit[2]!.toLowerCase()}${isPerUnit ? ` × ${formatRupiah(price.value)}` : ""}`;
        rest = `${rest.slice(0, unit.index)} ${unit[3]!.slice(0, price.start)} ${unit[3]!.slice(price.end)}`.replace(/\s(?:harga(?:nya)?|per\s*(?:gram|gr|lot|lembar|unit)?|x)(?=\s|$)|@/giu, " ");
      }
    } else {
      const amountMatches = clearAmounts(rest);
      if (amountMatches.length === 1) {
        value = amountMatches[0]!.value;
        // Spasi pengganti nominal dipertahankan agar nama rekening di sekitarnya tetap dikenali.
        rest = `${rest.slice(0, amountMatches[0]!.start)} , ${rest.slice(amountMatches[0]!.end)}`;
      } else if (amountMatches.length === 0 && /\s(?:rp\.?\s*)?0\b|\b(?:habis|kosong)\b/iu.test(rest)) {
        value = 0;
        rest = rest.replace(/\s(?:rp\.?\s*)?0\b|\b(?:sudah |udah )?(?:habis|kosong)\b/giu, " , ");
      }
    }

    const { text: markedText, mentions } = markAccounts(rest, k.accounts);
    let location = mentions[markerIndexes(markedText).at(-1) ?? -1]?.name ?? "";
    let name = markedText;
    if (!location) {
      const freeTextLocation = /\s(?:di|lokasi(?:nya)?|disimpan di)\s+(?:bank\s+|rekening\s+)?([\p{L}\p{N}&. ]+?)\s*(?:,|$)/iu.exec(name);
      if (freeTextLocation) {
        location = titleCase(cleanUp(freeTextLocation[1]!));
        name = `${name.slice(0, freeTextLocation.index)} ${name.slice(freeTextLocation.index + freeTextLocation[0].length)}`;
      }
    }
    name = cleanUp(name).replace(/\s*,\s*/g, " ").replace(/^tabungan\s+(?=dana\b)/iu, "").replace(/\s(?:sekarang|jadi|menjadi|sebesar|senilai|nilai(?:nya)?|total)$/iu, "");
    name = titleCase(name) || "Tabungan";
    const category = ASSET_CATEGORIES.find(([pattern]) => pattern.test(name))?.[1]
      ?? (!isExplicit || /\b(?:tabungan|dana|kas|uang|saldo|darurat)\b/iu.test(name) ? SAVINGS_FUND : "Lainnya");

    if (!location) {
      const sameName = latestAssets(k.previousAssets, k.today).filter((a) => a.name.toLowerCase() === name.toLowerCase());
      if (sameName.length === 1) location = sameName[0]!.location;
    }
    if (value === null) result.incomplete.push(`${cleanUp(line)}: nilainya tidak terbaca (tulis satu nilai per baris)`);
    else if (!location && category === SAVINGS_FUND) result.incomplete.push(`${cleanUp(line)}: lokasinya di mana?`);
    else result.assets.push({ category, name: name.slice(0, 100), location, value, notes, date: dateMatch.date ?? k.today });
  }
  if (!result.assets.length && !result.incomplete.length) result.incomplete.push("Tulis nama, nilai, dan lokasinya");
  return result;
}

function groupAndSum(assets: Asset[], key: (a: Asset) => string): [string, number][] {
  const m = new Map<string, number>();
  for (const a of assets) m.set(key(a), (m.get(key(a)) ?? 0) + a.value);
  return [...m].sort((a, b) => b[1] - a[1]);
}

export function formatAssetList(allAssets: Asset[], today: string): string {
  const currentAssets = latestAssets(allAssets, today);
  if (!currentAssets.length) return "Belum ada aset. Contoh: tabungan dana ketenangan 5jt di BSI";
  const lines = [`🏦 Aset per ${formatDate(today)}`, `Total: ${formatRupiah(currentAssets.reduce((n, a) => n + a.value, 0))}`];
  for (const [category, total] of groupAndSum(currentAssets, (a) => a.category)) {
    lines.push("", `${category}: ${formatRupiah(total)}`);
    for (const a of currentAssets.filter((x) => x.category === category).sort((x, y) => y.value - x.value)) {
      lines.push(`• ${a.name}${a.location ? ` · ${a.location}` : ""}: ${formatRupiah(a.value)}`);
    }
  }
  lines.push("", "Per lokasi:", ...groupAndSum(currentAssets, (a) => a.location || "Belum diisi").map(([l, n]) => `• ${l}: ${formatRupiah(n)}`));
  return lines.join("\n");
}

export function formatAssetCard(a: Asset, previousAssets: Asset[]): string {
  const previous = latestAssets(previousAssets, a.date).find((x) => assetKey(x) === assetKey(a));
  const difference = previous ? a.value - previous.value : 0;
  return [
    "✅ Aset tercatat",
    `🏦 ${formatRupiah(a.value)} · ${a.category}`,
    `${a.name}${a.location ? ` · ${a.location}` : ""} · ${formatDate(a.date)}`,
    ...(a.notes ? [a.notes] : []),
    ...(previous ? [`${difference < 0 ? "Turun" : "Naik"} ${formatRupiah(Math.abs(difference))} dari ${formatDate(previous.date)}`] : []),
  ].join("\n");
}
