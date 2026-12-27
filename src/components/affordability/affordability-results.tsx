import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AVERAGE_NEW_CAR_PRICE,
  AVERAGE_USED_CAR_PRICE,
  CAR_LOAN_MONTHS,
  CAR_RATE_PCT,
  GAS_PRICE_PER_GALLON,
  HOME_INSURANCE_RATE,
  MILES_PER_GALLON,
  MORTGAGE_RATE_PCT,
  MORTGAGE_YEARS,
  PMI_DOWN_PAYMENT_PCT,
  REGISTRATION_SHARE_OF_INCOME,
  type AffordabilityInput,
  type AffordabilityResult,
  type Fit,
} from "@/lib/finance/affordability";
import { getStateMarket } from "@/lib/finance/home-market-data";
import { formatCurrency, formatPercent, formatRate } from "@/lib/format";
import { cn } from "@/lib/utils";

const dollars = (amount: number) => formatCurrency(amount, { whole: true });

/** The detail under the headline numbers: options, the combined picture, assumptions. */
export function AffordabilityResults({ input, result }: { input: AffordabilityInput; result: AffordabilityResult }) {
  const market = getStateMarket(input.state);
  if (!market) return null;
  const { home, car, combined } = result;

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Home options</CardTitle>
          <CardDescription>
            {home.maxPrice >= market.medianHomePrice
              ? `Your maximum is above the typical ${market.name} home (${dollars(market.medianHomePrice)}).`
              : `Your maximum is below the typical ${market.name} home (${dollars(market.medianHomePrice)}).`}
            {input.homeDownPayment < (home.maxPrice * PMI_DOWN_PAYMENT_PCT) / 100 &&
              ` With less than ${PMI_DOWN_PAYMENT_PCT}% down, lenders usually add mortgage insurance, which isn’t included here.`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <OptionsTable
            columns={["Price", "Loan", "Loan payment", "Tax", "Insurance", "Total / mo"]}
            rows={home.scenarios.map((s) => ({
              ...s,
              amounts: [s.price, s.loan, s.principalAndInterest, s.propertyTax, s.insurance, s.total],
            }))}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Car options</CardTitle>
          <CardDescription>
            For comparison, the average new car is about {dollars(AVERAGE_NEW_CAR_PRICE)} and the average used car about{" "}
            {dollars(AVERAGE_USED_CAR_PRICE)}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <OptionsTable
            columns={["Price", "Loan", "Loan payment", "Insurance", "Gas", "Registration", "Total / mo"]}
            rows={car.scenarios.map((s) => ({
              ...s,
              amounts: [s.price, s.loan, s.payment, s.insurance, s.gas, s.registration, s.total],
            }))}
          />
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Home and car together</CardTitle>
            <CardDescription>The moderate home and the moderate car, on top of your other debts.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="flex flex-col gap-2 text-sm">
              <Line label="Take-home income" value={dollars(result.monthlyIncome)} />
              <Line label="Home" value={dollars(combined.home)} />
              <Line label="Car" value={dollars(combined.car)} />
              <Line label="Other debts" value={dollars(combined.otherDebts)} />
              <Line
                label="Total per month"
                value={`${dollars(combined.total)} (${formatPercent(combined.shareOfIncome)} of income)`}
                className="border-t pt-2 font-medium"
              />
              <Line
                label="Left over"
                value={dollars(combined.remaining)}
                className={cn("font-medium", combined.remaining < 0 && "text-negative")}
              />
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>How this is worked out</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm text-muted-foreground">
            <p>
              <span className="font-medium text-foreground">Income:</span> your average monthly take-home pay. Lenders usually
              apply these rules to pay before tax, so a lender may approve more than this shows.
            </p>
            <p>
              <span className="font-medium text-foreground">Home:</span> housing up to 28% of income, and housing plus other
              debts up to 36%. A new car loan isn’t counted; if you plan to finance one, add its payment to your other debts.
              Assumes a {MORTGAGE_YEARS}-year mortgage at {formatRate(MORTGAGE_RATE_PCT)}.
            </p>
            <p>
              <span className="font-medium text-foreground">Car:</span> all car costs up to 10% of income. Up to 15% is marked
              as a stretch. Assumes a {CAR_LOAN_MONTHS}-month loan at {formatRate(CAR_RATE_PCT)}.
            </p>
            <p>
              Rough {market.name} figures: property tax {formatRate(market.propertyTaxRate * 100)} a year, car insurance{" "}
              {dollars(market.avgAutoInsurance)} a month. Also assumed: home insurance {formatRate(HOME_INSURANCE_RATE * 100)} of
              the price a year, gas at {formatCurrency(GAS_PRICE_PER_GALLON)} a gallon and {MILES_PER_GALLON} mpg, registration{" "}
              {formatRate(REGISTRATION_SHARE_OF_INCOME * 100)} of income a year.
            </p>
            <p>These are estimates, not financial advice. Check real quotes before you decide.</p>
          </CardContent>
        </Card>
      </div>
    </>
  );
}

const FIT_BADGE: Record<Fit, { label: string; className: string }> = {
  fits: { label: "Fits", className: "border-income/40 text-positive" },
  stretch: { label: "Stretch", className: "text-muted-foreground" },
  over: { label: "Over", className: "border-expense/40 text-negative" },
};

type OptionRow = { label: string; amounts: number[]; shareOfIncome: number; fit: Fit };

function OptionsTable({ columns, rows }: { columns: string[]; rows: OptionRow[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Option</TableHead>
          <TableHead>Verdict</TableHead>
          {columns.map((c) => (
            <TableHead key={c} className="text-right">
              {c}
            </TableHead>
          ))}
          <TableHead className="text-right">Of income</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.label}>
            <TableCell className="min-w-32 font-medium whitespace-normal">{row.label}</TableCell>
            <TableCell>
              <Badge variant="outline" className={FIT_BADGE[row.fit].className}>
                {FIT_BADGE[row.fit].label}
              </Badge>
            </TableCell>
            {row.amounts.map((amount, i) => (
              <TableCell key={columns[i]} className={cn("tabular text-right", i === columns.length - 1 && "font-medium")}>
                {dollars(amount)}
              </TableCell>
            ))}
            <TableCell className="tabular text-right">{formatPercent(row.shareOfIncome)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function Line({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4", className)}>
      <dt>{label}</dt>
      <dd className="tabular text-right">{value}</dd>
    </div>
  );
}
