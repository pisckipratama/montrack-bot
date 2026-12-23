export type TransactionType = "pengeluaran" | "pemasukan" | "tabungan";
export type FundSource = "bulanan" | "tabungan";

export interface Category {
  name: string;
  type: TransactionType;
  group: string;
  notes: string;
  keywords: string[];
  /** Rekening yang dipakai bila pesan tidak menyebutkannya; boleh kosong. */
  account: string;
}

export interface Account {
  name: string;
  keywords: string[];
}

export interface BudgetItem {
  category: string;
  amount: number;
  effectiveFrom: string;
  /** Nama pos di dalam kategori, misalnya "netflix"; boleh kosong. */
  item: string;
  account: string;
  recipient: string;
  pocket: string;
  /** Tanggal terakhir pos ini ditandai sudah ditransfer, atau null. */
  transfer: string | null;
  /** Nomor baris di tab Anggaran. */
  rowNumber: number;
}

/** Satu catatan nilai aset pada satu tanggal. Catatan terbaru untuk nama dan lokasi yang sama yang berlaku. */
export interface Asset {
  id: string;
  date: string;
  category: string;
  name: string;
  location: string;
  value: number;
  notes: string;
  recordedBy: string;
  createdAt: number;
}

export interface Transaction {
  id: string;
  date: string;
  type: TransactionType;
  amount: number;
  category: string;
  description: string;
  fundSource: FundSource;
  /** Asal uang untuk pengeluaran, atau tempat uangnya masuk untuk pemasukan dan tabungan. Kosong bila belum diisi. */
  account: string;
  recordedBy: string;
  source: "teks" | "struk";
  createdAt: number;
}

export interface TransactionChanges {
  date?: string;
  amount?: number;
  category?: Category;
  account?: string;
}

export interface Storage {
  getCategories(): Promise<Category[]>;
  /** Tanggal gajian (YYYY-MM-DD) dari tab Gajian. */
  getPaydays(): Promise<string[]>;
  /** Baris yang tidak bisa dibaca (misalnya nominal berupa teks) dihitung, bukan dibuang diam-diam. */
  getAll(): Promise<{ transactions: Transaction[]; invalidRows: number[] }>;
  findTransaction(id: string): Promise<Transaction | null>;
  existsByPrefix(idPrefix: string): Promise<boolean>;
  addTransactions(transactions: Transaction[]): Promise<void>;
  updateTransaction(id: string, changes: TransactionChanges): Promise<Transaction | null>;
  deleteTransaction(id: string): Promise<boolean>;
  getAccounts(): Promise<Account[]>;
  getBudgetItems(): Promise<BudgetItem[]>;
  /** false bila kategori punya beberapa pos, sehingga harus diubah di sheet. */
  setBudget(category: string, amount: number, period: { start: string; end: string }): Promise<boolean>;
  /** false bila baris itu sudah berubah sejak daftarnya ditampilkan. */
  markTransferred(budgetItem: BudgetItem, date: string | null): Promise<boolean>;
  getAssets(): Promise<Asset[]>;
  /** false bila catatan dengan id itu sudah ada. */
  addAssets(assets: Asset[]): Promise<boolean>;
  deleteAsset(id: string): Promise<boolean>;
}
