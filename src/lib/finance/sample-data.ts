/**
 * SAMPLE DATA — used until Plaid is connected (Phase 3+).
 *
 * Generates ~13 months of realistic, deterministic transactions relative
 * to "today", so the dashboard always looks current. A seeded random
 * number generator means the same date always produces the same data
 * (no flicker between reloads).
 *
 * Recurring bills and paychecks are generated from the same definitions
 * that feed the Recurring list, so the two always agree.
 */
import { addDays, addMonths, dayOfWeek, daysBetween, endOfMonth, startOfMonth } from "@/lib/dates";
import type {
  Account,
  Loan,
  RecurringFrequency,
  RecurringItem,
  Transaction,
  TransactionFlow,
} from "@/lib/finance/types";

export const SAMPLE_ACCOUNTS: Account[] = [
  {
    id: "acc_checking",
    name: "Total Checking",
    institutionName: "Chase",
    mask: "4821",
    type: "DEPOSITORY",
    subtype: "checking",
    currentBalance: 6842.17,
    availableBalance: 6710.42,
    creditLimit: null,
    currency: "USD",
  },
  {
    id: "acc_savings",
    name: "High-Yield Savings",
    institutionName: "Ally Bank",
    mask: "1093",
    type: "DEPOSITORY",
    subtype: "savings",
    currentBalance: 18250.0,
    availableBalance: 18250.0,
    creditLimit: null,
    currency: "USD",
  },
  {
    id: "acc_sapphire",
    name: "Sapphire Preferred",
    institutionName: "Chase",
    mask: "7710",
    type: "CREDIT",
    subtype: "credit card",
    currentBalance: 1284.56,
    availableBalance: 10715.44,
    creditLimit: 12000,
    currency: "USD",
  },
  {
    id: "acc_discover",
    name: "Discover it Cash Back",
    institutionName: "Discover",
    mask: "3307",
    type: "CREDIT",
    subtype: "credit card",
    currentBalance: 432.18,
    availableBalance: 6067.82,
    creditLimit: 6500,
    currency: "USD",
  },
  {
    id: "acc_auto",
    name: "Auto Loan",
    institutionName: "Toyota Financial Services",
    mask: "9932",
    type: "LOAN",
    subtype: "auto",
    currentBalance: 16480.25,
    availableBalance: null,
    creditLimit: null,
    currency: "USD",
  },
];

// ── Seeded random numbers ──────────────────────────────────────────────

/** mulberry32: tiny, fast, deterministic PRNG. Returns floats in [0, 1). */
function createRandom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// ── Recurring definitions ──────────────────────────────────────────────

type Schedule = { kind: "monthly"; day: number } | { kind: "biweekly"; anchor: string };

interface RecurringDef {
  id: string;
  name: string;
  accountId: string;
  category: string;
  flow: TransactionFlow;
  frequency: RecurringFrequency;
  schedule: Schedule;
  /** Positive magnitude; may vary slightly per occurrence. */
  amount: (rand: () => number, date: string) => number;
  /** Shown in the Recurring list (card payments/transfers are not). */
  listed: boolean;
  counterpart?: { accountId: string; name: string };
}

const fixed = (n: number) => () => n;

