/**
 * Unit tests for the debt payoff math (no database, no Plaid).
 *
 * Run:  npm run test:payoff
 */
import { estimateCardMinimum, payoffEstimate, planPayoff, type PayoffDebt } from "@/lib/finance/payoff";

let failures = 0;
const check = (ok: boolean, label: string, detail?: unknown) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${!ok && detail !== undefined ? `  → ${JSON.stringify(detail)}` : ""}`);
  if (!ok) failures++;
};
const near = (a: number, b: number, tolerance = 1) => Math.abs(a - b) <= tolerance;

// ── One loan ──────────────────────────────────────────────────────────
// Textbook example: $10,000 at 6% for 60 months → payment $193.33,
// total interest ≈ $1,599.68.
const car = payoffEstimate({ balance: 10_000, rate: 6, payment: 193.33 });
check(car.months === 60, "standard 5-year loan pays off in 60 months", car);
check(near(car.totalInterest, 1599.68, 1), "standard 5-year loan interest matches the textbook", car);

const noInterest = payoffEstimate({ balance: 1200, rate: 0, payment: 100 });
check(noInterest.months === 12 && noInterest.totalInterest === 0, "0% loan: balance ÷ payment months, no interest");

const faster = payoffEstimate({ balance: 10_000, rate: 6, payment: 193.33 }, 100);
check(faster.months !== null && faster.months < 60 && faster.totalInterest < car.totalInterest, "extra $100/mo pays off sooner and saves interest", faster);

const stuck = payoffEstimate({ balance: 25_000, rate: 5.25, payment: 25 });
check(stuck.months === null, "payment below the monthly interest never pays off");
check(planPayoff([{ id: "s", name: "s", balance: 25_000, rate: 5.25, payment: 25 }]).notCoveringInterest[0] === "s", "…and is flagged");

check(planPayoff([]).months === 0, "no debts: already debt-free");
check(planPayoff([{ id: "z", name: "z", balance: 0, rate: 20, payment: 25 }]).months === 0, "zero balances are ignored");

// ── Several debts ─────────────────────────────────────────────────────
const debts: PayoffDebt[] = [
  { id: "card", name: "Credit card", balance: 5_000, rate: 24.99, payment: 150 },
  { id: "store", name: "Store card", balance: 800, rate: 15, payment: 40 },
  { id: "car", name: "Car loan", balance: 12_000, rate: 5.5, payment: 300 },
];

const minimums = planPayoff(debts, { rollover: false });
const avalanche = planPayoff(debts, { extra: 200, strategy: "avalanche" });
const snowball = planPayoff(debts, { extra: 200, strategy: "snowball" });

check(minimums.months !== null && minimums.payoffOrder.length === 3, "minimum payments only: everything paid eventually", minimums.months);
check(avalanche.months! < minimums.months!, "extra payments finish sooner", { avalanche: avalanche.months, minimums: minimums.months });
check(avalanche.totalInterest < minimums.totalInterest, "extra payments save interest");
check(avalanche.totalInterest <= snowball.totalInterest, "avalanche never costs more interest than snowball", {
  avalanche: avalanche.totalInterest,
  snowball: snowball.totalInterest,
});
check(snowball.payoffOrder[0]!.id === "store", "snowball pays the smallest balance first", snowball.payoffOrder);
check(avalanche.payoffOrder.findIndex((d) => d.id === "card") < avalanche.payoffOrder.findIndex((d) => d.id === "car"), "avalanche clears the highest rate before the lowest", avalanche.payoffOrder);

// Rollover alone (no extra) already helps: freed-up payments go to the next debt.
const rolloverOnly = planPayoff(debts, { extra: 0 });
check(rolloverOnly.months! <= minimums.months! && rolloverOnly.totalInterest <= minimums.totalInterest, "rolling over paid-off payments helps even without extra");

// A debt that can't cover its interest alone can still be cleared with help.
const rescued = planPayoff(
  [
    { id: "stuck", name: "Stuck", balance: 25_000, rate: 5.25, payment: 25 },
    { id: "small", name: "Small", balance: 500, rate: 10, payment: 100 },
  ],
  { extra: 300 },
);
check(rescued.months !== null && rescued.notCoveringInterest.includes("stuck"), "extra payments rescue a debt whose minimum doesn't cover interest", rescued);

// ── Card minimum estimate ─────────────────────────────────────────────
check(estimateCardMinimum(1000, 24) === 30, "card minimum: interest (20) + 1% (10) = 30");
check(estimateCardMinimum(500, 12) === 25, "card minimum: at least $25");
check(estimateCardMinimum(10, 12) === 10, "card minimum: never more than the balance");
check(estimateCardMinimum(-50, 12) === 0, "card minimum: nothing owed, nothing due");

console.log(failures ? `\n${failures} FAILED` : "\nAll payoff tests passed.");
if (failures) process.exitCode = 1;
