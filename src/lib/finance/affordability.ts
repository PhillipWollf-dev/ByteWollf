/**
 * Home and car affordability (pure, no database, no Plaid).
 *
 * Income is take-home pay: what actually reached the user's accounts over the last 12 months.
 * The rules (first built in the standalone Claude-FinApp calculator):
 *  - Home: housing costs (principal, interest, property tax, insurance) are at most 28% of
 *    monthly income, and housing plus other debts at most 36%.
 *  - Car: the 20/4/10 idea. All car costs (loan, insurance, gas, registration) are at most
 *    10% of monthly income.
 *
 * Lenders apply these percentages to income before tax. Using take-home pay is deliberately
 * more cautious.
 */
import { z } from "zod";
import { getStateMarket } from "@/lib/finance/home-market-data";

/** Front-end ratio: housing costs as a share of monthly income. */
export const HOUSING_RATIO_LIMIT = 0.28;
/** Back-end ratio: all monthly debts as a share of monthly income. */
export const TOTAL_DEBT_RATIO_LIMIT = 0.36;
/** Transport budget as a share of monthly income (the "10" in 20/4/10). */
export const CAR_BUDGET_SHARE = 0.1;
/** Above the budget but still shown as a stretch rather than over. */
export const CAR_STRETCH_SHARE = 0.15;
/** Homeowners insurance, as a share of the home price per year. */
export const HOME_INSURANCE_RATE = 0.006;
/** Registration, as a share of income per year. */
export const REGISTRATION_SHARE_OF_INCOME = 0.002;
/** Gas: $3.50 a gallon at 28 miles per gallon. */
export const GAS_PRICE_PER_GALLON = 3.5;
export const MILES_PER_GALLON = 28;

/** Loan terms assumed for everyone. Typical values, not live rates; update them here. */
export const MORTGAGE_RATE_PCT = 6.8;
export const MORTGAGE_YEARS = 30;
export const CAR_RATE_PCT = 7.5;
export const CAR_LOAN_MONTHS = 48;
/** National average prices, for comparison only (from the original calculator, unsourced). */
export const AVERAGE_NEW_CAR_PRICE = 48_000;
export const AVERAGE_USED_CAR_PRICE = 28_000;
/** Below this down payment, lenders usually add private mortgage insurance (not modelled). */
export const PMI_DOWN_PAYMENT_PCT = 20;

/** A number from `min` to `max`, with one readable message for anything else. */
const numberBetween = (min: number, max: number, message: string) =>
  z.number({ error: message }).min(min, message).max(max, message);

export const affordabilityInputSchema = z.object({
  state: z.string().refine((name) => getStateMarket(name) !== undefined, "Choose a state."),
  homeDownPayment: numberBetween(0, 10_000_000, "Enter an amount from $0 to $10,000,000."),
  carDownPayment: numberBetween(0, 1_000_000, "Enter an amount from $0 to $1,000,000."),
  annualMiles: numberBetween(0, 200_000, "Enter miles from 0 to 200,000."),
  otherMonthlyDebts: numberBetween(0, 1_000_000, "Enter an amount from $0 to $1,000,000."),
});

export type AffordabilityInput = z.infer<typeof affordabilityInputSchema>;
export type AffordabilityErrors = Partial<Record<keyof AffordabilityInput, string>>;

/** Check raw form values. Returns the clean input, or one readable error per bad field. */
export function parseAffordabilityInput(
  raw: unknown,
): { ok: true; data: AffordabilityInput } | { ok: false; errors: AffordabilityErrors } {
  const result = affordabilityInputSchema.safeParse(raw);
  if (result.success) return { ok: true, data: result.data };
  const errors: AffordabilityErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0] as keyof AffordabilityInput;
    errors[field] ??= issue.message;
  }
  return { ok: false, errors };
}

/**
 * Monthly payment per $1 borrowed for a fixed-rate loan.
 * A 0% loan is just principal ÷ months.
 */
export function paymentPerDollar(annualRatePct: number, months: number): number {
  if (annualRatePct === 0) return 1 / months;
  const r = annualRatePct / 100 / 12;
  return (r * Math.pow(1 + r, months)) / (Math.pow(1 + r, months) - 1);
}