const RECURRING_DEFS: RecurringDef[] = [
  { id: "rec_pay", name: "Acme Corp Payroll", accountId: "acc_checking", category: "INCOME", flow: "INCOME", frequency: "BIWEEKLY", schedule: { kind: "biweekly", anchor: "2025-01-03" }, amount: fixed(2450), listed: true },
  { id: "rec_rent", name: "Maple Court Apartments", accountId: "acc_checking", category: "RENT_AND_UTILITIES", flow: "EXPENSE", frequency: "MONTHLY", schedule: { kind: "monthly", day: 1 }, amount: fixed(1650), listed: true },
  { id: "rec_car", name: "Toyota Financial Services", accountId: "acc_checking", category: "LOAN_PAYMENTS", flow: "EXPENSE", frequency: "MONTHLY", schedule: { kind: "monthly", day: 15 }, amount: fixed(412.38), listed: true },
  { id: "rec_insurance", name: "GEICO Auto Insurance", accountId: "acc_sapphire", category: "GENERAL_SERVICES", flow: "EXPENSE", frequency: "MONTHLY", schedule: { kind: "monthly", day: 22 }, amount: fixed(138.42), listed: true },
  { id: "rec_phone", name: "Verizon Wireless", accountId: "acc_sapphire", category: "RENT_AND_UTILITIES", flow: "EXPENSE", frequency: "MONTHLY", schedule: { kind: "monthly", day: 18 }, amount: fixed(72.15), listed: true },
  { id: "rec_internet", name: "Xfinity Internet", accountId: "acc_discover", category: "RENT_AND_UTILITIES", flow: "EXPENSE", frequency: "MONTHLY", schedule: { kind: "monthly", day: 9 }, amount: fixed(69.99), listed: true },
  {
    id: "rec_electric",
    name: "Duke Energy",
    accountId: "acc_checking",
    category: "RENT_AND_UTILITIES",
    flow: "EXPENSE",
    frequency: "MONTHLY",
    schedule: { kind: "monthly", day: 26 },
    // Higher in summer and winter.
    amount: (rand, date) => {
      const month = Number(date.slice(5, 7));
      const seasonal = [6, 7, 8, 12, 1].includes(month) ? 45 : 0;
      return round2(78 + seasonal + rand() * 22);
    },
    listed: true,
  },
  { id: "rec_netflix", name: "Netflix", accountId: "acc_discover", category: "ENTERTAINMENT", flow: "EXPENSE", frequency: "MONTHLY", schedule: { kind: "monthly", day: 5 }, amount: fixed(15.49), listed: true },
  { id: "rec_spotify", name: "Spotify", accountId: "acc_discover", category: "ENTERTAINMENT", flow: "EXPENSE", frequency: "MONTHLY", schedule: { kind: "monthly", day: 12 }, amount: fixed(11.99), listed: true },
  { id: "rec_gym", name: "Planet Fitness", accountId: "acc_sapphire", category: "PERSONAL_CARE", flow: "EXPENSE", frequency: "MONTHLY", schedule: { kind: "monthly", day: 17 }, amount: fixed(24.99), listed: true },
  { id: "rec_savings", name: "Transfer to Ally Savings", accountId: "acc_checking", category: "TRANSFER_OUT", flow: "TRANSFER", frequency: "MONTHLY", schedule: { kind: "monthly", day: 2 }, amount: fixed(500), listed: false, counterpart: { accountId: "acc_savings", name: "Transfer from Chase Checking" } },
  { id: "rec_pay_sapphire", name: "Payment to Chase Sapphire", accountId: "acc_checking", category: "LOAN_PAYMENTS", flow: "TRANSFER", frequency: "MONTHLY", schedule: { kind: "monthly", day: 20 }, amount: (rand) => round2(1100 + rand() * 500), listed: false, counterpart: { accountId: "acc_sapphire", name: "Payment received — thank you" } },
  { id: "rec_pay_discover", name: "Payment to Discover", accountId: "acc_checking", category: "LOAN_PAYMENTS", flow: "TRANSFER", frequency: "MONTHLY", schedule: { kind: "monthly", day: 24 }, amount: (rand) => round2(280 + rand() * 180), listed: false, counterpart: { accountId: "acc_discover", name: "Internet payment — thank you" } },
];

