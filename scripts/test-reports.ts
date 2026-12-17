/**
 * Unit tests for the report calculations (no database, no Plaid).
 *
 * Run:  npm run test:reports
 */
import {
  accountChanges,
  balanceDates,
  balanceHistory,
  categoryReport,
  categoryTrend,
  monthlyCashFlow,
  recurringReport,
  resolveReportRange,
  REST_KEY,
  summarizePeriod,
} from "@/lib/finance/reports";
import { addManualDebts, summarizeBalances } from "@/lib/finance/calculations";
import type { Account, RecurringItem, Transaction } from "@/lib/finance/types";

let failures = 0;
const check = (ok: boolean, label: string, detail?: unknown) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${!ok && detail !== undefined ? `  → ${JSON.stringify(detail)}` : ""}`);
  if (!ok) failures++;
};

const today = "2026-12-13";

// ── Ranges ────────────────────────────────────────────────────────────
const r12 = resolveReportRange({}, today);
check(r12.key === "12m" && r12.months.length === 12, "default range is the last 12 months", r12);
check(r12.start === "2026-01-01" && r12.end === today, "12 months: Jan 1 → today", r12);
check(r12.previous.start === "2025-01-01" && r12.previous.end === "2025-12-13", "previous period: the same dates a year earlier", r12.previous);

const r3 = resolveReportRange({ range: "3m" }, today);
check(r3.months.join() === "2026-10-01,2026-11-01,2026-12-01", "3 months includes the current month", r3.months);
check(r3.previous.start === "2026-07-01" && r3.previous.end === "2026-09-13", "3 months: compared with Jul 1 – Sep 13", r3.previous);

const ly = resolveReportRange({ range: "last-year" }, today);
check(ly.start === "2025-01-01" && ly.end === "2025-12-31" && ly.months.length === 12, "last year is the whole previous calendar year", ly);
check(ly.previous.start === "2024-01-01" && ly.previous.end === "2024-12-31", "…compared with the whole year before", ly.previous);

const ytd = resolveReportRange({ range: "ytd" }, today);
check(ytd.months.length === 12 && ytd.start === "2026-01-01", "year to date starts Jan 1");

const bad = resolveReportRange({ range: "lol" }, today);
check(bad.key === "12m", "unknown preset falls back to the default");

const custom = resolveReportRange({ from: "2026-06", to: "2026-03" }, today);
check(custom.key === "custom" && custom.start === "2026-03-01" && custom.end === "2026-06-30", "custom range: swapped months are put in order", custom);
check(custom.label === "Mar 2026 – Jun 2026", "custom range label", custom.label);

const future = resolveReportRange({ from: "2026-11", to: "2027-05" }, today);
check(future.months.at(-1) === "2026-12-01" && future.end === today, "custom range can't end in the future", future);

const huge = resolveReportRange({ from: "2010-01", to: "2026-12" }, today);
check(huge.months.length === 36, "custom range is capped at 36 months", huge.months.length);

const junk = resolveReportRange({ from: "2026-13", to: "x" }, today);
check(junk.key === "12m", "invalid months fall back to the default");

// ── Cash flow ─────────────────────────────────────────────────────────
let id = 0;
const t = (date: string, amount: number, category: string, flow: Transaction["flow"], accountId = "chk", isPending = false): Transaction => ({
  id: `t${++id}`, accountId, name: category, merchantName: null, amount, date, category, flow, isPending,
});

const txns: Transaction[] = [
  // October: history starts mid-month
  t("2026-10-15", 3000, "INCOME", "INCOME"),
  t("2026-10-20", -1200, "RENT_AND_UTILITIES", "EXPENSE"),
  // November: a full month
  t("2026-11-01", 3000, "INCOME", "INCOME"),
  t("2026-11-02", -1200, "RENT_AND_UTILITIES", "EXPENSE"),
  t("2026-11-10", -300, "FOOD_AND_DRINK", "EXPENSE", "card"),
  t("2026-11-11", 50, "FOOD_AND_DRINK", "EXPENSE", "card"), // refund
  t("2026-11-20", -500, "TRANSFER_OUT", "TRANSFER"), // card payment
  t("2026-11-20", 500, "TRANSFER_IN", "TRANSFER", "card"),
  t("2026-11-25", -100, "ENTERTAINMENT", "EXPENSE", "card"),
  // December: to date
  t("2026-12-01", 3000, "INCOME", "INCOME"),
  t("2026-12-02", -1200, "RENT_AND_UTILITIES", "EXPENSE"),
  t("2026-12-05", -80, "FOOD_AND_DRINK", "EXPENSE", "card"),
  t("2026-12-12", -40, "TRAVEL", "EXPENSE", "card", true), // pending
];

const rows = monthlyCashFlow(txns, r3, "2026-10-15");
check(rows.map((r) => r.coverage).join() === "partial,full,partial", "coverage: history start and current month are partial", rows);
check(rows[1]!.income === 3000 && rows[1]!.spending === 1550 && rows[1]!.net === 1450, "November: transfers ignored, refund reduces spending", rows[1]);
check(rows[2]!.spending === 1320, "December counts pending spending too", rows[2]);

const summary = summarizePeriod(rows);
check(summary.income === 9000 && summary.spending === 4070, "period totals add up every month", summary);
check(summary.averageMonths === 1 && summary.averageSpending === 1550, "averages use finished months only", summary);

const noHistory = monthlyCashFlow(txns, r3, null);
check(noHistory.every((r) => r.coverage === "none") && summarizePeriod(noHistory).averageMonths === 0, "no history: no months count");

// ── Categories ────────────────────────────────────────────────────────
const cats = categoryReport(txns, r3, summary.averageMonths);
check(cats[0]!.category === "RENT_AND_UTILITIES" && cats[0]!.amount === 3600, "categories sorted largest first", cats[0]);
check(Math.abs(cats.reduce((s, c) => s + c.share, 0) - 1) < 1e-9, "category shares add up to 100%");
check(cats.find((c) => c.category === "FOOD_AND_DRINK")!.amount === 330, "refunds are netted inside a category");
check(!cats.some((c) => c.category === "TRANSFER_OUT"), "transfers are not a spending category");
check(cats[0]!.previous === 0 && cats[0]!.change === null, "no previous spending → no % change");

const trend = categoryTrend(txns, rows, cats, 2);
check(trend.series.length === 3 && trend.series[2]!.key === REST_KEY, "trend: top 2 categories + everything else", trend.series);
const nov = trend.rows[1]!;
check(nov.total === 1550 && Number(nov[REST_KEY]) === 100, "trend: November total and the rest bucket", nov);

// ── Balance history ───────────────────────────────────────────────────
const accounts: Account[] = [
  { id: "chk", name: "Checking", institutionName: "Bank", mask: "1111", type: "DEPOSITORY", subtype: "checking", currentBalance: 5000, availableBalance: null, creditLimit: null, currency: "USD" },
  { id: "card", name: "Card", institutionName: "Bank", mask: "2222", type: "CREDIT", subtype: "credit card", currentBalance: 200, availableBalance: null, creditLimit: 1000, currency: "USD" },
];
const { granularity, dates } = balanceDates(r3);
check(granularity === "week" && dates[0] === "2026-09-30" && dates.at(-1) === today, "short ranges plot weekly from the opening balance to today", dates);
check(balanceDates(r12).granularity === "month" && balanceDates(r12).dates.length === 13, "long ranges plot month ends");

const hist = balanceHistory({ accounts, transactions: txns, snapshots: [], dates: ["2026-11-30", today], today });
// Since Nov 30, checking moved +3000 −1200 = +1800 → it was 3200. Card: +80 purchase (pending ignored) → it owed 120.
check(hist[0]!.accounts.chk === 3200, "checking balance rebuilt from transactions", hist[0]);
check(hist[0]!.accounts.card === 120, "card balance: purchases raise what you owe, pending ignored", hist[0]);
check(hist[1]!.netWorth === 4800 && hist[0]!.netWorth === 3080, "net worth = assets − debts", hist);

const withSnap = balanceHistory({
  accounts, transactions: txns, dates: ["2026-11-30", "2026-12-03"], today,
  snapshots: [{ accountId: "chk", date: "2026-12-01", balance: 4000 }],
});
// From the Dec 1 snapshot: Dec 2 rent −1200 → 2800 on Dec 3. Nov 30 = 4000 − 3000 (Dec 1 income) = 1000.
check(withSnap[1]!.accounts.chk === 2800, "a saved snapshot is used forward", withSnap[1]);
check(withSnap[0]!.accounts.chk === 1000, "…and backward from the earliest snapshot", withSnap[0]);

const extra = balanceHistory({ accounts, transactions: [], snapshots: [], dates: [today], today, extraLiabilities: 1000 });
check(extra[0]!.liabilities === 1200 && extra[0]!.netWorth === 3800, "debts added by hand count as liabilities");

// The dashboard and Accounts page use this; it must agree with the reports above.
const withManual = addManualDebts(summarizeBalances(accounts), [
  { source: "MANUAL", balance: 700, isRevolving: false },
  { source: "MANUAL", balance: 300, isRevolving: true },
  { source: "PLAID", balance: 200, isRevolving: true }, // already in the account totals
]);
check(withManual.netWorth === extra[0]!.netWorth, "current net worth matches the reports when debts are added by hand", withManual);
check(withManual.loanDebt === 700 && withManual.creditCardDebt === 500, "…split into loans and cards, bank debts not counted twice", withManual);

const changes = accountChanges(accounts, hist);
check(changes[0]!.change === 1800 && changes[0]!.isImprovement, "cash going up is an improvement");
check(changes[1]!.change === 80 && !changes[1]!.isImprovement, "debt going up is not");

// ── Recurring ─────────────────────────────────────────────────────────
const item = (name: string, amount: number, frequency: RecurringItem["frequency"], isIncome = false, category = "ENTERTAINMENT"): RecurringItem => ({
  id: name, name, accountId: null, category, isIncome, averageAmount: amount, frequency, lastDate: null, nextDate: null, isActive: true,
});
const rec = recurringReport(
  [item("Rent", 1200, "MONTHLY", false, "RENT_AND_UTILITIES"), item("Netflix", 15, "MONTHLY"), item("Gym", 120, "ANNUALLY"), item("Pay", 1500, "BIWEEKLY", true, "INCOME")],
  summary,
);
check(rec.monthlyExpenses === 1225 && rec.count === 3, "recurring: annual bills count as 1/12 per month", rec);
check(rec.biggest[0]!.name === "Rent" && rec.byCategory[0]!.category === "RENT_AND_UTILITIES", "recurring: biggest first");
check(rec.shareOfSpending !== null && Math.abs(rec.shareOfSpending - 1225 / 1550) < 1e-9, "recurring share of average spending");

console.log(failures === 0 ? "\nAll report tests passed." : `\n${failures} report test(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