export function monthlyPayment(principal: number, annualRatePct: number, months: number): number {
  return principal * paymentPerDollar(annualRatePct, months);
}

/**
 * Largest home price whose monthly housing cost (principal, interest, property tax and
 * insurance) fits in `maxMonthly`, with `downPayment` dollars paid up front.
 */
export function maxHomePriceForPayment(
  maxMonthly: number,
  downPayment: number,
  ratePct: number,
  termYears: number,
  propertyTaxRate: number,
): number {
  if (maxMonthly <= 0) return 0;
  const upkeepPerDollar = (propertyTaxRate + HOME_INSURANCE_RATE) / 12;
  // Paid in full: there's no loan, so only tax and insurance limit the price.
  const cashPrice = maxMonthly / upkeepPerDollar;
  if (cashPrice <= downPayment) return cashPrice;
  // Otherwise solve (price - down) × loan cost + price × upkeep = maxMonthly.
  const loanPerDollar = paymentPerDollar(ratePct, termYears * 12);
  return (maxMonthly + downPayment * loanPerDollar) / (loanPerDollar + upkeepPerDollar);
}

/** Largest car price: the down payment plus the biggest loan whose payment fits in `maxPayment`. */
export function maxCarPriceForPayment(maxPayment: number, downPayment: number, ratePct: number, termMonths: number): number {
  return downPayment + Math.max(0, maxPayment) / paymentPerDollar(ratePct, termMonths);
}

/**
 * How a scenario compares with the rules.
 *  - Home: "fits" = within both the 28% and 36% limits; "stretch" = housing is over 28% but
 *    housing plus other debts is still within 36%; "over" = past 36%.
 *  - Car: "fits" = up to 10% of income, "stretch" = up to 15%, "over" = more.
 */
export type Fit = "fits" | "stretch" | "over";

export type HomeScenario = {
  label: string;
  price: number;
  loan: number;
  principalAndInterest: number;
  propertyTax: number;
  insurance: number;
  total: number;
  /** Total housing cost as a share of monthly income. */
  shareOfIncome: number;
  fit: Fit;
};

export type CarScenario = {
  label: string;
  price: number;
  loan: number;
  payment: number;
  insurance: number;
  gas: number;
  registration: number;
  total: number;
  /** Total transport cost as a share of monthly income. */
  shareOfIncome: number;
  fit: Fit;
};

export type AffordabilityResult = {
  monthlyIncome: number;
  home: {
    /** Monthly housing budget: the lower of the 28% and 36% limits. */
    maxHousingPayment: number;
    /** Which limit set the budget. */
    limitedBy: "housing-ratio" | "total-debt-ratio";
    /** Highest home price that fits the budget. */
    maxPrice: number;
    scenarios: HomeScenario[];
  };
  car: {
    maxTransportBudget: number;
    monthlyInsurance: number;
    monthlyGas: number;
    monthlyRegistration: number;
    /** Loan payment left after insurance, gas and registration. */
    maxPayment: number;
    /** 0 when insurance, gas and registration alone are over the budget. */
    maxPrice: number;
    scenarios: CarScenario[];
  };
  /** The moderate home and the moderate car together, on top of other debts. */
  combined: {
    home: number;
    car: number;
    otherDebts: number;
    total: number;
    shareOfIncome: number;
    /** Income left over. Negative when the costs exceed it. */
    remaining: number;
  };
};

/** Costs solved to land exactly on a limit can miss it by a rounding error. */
const within = (amount: number, limit: number) => amount <= limit + 0.005;