/** All occurrence dates of a schedule within [from, to]. */
function occurrences(schedule: Schedule, from: string, to: string): string[] {
  const dates: string[] = [];
  if (schedule.kind === "monthly") {
    for (let month = startOfMonth(from); month <= to; month = addMonths(month, 1)) {
      const lastDay = Number(endOfMonth(month).slice(8, 10));
      const date = `${month.slice(0, 8)}${String(Math.min(schedule.day, lastDay)).padStart(2, "0")}`;
      if (date >= from && date <= to) dates.push(date);
    }
  } else {
    const offset = ((daysBetween(schedule.anchor, from) % 14) + 14) % 14;
    for (let date = addDays(from, offset === 0 ? 0 : 14 - offset); date <= to; date = addDays(date, 14)) {
      dates.push(date);
    }
  }
  return dates;
}

function nextOccurrence(schedule: Schedule, after: string): string {
  return occurrences(schedule, addDays(after, 1), addDays(after, 45))[0]!;
}

// ── Discretionary spending ─────────────────────────────────────────────

interface SpendDef {
  merchants: string[];
  category: string;
  accounts: string[];
  perWeek: number;
  min: number;
  max: number;
}

const SPEND_DEFS: SpendDef[] = [
  { merchants: ["Trader Joe's", "Kroger", "Whole Foods Market"], category: "FOOD_AND_DRINK", accounts: ["acc_sapphire", "acc_checking"], perWeek: 1.4, min: 38, max: 125 },
  { merchants: ["Chipotle", "Starbucks", "Sweetgreen", "Local Taqueria", "Panera Bread"], category: "FOOD_AND_DRINK", accounts: ["acc_sapphire", "acc_discover"], perWeek: 2.6, min: 6, max: 42 },
  { merchants: ["Shell", "Chevron", "Costco Gas"], category: "TRANSPORTATION", accounts: ["acc_discover"], perWeek: 1, min: 34, max: 58 },
  { merchants: ["Amazon", "Target", "Best Buy", "IKEA"], category: "GENERAL_MERCHANDISE", accounts: ["acc_sapphire", "acc_discover"], perWeek: 0.9, min: 12, max: 130 },
  { merchants: ["AMC Theatres", "Steam", "Ticketmaster"], category: "ENTERTAINMENT", accounts: ["acc_discover"], perWeek: 0.35, min: 14, max: 95 },
  { merchants: ["Uber", "Lyft", "City Parking"], category: "TRANSPORTATION", accounts: ["acc_sapphire"], perWeek: 0.6, min: 8, max: 36 },
  { merchants: ["CVS Pharmacy", "Walgreens"], category: "MEDICAL", accounts: ["acc_checking"], perWeek: 0.3, min: 9, max: 60 },
  { merchants: ["Great Clips", "Sephora"], category: "PERSONAL_CARE", accounts: ["acc_sapphire"], perWeek: 0.25, min: 22, max: 75 },
];

// ── Generation ─────────────────────────────────────────────────────────

export interface SampleDataset {
  accounts: Account[];
  transactions: Transaction[];
  recurring: RecurringItem[];
  loans: Loan[];
}

const cache = new Map<string, SampleDataset>();

