/**
 * Unit tests for recurring detection (no database, no Plaid).
 * Builds fake transaction histories and checks what the detector finds.
 *
 * Run:  npm run test:recurring
 */
import {
  detectRecurring,
  isStillActive,
  merchantKey,
  nextOccurrence,
  occurrence,
  type DetectionTransaction,
} from "@/lib/finance/recurring-detection";
import { addDays, addMonths } from "@/lib/dates";
import { upcomingPayments } from "@/lib/finance/calculations";

let failures = 0;
const check = (ok: boolean, label: string, detail?: unknown) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${!ok && detail !== undefined ? `  → ${JSON.stringify(detail)}` : ""}`);
  if (!ok) failures++;
};

const TODAY = "2026-12-13";

function tx(name: string, amount: number, date: string, extra: Partial<DetectionTransaction> = {}): DetectionTransaction {
  return {
    accountId: "checking",
    name,
    merchantName: name,
    amount,
    date,
    category: amount > 0 ? "INCOME" : "ENTERTAINMENT",
    flow: amount > 0 ? "INCOME" : "EXPENSE",
    isPending: false,
    ...extra,
  };
}

/** `count` payments, each `step(i)` from the start date. */
function series(name: string, amount: number | ((i: number) => number), dates: string[], extra?: Partial<DetectionTransaction>) {
  return dates.map((d, i) => tx(name, typeof amount === "number" ? amount : amount(i), d, extra));
}
const monthly = (start: string, count: number) => Array.from({ length: count }, (_, i) => addMonths(start, i));
const everyDays = (start: string, days: number, count: number) => Array.from({ length: count }, (_, i) => addDays(start, i * days));

// ── Date helpers ──────────────────────────────────────────────────────
check(occurrence("2026-01-31", "MONTHLY", 1) === "2026-02-28", "Jan 31 + 1 month = Feb 28");
check(occurrence("2026-01-31", "MONTHLY", 2) === "2026-03-31", "monthly dates don't drift to the 28th");
check(occurrence("2026-03-01", "SEMI_MONTHLY", 1) === "2026-03-16", "semi-monthly: 1st → 16th");
check(occurrence("2026-03-16", "SEMI_MONTHLY", 1) === "2026-04-01", "semi-monthly: 16th → next 1st");
check(nextOccurrence("2026-01-15", "MONTHLY", TODAY) === "2026-12-15", "next occurrence rolls forward to today or later");
check(nextOccurrence("2027-02-01", "MONTHLY", TODAY) === "2027-02-01", "a future date is kept as is");
check(isStillActive("2026-11-13", "MONTHLY", TODAY), "monthly bill paid a month ago is active");
check(!isStillActive("2026-09-13", "MONTHLY", TODAY), "monthly bill not paid for 3 months is stopped");
check(!isStillActive("2026-11-20", "WEEKLY", TODAY), "weekly item silent for 3+ weeks is stopped");
check(merchantKey({ name: "NETFLIX.COM 866-579-7172", merchantName: null }) === "netflix com", "merchant key drops numbers");
check(merchantKey({ name: "x", merchantName: "Netflix" }) === "netflix", "merchant key prefers the clean merchant name");

// ── Detection ─────────────────────────────────────────────────────────
const history: DetectionTransaction[] = [
  // Monthly subscription with a price increase halfway through.
  ...series("Netflix", (i) => (i < 6 ? -15.49 : -17.99), monthly("2025-12-13", 13)),
  // Bi-weekly paycheck, varying slightly.
  ...series("Acme Corp Payroll", (i) => 2000 + (i % 3) * 25, everyDays("2026-06-05", 14, 14)),
  // Semi-monthly rent-like payment on the 1st and 15th.
  ...series(
    "Landlord",
    -800,
    monthly("2026-06-01", 7).flatMap((d) => [d, d.slice(0, 8) + "15"]),
  ),
  // Utility bill: monthly, amount varies with the season.
  ...series("City Power", (i) => -[80, 95, 120, 140, 110, 90, 85][i]!, monthly("2026-05-20", 7)),
  // Annual subscription, paid twice.
  ...series("Domain Renewal", -12, ["2024-12-01", "2025-12-02"]),
  // Weekly gym class, stopped in October.
  ...series("Yoga Studio", -20, everyDays("2026-07-01", 7, 12)),
  // Irregular shopping at the same store — not recurring.
  ...series("Target", (i) => -[23.5, 88.1, 12, 140.75, 41][i]!, ["2026-08-02", "2026-08-19", "2026-09-30", "2026-10-04", "2026-11-22"]),
  // Same merchant, same amount, but random dates — not recurring.
  ...series("Coffee Shop", -4.5, ["2026-11-01", "2026-11-03", "2026-11-04", "2026-11-12", "2026-11-28"]),
  // Two subscriptions from one merchant, charged on the same day.
  ...series("Apple", -2.99, monthly("2026-07-13", 6)),
  ...series("Apple", -16.99, monthly("2026-07-13", 6)),
  // Credit card payments are transfers: never bills.
  ...series("Card Payment", -500, monthly("2026-06-10", 7), { flow: "TRANSFER", category: "LOAN_PAYMENTS" }),
  // Pending charge must be ignored (and isn't enough on its own).
  tx("Netflix", -17.99, "2026-12-14", { isPending: true }),
];

const found = detectRecurring(history, TODAY);
const byName = (name: string) => found.filter((s) => s.name === name);
const one = (name: string) => byName(name)[0];

const netflix = one("Netflix");
check(netflix?.frequency === "MONTHLY", "monthly subscription detected", netflix?.frequency);
check(netflix?.averageAmount === 17.99 && netflix.lastAmount === 17.99, "amount follows the latest price", netflix);
check(netflix?.nextDate === "2027-01-13", "next Netflix date predicted", netflix?.nextDate);
check(netflix?.transactionCount === 13, "pending charge ignored", netflix?.transactionCount);
check(netflix?.isActive === true && netflix.isIncome === false, "active expense");

const pay = one("Acme Corp Payroll");
check(pay?.frequency === "BIWEEKLY" && pay.isIncome, "bi-weekly paycheck detected as income", pay?.frequency);

const rent = one("Landlord");
check(rent?.frequency === "SEMI_MONTHLY", "1st-and-15th payment detected as semi-monthly", rent?.frequency);

check(one("City Power")?.frequency === "MONTHLY", "utility with varying amount detected");
check(one("Domain Renewal")?.frequency === "ANNUALLY", "annual payment detected from two years");
check(one("Domain Renewal")?.nextDate === "2026-12-02" && one("Domain Renewal")?.isActive === true, "annual renewal is due (late, still active)");

const yoga = one("Yoga Studio");
check(yoga?.frequency === "WEEKLY" && yoga.isActive === false, "weekly item that stopped is inactive", yoga);

check(byName("Target").length === 0, "irregular shopping is not recurring");
check(byName("Coffee Shop").length === 0, "same amount on random days is not recurring");
check(byName("Card Payment").length === 0, "transfers are never recurring bills");

const apple = byName("Apple").map((s) => s.averageAmount).sort((a, b) => a - b);
check(apple.length === 2 && apple[0] === 2.99 && apple[1] === 16.99, "two subscriptions from one merchant split apart", apple);
check(new Set(found.map((s) => s.key)).size === found.length, "every stream has a unique key");

// A store you visit often: some purchases cost about the same and fall a month or a year
// apart by chance. These are the purchases that used to show up as a yearly IKEA bill.
const ikea = [
  ["2025-11-03", 85.35], ["2026-03-26", 22.46], ["2026-04-05", 125.18], ["2026-04-12", 39.61], ["2026-04-25", 59.93], ["2026-05-19", 112.87], ["2026-05-28", 30.34], ["2026-08-04", 53.89], ["2026-08-13", 24.89], ["2026-09-27", 55.41], ["2026-11-04", 93.71],
].map(([d, a]) => tx("IKEA", -(a as number), d as string));
check(detectRecurring(ikea, TODAY).length === 0, "similar purchases a year apart at a regular store are not a bill", detectRecurring(ikea, TODAY));

const membership = detectRecurring([...ikea, ...series("IKEA", -199, ["2025-06-10", "2026-06-10"])], TODAY);
check(membership.length === 1 && membership[0]!.frequency === "ANNUALLY" && membership[0]!.averageAmount === 199, "a fixed yearly fee at that same store is still found", membership);

const monthlyRise = detectRecurring([...ikea, ...series("IKEA", (i) => (i < 4 ? -9.99 : -10.99), monthly("2026-05-07", 8))], TODAY);
check(monthlyRise.length === 1 && monthlyRise[0]!.frequency === "MONTHLY", "so is a subscription whose price went up", monthlyRise);

const hourly = everyDays("2026-06-05", 14, 14);
const hourlyPay = detectRecurring([...series("Diner Payroll", (i) => 900 + ((i * 37) % 90), hourly), tx("Diner Payroll", 250, hourly[13]!)], TODAY);
check(hourlyPay.length === 1 && hourlyPay[0]!.frequency === "BIWEEKLY", "varying paychecks survive a bonus paid on the same day", hourlyPay);

// Doubles in summer and winter, so its amounts are too far apart to count as one price.
const electric = detectRecurring(
  series("Duke Energy", (i) => -[91.22, 132.86, 141.75, 137.73, 81.85, 89.59, 84.01, 136.74, 142.04, 88.39, 83.5, 97.41, 94.41][i]!, monthly("2025-05-26", 13)),
  "2026-06-15",
);
check(electric.length > 0 && electric.every((s) => s.frequency === "MONTHLY"), "a monthly bill with big seasonal swings is still found", electric);

// Stable keys: scanning again (with a new month of data) updates, not duplicates.
const later = detectRecurring([...history, tx("Netflix", -17.99, "2027-01-13")], "2027-01-14");
check(later.find((s) => s.name === "Netflix")?.key === netflix?.key, "the same subscription keeps its key on the next scan");

// Different accounts → different streams.
const twoAccounts = detectRecurring(
  [...series("Spotify", -11.99, monthly("2026-06-01", 6)), ...series("Spotify", -11.99, monthly("2026-06-01", 6), { accountId: "card" })],
  TODAY,
);
check(twoAccounts.length === 2, "same merchant on two accounts gives two streams");

// Older payments without a merchant name still join the named ones.
const mixed = detectRecurring(
  [
    ...series("OPENAI *CHATGPT SUBSCR", -20, monthly("2026-06-13", 5), { merchantName: null }),
    ...series("OPENAI *CHATGPT SUBSCR", -20, ["2026-11-13", "2026-12-13"], { merchantName: "OpenAI" }),
  ],
  TODAY,
);
check(mixed.length === 1 && mixed[0]!.name === "OpenAI" && mixed[0]!.transactionCount === 7, "payments with and without a merchant name form one item", mixed.map((m) => [m.name, m.transactionCount]));

// "Coming up" covers today through the same day next month.
const bill = (id: string, nextDate: string) =>
  ({ id, name: id, accountId: null, category: "OTHER", isIncome: false, averageAmount: 10, frequency: "MONTHLY", lastDate: null, nextDate, isActive: true }) as const;
const soon = upcomingPayments([bill("a", "2027-01-13"), bill("b", "2027-01-14"), bill("c", TODAY), bill("d", "2026-12-12")], TODAY).map((p) => p.id);
check(soon.join() === "c,a", "upcoming: a bill due exactly one month out is included; later or past ones aren't", soon);

console.log(failures ? `\n${failures} FAILED` : "\nAll recurring detection tests passed.");
if (failures) process.exitCode = 1;
