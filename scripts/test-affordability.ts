/**
 * Unit tests for take-home income and the home and car affordability math
 * (no database, no Plaid).
 *
 * Run:  npm run test:affordability
 */
import {
  calculateAffordability,
  maxCarPriceForPayment,
  maxHomePriceForPayment,
  monthlyPayment,
  parseAffordabilityInput,
  type AffordabilityInput,
} from "@/lib/finance/affordability";
import { STATE_MARKETS } from "@/lib/finance/home-market-data";
import { summarizeIncome } from "@/lib/finance/income";
import type { Transaction } from "@/lib/finance/types";

let failures = 0;
const check = (ok: boolean, label: string, detail?: unknown) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${!ok && detail !== undefined ? `  → ${JSON.stringify(detail)}` : ""}`);
  if (!ok) failures++;
};
const near = (a: number, b: number, tolerance = 0.01) => Math.abs(a - b) <= tolerance;

// ── Take-home income ──────────────────────────────────────────────────
let seq = 0;
const tx = (date: string, amount: number, flow: Transaction["flow"] = "INCOME", name = "Payroll", merchantName: string | null = name): Transaction => ({
  id: `t${++seq}`, accountId: "a", name, merchantName, amount, date, category: flow, flow, isPending: false,
});
const today = "2026-12-16";
const ok = (r: ReturnType<typeof summarizeIncome>) => (r.status === "ok" ? r.income : null);

const year = ok(
  summarizeIncome(
    [
      tx("2025-12-16", 9_999), // one day too old
      tx("2025-12-17", 1_000), // first day counted
      tx("2026-06-15", 22_000),
      tx("2026-12-16", 1_000), // today counts
      tx("2026-12-17", 9_999), // not yet
      tx("2026-06-16", 5_000, "TRANSFER"), // moving your own money
      tx("2026-06-17", 80, "EXPENSE"), // a refund
      tx("2026-06-18", -900, "EXPENSE"),
    ],
    today,
    "2024-12-20",
  ),
);
check(year?.total === 24_000, "counts income from exactly the last 12 months; no transfers, refunds or spending", year);
check(year?.monthly === 2_000 && year.isFullYear && year.start === "2025-12-17", "a full year is averaged over 12 months", year);

// History starts Sep 17: 91 days ≈ 3 months, so $9,000 is $3,000 a month, not $750.
const partial = ok(summarizeIncome([tx("2026-10-01", 4_500), tx("2026-11-01", 4_500)], today, "2026-09-17"));
check(partial !== null && near(partial.monthly, 9_000 / (91 / (365 / 12))) && !partial.isFullYear, "shorter history is averaged over the time it covers", partial);
check(partial?.start === "2026-09-17", "…and says when it starts");

check(summarizeIncome([], today, null).status === "no-history", "no transactions at all");
check(summarizeIncome([tx("2026-12-01", 2_000)], today, "2026-11-18").status === "short-history", "29 days of history is too little");
check(summarizeIncome([tx("2026-12-01", 2_000)], today, "2026-11-17").status === "ok", "30 days is enough");
check(summarizeIncome([tx("2026-12-01", -50, "EXPENSE")], today, "2025-01-01").status === "no-income", "spending but no income");

const sources = ok(
  summarizeIncome(
    [
      tx("2026-03-01", 500, "INCOME", "ACME PAYROLL 0301 *1111", null),
      tx("2026-04-01", 500, "INCOME", "ACME PAYROLL 0401 *2222", null),
      tx("2026-04-02", 900, "INCOME", "Tax refund"),
      tx("2026-04-03", 30, "INCOME", "Interest"),
      tx("2026-04-04", 20, "INCOME", "Gift"),
      tx("2026-04-05", 10, "INCOME", "Survey"),
    ],
    today,
    "2024-12-20",
  ),
)?.sources;
check(sources?.map((s) => s.amount).join() === "1000,900,30,30" && sources[3]?.name === "Other", "sources: same payer grouped despite changing codes, the tail is Other", sources);

// ── Loan payment ──────────────────────────────────────────────────────
// $10,000 at 6% for 60 months → $193.33 a month (textbook value).
check(near(monthlyPayment(10_000, 6, 60), 193.33, 0.005), "loan payment matches the textbook value");
check(near(monthlyPayment(12_000, 0, 48), 250), "0% loan is principal ÷ months");

// ── Price solvers ─────────────────────────────────────────────────────
const homeCost = (price: number, down: number) =>
  monthlyPayment(Math.max(0, price - down), 6.8, 360) + (price * (0.012 + 0.006)) / 12;
for (const down of [0, 40_000, 900_000]) {
  check(near(homeCost(maxHomePriceForPayment(2_000, down, 6.8, 30, 0.012), down), 2_000), `home with $${down} down costs exactly the budget`);
}
// $2,000 a month covers 1.8% a year of tax and insurance on $1,333,333: the most a cash buyer can carry.
check(near(maxHomePriceForPayment(2_000, 2_000_000, 6.8, 30, 0.012), 1_333_333.33), "with enough cash, tax and insurance still limit the price");
check(maxHomePriceForPayment(0, 50_000, 6.8, 30, 0.012) === 0, "no room for housing gives a home price of 0");
check(near(maxCarPriceForPayment(400, 5_000, 7.5, 48) - 5_000, maxCarPriceForPayment(400, 0, 7.5, 48)), "each car down payment dollar adds a dollar to the price");
check(maxCarPriceForPayment(0, 5_000, 7.5, 48) === 5_000, "nothing left for a loan: the price is the down payment");

// ── Full calculation ─────────────────────────────────────────────────
const base: AffordabilityInput = { state: "Texas", homeDownPayment: 0, carDownPayment: 0, annualMiles: 12_000, otherMonthlyDebts: 0 };
const monthly = 85_000 / 12;
const r = calculateAffordability(base, monthly);
check(near(r.home.maxHousingPayment, monthly * 0.28) && r.home.limitedBy === "housing-ratio", "no debts: the 28% housing limit applies", r.home);
check(near(r.home.scenarios[3]!.total, r.home.maxHousingPayment), "the max home costs exactly the housing budget", r.home.scenarios[3]);
check(near(r.car.scenarios[3]!.total, r.car.maxTransportBudget), "the max car costs exactly the 10% budget", r.car.scenarios[3]);

// The original Claude-FinApp, with the same income, rates and terms. Its 20% down on its maximum
// prices ($281,374.37 and $20,377.61) is $56,274.87 and $4,075.52, so those inputs must give
// the same maximums back.
const original = calculateAffordability({ ...base, homeDownPayment: 281_374.37 * 0.2, carDownPayment: 20_377.61 * 0.2 }, monthly);
check(near(original.home.maxPrice, 281_374.37, 0.05), "max home matches the original calculator", original.home.maxPrice);
check(near(original.car.maxPrice, 20_377.61, 0.05), "max car matches the original calculator", original.car.maxPrice);

const bigDown = calculateAffordability({ ...base, homeDownPayment: 250_000, carDownPayment: 10_000 }, monthly);
check(bigDown.home.scenarios[0]!.loan === 0 && bigDown.home.scenarios[0]!.principalAndInterest === 0, "a down payment above the price means no loan, never a negative one", bigDown.home.scenarios[0]);
check(bigDown.home.maxPrice > r.home.maxPrice && bigDown.car.maxPrice > r.car.maxPrice, "bigger down payments raise both maximums");

check(STATE_MARKETS.length === 51 && new Set(STATE_MARKETS.map((s) => s.abbr)).size === 51, "50 states and D.C., no duplicates");
check(
  STATE_MARKETS.every((s) => calculateAffordability({ ...base, state: s.name, homeDownPayment: 30_000 }, monthly).home.scenarios[3]!.fit === "fits"),
  "the maximum always counts as fitting, in every state",
);

// ── Other debts ───────────────────────────────────────────────────────
const heavyDebt = calculateAffordability({ ...base, otherMonthlyDebts: 2_000 }, monthly);
check(heavyDebt.home.limitedBy === "total-debt-ratio" && near(heavyDebt.home.maxHousingPayment, monthly * 0.36 - 2_000), "large debts: housing gets 36% of income minus the debts", heavyDebt.home);
const impossible = calculateAffordability({ ...base, homeDownPayment: 50_000, otherMonthlyDebts: 5_000 }, monthly);
check(impossible.home.maxPrice === 0 && impossible.home.scenarios.length === 3, "debts above the 36% limit leave no housing budget and no max option");
check(near(impossible.combined.total, impossible.combined.home + impossible.combined.car + 5_000), "combined = moderate home + moderate car + other debts");
check(calculateAffordability({ ...base, otherMonthlyDebts: 6_000 }, monthly).combined.remaining < 0, "a shortfall is shown as negative, not hidden as 0");

// ── Car running costs ─────────────────────────────────────────────────
const lowIncome = calculateAffordability({ ...base, carDownPayment: 8_000 }, 2_500);
check(lowIncome.car.maxPrice === 0 && lowIncome.car.scenarios.length === 3, "running costs above the 10% budget: no car fits, even one paid in cash", lowIncome.car);

// ── Input validation ─────────────────────────────────────────────────
const errorsFor = (change: Record<string, unknown>) => {
  const parsed = parseAffordabilityInput({ ...base, ...change });
  return parsed.ok ? {} : parsed.errors;
};
check(parseAffordabilityInput(base).ok, "accepts a valid input");
check(errorsFor({ state: "Atlantis" }).state === "Choose a state.", "rejects an unknown state");
check(errorsFor({ homeDownPayment: -1 }).homeDownPayment === "Enter an amount from $0 to $10,000,000.", "a negative down payment gets a readable message");
check(errorsFor({ otherMonthlyDebts: Number.NaN }).otherMonthlyDebts === "Enter an amount from $0 to $1,000,000.", "unreadable debts are an error, never silently 0");
check(Object.keys(errorsFor({ carDownPayment: -1, annualMiles: -1 })).sort().join() === "annualMiles,carDownPayment", "every bad field gets its own error");

console.log(failures === 0 ? "\nAll affordability tests passed." : `\n${failures} affordability test(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