/** Pure calculation. Input must already be validated (see parseAffordabilityInput). */
export function calculateAffordability(input: AffordabilityInput, monthly: number): AffordabilityResult {
  const market = getStateMarket(input.state);
  if (!market) throw new Error(`Unknown state: ${input.state}`);

  const yearly = monthly * 12;

  // Home
  const housingRatioBudget = monthly * HOUSING_RATIO_LIMIT;
  const debtRatioBudget = Math.max(0, monthly * TOTAL_DEBT_RATIO_LIMIT - input.otherMonthlyDebts);
  const maxHousingPayment = Math.min(housingRatioBudget, debtRatioBudget);
  const homeCost = (price: number) => {
    const loan = Math.max(0, price - input.homeDownPayment);
    const principalAndInterest = monthlyPayment(loan, MORTGAGE_RATE_PCT, MORTGAGE_YEARS * 12);
    const propertyTax = (price * market.propertyTaxRate) / 12;
    const insurance = (price * HOME_INSURANCE_RATE) / 12;
    const total = principalAndInterest + propertyTax + insurance;
    return { loan, principalAndInterest, propertyTax, insurance, total };
  };
  const homeScenario = (label: string, price: number): HomeScenario => {
    const cost = homeCost(price);
    return {
      label,
      price,
      ...cost,
      shareOfIncome: cost.total / monthly,
      fit: within(cost.total, maxHousingPayment)
        ? "fits"
        : within(cost.total + input.otherMonthlyDebts, monthly * TOTAL_DEBT_RATIO_LIMIT)
          ? "stretch"
          : "over",
    };
  };
  const maxHomePrice = maxHomePriceForPayment(
    maxHousingPayment,
    input.homeDownPayment,
    MORTGAGE_RATE_PCT,
    MORTGAGE_YEARS,
    market.propertyTaxRate,
  );

  // Car
  const maxTransportBudget = monthly * CAR_BUDGET_SHARE;
  const monthlyGas = (input.annualMiles / 12) * (GAS_PRICE_PER_GALLON / MILES_PER_GALLON);
  const monthlyRegistration = monthly * REGISTRATION_SHARE_OF_INCOME;
  const leftForLoan = maxTransportBudget - market.avgAutoInsurance - monthlyGas - monthlyRegistration;
  const maxPayment = Math.max(0, leftForLoan);
  // If running costs alone break the budget, even a car bought with cash doesn't fit.
  const maxCarPrice = leftForLoan < 0 ? 0 : maxCarPriceForPayment(maxPayment, input.carDownPayment, CAR_RATE_PCT, CAR_LOAN_MONTHS);
  const carScenario = (label: string, price: number): CarScenario => {
    const loan = Math.max(0, price - input.carDownPayment);
    const payment = monthlyPayment(loan, CAR_RATE_PCT, CAR_LOAN_MONTHS);
    const total = payment + market.avgAutoInsurance + monthlyGas + monthlyRegistration;
    return {
      label,
      price,
      loan,
      payment,
      insurance: market.avgAutoInsurance,
      gas: monthlyGas,
      registration: monthlyRegistration,
      total,
      shareOfIncome: total / monthly,
      fit: within(total, maxTransportBudget) ? "fits" : within(total, monthly * CAR_STRETCH_SHARE) ? "stretch" : "over",
    };
  };

  const moderateHome = homeScenario("Moderate (3.5× income)", yearly * 3.5);
  const moderateCar = carScenario("Moderate (15% of income)", yearly * 0.15);
  const combinedTotal = moderateHome.total + moderateCar.total + input.otherMonthlyDebts;

  return {
    monthlyIncome: monthly,
    home: {
      maxHousingPayment,
      limitedBy: debtRatioBudget < housingRatioBudget ? "total-debt-ratio" : "housing-ratio",
      maxPrice: maxHomePrice,
      scenarios: [
        homeScenario("Conservative (2.5× income)", yearly * 2.5),
        moderateHome,
        homeScenario("Aggressive (4.5× income)", yearly * 4.5),
        // With no budget left there is no "max" option to show.
        ...(maxHomePrice > 0 ? [homeScenario("Max (28% / 36% rule)", maxHomePrice)] : []),
      ],
    },
    car: {
      maxTransportBudget,
      monthlyInsurance: market.avgAutoInsurance,
      monthlyGas,
      monthlyRegistration,
      maxPayment,
      maxPrice: maxCarPrice,
      scenarios: [
        carScenario("Conservative (10% of income)", yearly * 0.1),
        moderateCar,
        carScenario("Aggressive (20% of income)", yearly * 0.2),
        ...(maxCarPrice > 0 ? [carScenario("Max (10% of income rule)", maxCarPrice)] : []),
      ],
    },
    combined: {
      home: moderateHome.total,
      car: moderateCar.total,
      otherDebts: input.otherMonthlyDebts,
      total: combinedTotal,
      shareOfIncome: combinedTotal / monthly,
      remaining: monthly - combinedTotal,
    },
  };
}