export function getSampleDataset(today: string): SampleDataset {
  const cached = cache.get(today);
  if (cached) return cached;

  const start = addMonths(startOfMonth(today), -13);
  const transactions: Transaction[] = [];
  let seq = 0;
  const push = (t: Omit<Transaction, "id" | "isPending">) =>
    transactions.push({ ...t, id: `txn_${++seq}`, isPending: daysBetween(t.date, today) <= 1 && t.flow === "EXPENSE" });

  // Recurring occurrences
  const rand = createRandom(42);
  for (const def of RECURRING_DEFS) {
    for (const date of occurrences(def.schedule, start, today)) {
      const amount = def.amount(rand, date);
      const signed = def.flow === "INCOME" ? amount : -amount;
      push({ accountId: def.accountId, name: def.name, merchantName: def.name, amount: signed, date, category: def.category, flow: def.flow });
      if (def.counterpart) {
        push({ accountId: def.counterpart.accountId, name: def.counterpart.name, merchantName: null, amount, date, category: "TRANSFER_IN", flow: "TRANSFER" });
      }
    }
  }

  // Day-by-day discretionary spending
  const spendRand = createRandom(7);
  for (let date = start; date <= today; date = addDays(date, 1)) {
    const weekendBoost = [0, 6].includes(dayOfWeek(date)) ? 1.4 : 0.85;
    for (const def of SPEND_DEFS) {
      if (spendRand() < (def.perWeek / 7) * weekendBoost) {
        const merchant = def.merchants[Math.floor(spendRand() * def.merchants.length)]!;
        const accountId = def.accounts[Math.floor(spendRand() * def.accounts.length)]!;
        const amount = round2(def.min + spendRand() * (def.max - def.min));
        push({ accountId, name: merchant.toUpperCase(), merchantName: merchant, amount: -amount, date, category: def.category, flow: "EXPENSE" });
      }
    }
  }

  // A few one-off events make the history less uniform.
  const oneOffs: Omit<Transaction, "id" | "isPending">[] = [
    { accountId: "acc_sapphire", name: "DELTA AIR LINES", merchantName: "Delta Air Lines", amount: -486.4, date: addDays(today, -200), category: "TRAVEL", flow: "EXPENSE" },
    { accountId: "acc_sapphire", name: "MARRIOTT HOTELS", merchantName: "Marriott", amount: -612.75, date: addDays(today, -196), category: "TRAVEL", flow: "EXPENSE" },
    { accountId: "acc_checking", name: "IRS TREAS 310 TAX REF", merchantName: "IRS", amount: 1284, date: addDays(today, -240), category: "INCOME", flow: "INCOME" },
    { accountId: "acc_discover", name: "FIRESTONE COMPLETE AUTO", merchantName: "Firestone", amount: -389.12, date: addDays(today, -75), category: "TRANSPORTATION", flow: "EXPENSE" },
    { accountId: "acc_checking", name: "ACME CORP BONUS", merchantName: "Acme Corp", amount: 1500, date: addDays(today, -330), category: "INCOME", flow: "INCOME" },
    { accountId: "acc_sapphire", name: "AMAZON RETURN", merchantName: "Amazon", amount: 64.99, date: addDays(today, -12), category: "GENERAL_MERCHANDISE", flow: "EXPENSE" },
  ];
  oneOffs.filter((t) => t.date >= start).forEach(push);

  transactions.sort((a, b) => (a.date === b.date ? b.id.localeCompare(a.id) : b.date.localeCompare(a.date)));

  // Recurring list (what Plaid's /transactions/recurring/get would return)
  const recurring: RecurringItem[] = RECURRING_DEFS.filter((d) => d.listed).map((def) => {
    const past = occurrences(def.schedule, start, today);
    const amounts = transactions
      .filter((t) => t.name === def.name && t.accountId === def.accountId)
      .map((t) => Math.abs(t.amount));
    const average = round2(amounts.reduce((a, b) => a + b, 0) / Math.max(amounts.length, 1));
    return {
      id: def.id,
      name: def.name,
      accountId: def.accountId,
      category: def.category,
      isIncome: def.flow === "INCOME",
      averageAmount: average,
      frequency: def.frequency,
      lastDate: past.at(-1) ?? null,
      nextDate: nextOccurrence(def.schedule, today),
      isActive: true,
    };
  });

  const loans: Loan[] = [
    {
      id: "loan_auto",
      accountId: "acc_auto",
      name: "2023 Toyota RAV4",
      lender: "Toyota Financial Services",
      loanType: "AUTO",
      outstandingBalance: 16480.25,
      monthlyPayment: 412.38,
      interestRate: 5.49,
      nextPaymentDate: nextOccurrence({ kind: "monthly", day: 15 }, today),
    },
  ];

  const dataset = { accounts: SAMPLE_ACCOUNTS, transactions, recurring, loans };
  cache.set(today, dataset);
  return dataset;
}
