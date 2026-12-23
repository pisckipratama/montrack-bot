import { DEFAULT_PAYDAYS } from "../src/defaultPaydays.ts";
import { DEFAULT_KEYWORDS } from "../src/defaultKeywords.ts";
import { DEFAULT_CATEGORIES } from "../src/defaultCategories.ts";
import type { Asset, Category, Storage, TransactionChanges, BudgetItem, Account, TransactionType, Transaction } from "../src/model.ts";
import { DEFAULT_ACCOUNTS } from "../src/accounts.ts";

export const CATEGORIES: Category[] = DEFAULT_CATEGORIES.map(([name, type, group, , notes]) => ({
  name: name!, type: type as TransactionType, group: group!, notes: notes!, account: "", keywords: DEFAULT_KEYWORDS[name!]!.split(", "),
}));
export const ACCOUNTS: Account[] = DEFAULT_ACCOUNTS.map(([name, , , k]) => ({ name: name!, keywords: k!.split(", ").filter(Boolean) }));
export const categoryByName = (name: string) => CATEGORIES.find((k) => k.name === name)!;

export const makeTransaction = (overrides: Partial<Transaction>): Transaction => ({
  id: "1-1-1", date: "2027-01-05", type: "pengeluaran", amount: 10000, category: "Food", description: "batagor",
  fundSource: "bulanan", account: "", recordedBy: "A", source: "teks", createdAt: 0, ...overrides,
});

export const makeBudgetItem = (overrides: Partial<BudgetItem>): BudgetItem => ({
  category: "Food", amount: 1000, effectiveFrom: "2026-12-23", item: "", account: "", recipient: "", pocket: "", transfer: null, rowNumber: 2, ...overrides,
});

export class InMemoryStorage implements Storage {
  transactions: Transaction[] = [];
  failOnAdd = false;
  budgetItems: BudgetItem[] = [];
  assetList: Asset[] = [];
  async getAccounts() { return ACCOUNTS; }
  async getBudgetItems() { return this.budgetItems; }
  async setBudget(category: string, amount: number, p: { start: string }) { this.budgetItems.push(makeBudgetItem({ category, amount, effectiveFrom: p.start, rowNumber: this.budgetItems.length + 2 })); return true; }
  async markTransferred(p: BudgetItem, date: string | null) { const x = this.budgetItems.find((y) => y.rowNumber === p.rowNumber); if (!x) return false; x.transfer = date; return true; }
  async getAssets() { return [...this.assetList]; }
  async addAssets(a: Asset[]) { if (this.assetList.some((x) => x.id === a[0]!.id)) return false; this.assetList.push(...a); return true; }
  async deleteAsset(id: string) { const n = this.assetList.length; this.assetList = this.assetList.filter((a) => a.id !== id); return this.assetList.length < n; }
  async getCategories() { return CATEGORIES; }
  async getPaydays() { return DEFAULT_PAYDAYS.map(([t]) => t); }
  async getAll() { return { transactions: this.transactions, invalidRows: [] }; }
  async findTransaction(id: string) { return this.transactions.find((t) => t.id === id) ?? null; }
  async existsByPrefix(a: string) { return this.transactions.some((t) => t.id.startsWith(a)); }
  async addTransactions(t: Transaction[]) { if (this.failOnAdd) throw new Error("sheet mati"); this.transactions.push(...t); }
  async updateTransaction(id: string, p: TransactionChanges) {
    const t = await this.findTransaction(id);
    if (!t) return null;
    if (p.date) t.date = p.date;
    if (p.account !== undefined) t.account = p.account;
    if (p.amount) t.amount = p.amount;
    if (p.category) { t.category = p.category.name; t.type = p.category.type; }
    return t;
  }
  async deleteTransaction(id: string) {
    const n = this.transactions.length;
    this.transactions = this.transactions.filter((t) => t.id !== id);
    return this.transactions.length < n;
  }
}
