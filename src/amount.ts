const AMOUNT_PATTERN = /(\d[\d.,]*)\s*(ribu|rebu|rb|k|juta|jt)?(?![\p{L}\d])/giu;

/** Di bawah ini hampir pasti satuannya terlupa, misalnya "batagor 10". */
export const MIN_AMOUNT = 100;

function toNumber(numberText: string, unit: string | undefined): number | null {
  const text = numberText.replace(/[.,]+$/, "");
  const s = unit?.toLowerCase();
  const hasThousandsSeparator = /^\d{1,3}([.,])\d{3}(\1\d{3})*$/.test(text);
  const multiplier = s === undefined ? 1 : s === "juta" || s === "jt" ? 1_000_000 : 1_000;

  let value: number;
  if (/^\d+$/.test(text)) value = Number(text);
  // "2.750jt" berarti 2,75 juta, sedangkan "10.000" dan "1.500rb" memakai pemisah ribuan.
  else if (hasThousandsSeparator && multiplier !== 1_000_000) value = Number(text.replace(/[.,]/g, ""));
  else if (multiplier === 1 && /^\d{1,3}(\.\d{3})+,\d{2}$/.test(text)) value = Number(text.slice(0, -3).replaceAll(".", ""));
  else if (multiplier !== 1 && /^\d+[.,]\d+$/.test(text)) value = Number(text.replace(",", "."));
  else return null;

  return Math.round(value * multiplier);
}

/** Semua nominal yang tertulis di teks, termasuk gabungan seperti "2 juta 750 ribu". */
export function extractAmounts(text: string): number[] {
  const result: number[] = [];
  let previousAmount: { value: number; end: number } | null = null;
  for (const m of text.matchAll(AMOUNT_PATTERN)) {
    const value = toNumber(m[1]!, m[2]);
    if (value === null) continue;
    result.push(value);
    const isMillion = /^(juta|jt)$/i.test(m[2] ?? "");
    const isAdjacent = previousAmount && text.slice(previousAmount.end, m.index).trim() === "";
    if (previousAmount && isAdjacent && value < 1_000_000) result.push(previousAmount.value + value);
    previousAmount = isMillion ? { value, end: m.index + m[0].length } : null;
  }
  return result;
}

export interface AmountMatch {
  value: number;
  start: number;
  end: number;
  /** Jelas berupa uang: memakai Rp, satuan, pemisah ribuan, atau angka polos mulai dari seribu. */
  isClear: boolean;
}

const MONEY_PATTERN = /(?<![\p{L}\d.,/-])(rp\.?\s*)?(\d[\d.,]*)(?:\s*(ribu|rebu|rb|k|juta|jt))?(?![\p{L}\d/])/giu;

/** Nominal beserta posisinya di teks. "2 juta 750 ribu" dihitung sebagai satu nominal. */
export function findAmounts(text: string): AmountMatch[] {
  const result: (AmountMatch & { isMillion: boolean })[] = [];
  for (const m of text.matchAll(MONEY_PATTERN)) {
    const numberText = m[2]!.replace(/[.,]+$/, "");
    const value = toNumber(numberText, m[3]);
    if (value === null) continue;
    const start = m.index;
    const end = m[3] ? start + m[0].length : start + (m[1]?.length ?? 0) + numberText.length;
    const previous = result.at(-1);
    if (previous?.isMillion && value < 1_000_000 && m[3] && text.slice(previous.end, start).trim() === "") {
      Object.assign(previous, { value: previous.value + value, end, isMillion: false });
      continue;
    }
    const isPlainNumber = /^\d+$/.test(numberText) && !m[3] && !m[1];
    // Angka polos seperti tahun (2027) dan nomor telepon bukan nominal.
    const isPlausible = !isPlainNumber || (value >= 1_000 && !/^20[2-3]\d$/.test(numberText) && !numberText.startsWith("0") && numberText.length <= 9);
    result.push({ value, start, end, isClear: isPlausible && value >= MIN_AMOUNT, isMillion: /^(juta|jt)$/i.test(m[3] ?? "") });
  }
  return result.map(({ isMillion: _, ...n }) => n);
}

/** Nominal tunggal dari balasan pengguna, misalnya "25rb". */
export function parseAmount(text: string): number | null {
  const amounts = extractAmounts(text);
  const [a, b, combined] = amounts;
  const value = amounts.length === 1 ? a! : amounts.length === 3 && a! >= 1_000_000 && combined === a! + b! ? combined : null;
  return value !== null && value >= MIN_AMOUNT ? value : null;
}

export const formatRupiah = (n: number) => `${n < 0 ? "-" : ""}Rp${Math.abs(n).toLocaleString("id-ID")}`;
