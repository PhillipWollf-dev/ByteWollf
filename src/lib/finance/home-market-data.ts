/**
 * Rough per-state housing and auto-cost figures for the affordability calculator.
 *
 * These values were carried over from the standalone Claude-FinApp calculator. They are
 * approximations with no cited source, so check them against current data before relying on
 * them. Update them here: no migration is needed.
 */
export type StateMarket = {
  name: string;
  abbr: string;
  /** Typical home price, in USD. */
  medianHomePrice: number;
  /** Annual property tax as a share of the home price (0.012 = 1.2%). */
  propertyTaxRate: number;
  /** Average full-coverage auto insurance, in USD per month. */
  avgAutoInsurance: number;
};

export const STATE_MARKETS: readonly StateMarket[] = [
  { name: "Alabama", abbr: "AL", medianHomePrice: 208_000, propertyTaxRate: 0.004, avgAutoInsurance: 130 },
  { name: "Alaska", abbr: "AK", medianHomePrice: 335_000, propertyTaxRate: 0.011, avgAutoInsurance: 110 },
  { name: "Arizona", abbr: "AZ", medianHomePrice: 415_000, propertyTaxRate: 0.006, avgAutoInsurance: 140 },
  { name: "Arkansas", abbr: "AR", medianHomePrice: 197_000, propertyTaxRate: 0.006, avgAutoInsurance: 125 },
  { name: "California", abbr: "CA", medianHomePrice: 785_000, propertyTaxRate: 0.007, avgAutoInsurance: 165 },
  { name: "Colorado", abbr: "CO", medianHomePrice: 535_000, propertyTaxRate: 0.005, avgAutoInsurance: 160 },
  { name: "Connecticut", abbr: "CT", medianHomePrice: 380_000, propertyTaxRate: 0.019, avgAutoInsurance: 145 },
  { name: "Delaware", abbr: "DE", medianHomePrice: 350_000, propertyTaxRate: 0.006, avgAutoInsurance: 150 },
  { name: "Florida", abbr: "FL", medianHomePrice: 410_000, propertyTaxRate: 0.009, avgAutoInsurance: 200 },
  { name: "Georgia", abbr: "GA", medianHomePrice: 330_000, propertyTaxRate: 0.009, avgAutoInsurance: 165 },
  { name: "Hawaii", abbr: "HI", medianHomePrice: 850_000, propertyTaxRate: 0.003, avgAutoInsurance: 90 },
  { name: "Idaho", abbr: "ID", medianHomePrice: 430_000, propertyTaxRate: 0.006, avgAutoInsurance: 85 },
  { name: "Illinois", abbr: "IL", medianHomePrice: 285_000, propertyTaxRate: 0.021, avgAutoInsurance: 135 },
  { name: "Indiana", abbr: "IN", medianHomePrice: 245_000, propertyTaxRate: 0.009, avgAutoInsurance: 100 },
  { name: "Iowa", abbr: "IA", medianHomePrice: 218_000, propertyTaxRate: 0.015, avgAutoInsurance: 95 },
  { name: "Kansas", abbr: "KS", medianHomePrice: 226_000, propertyTaxRate: 0.013, avgAutoInsurance: 130 },
  { name: "Kentucky", abbr: "KY", medianHomePrice: 210_000, propertyTaxRate: 0.009, avgAutoInsurance: 165 },
  { name: "Louisiana", abbr: "LA", medianHomePrice: 215_000, propertyTaxRate: 0.005, avgAutoInsurance: 215 },
  { name: "Maine", abbr: "ME", medianHomePrice: 360_000, propertyTaxRate: 0.011, avgAutoInsurance: 80 },
  { name: "Maryland", abbr: "MD", medianHomePrice: 415_000, propertyTaxRate: 0.011, avgAutoInsurance: 160 },
  { name: "Massachusetts", abbr: "MA", medianHomePrice: 580_000, propertyTaxRate: 0.012, avgAutoInsurance: 120 },
  { name: "Michigan", abbr: "MI", medianHomePrice: 250_000, propertyTaxRate: 0.015, avgAutoInsurance: 220 },
  { name: "Minnesota", abbr: "MN", medianHomePrice: 335_000, propertyTaxRate: 0.011, avgAutoInsurance: 120 },
  { name: "Mississippi", abbr: "MS", medianHomePrice: 175_000, propertyTaxRate: 0.007, avgAutoInsurance: 140 },
  { name: "Missouri", abbr: "MO", medianHomePrice: 240_000, propertyTaxRate: 0.01, avgAutoInsurance: 130 },
  { name: "Montana", abbr: "MT", medianHomePrice: 450_000, propertyTaxRate: 0.007, avgAutoInsurance: 130 },
  { name: "Nebraska", abbr: "NE", medianHomePrice: 255_000, propertyTaxRate: 0.015, avgAutoInsurance: 120 },
  { name: "Nevada", abbr: "NV", medianHomePrice: 430_000, propertyTaxRate: 0.006, avgAutoInsurance: 175 },
  { name: "New Hampshire", abbr: "NH", medianHomePrice: 445_000, propertyTaxRate: 0.019, avgAutoInsurance: 90 },
  { name: "New Jersey", abbr: "NJ", medianHomePrice: 490_000, propertyTaxRate: 0.023, avgAutoInsurance: 170 },
  { name: "New Mexico", abbr: "NM", medianHomePrice: 315_000, propertyTaxRate: 0.006, avgAutoInsurance: 130 },
  { name: "New York", abbr: "NY", medianHomePrice: 450_000, propertyTaxRate: 0.016, avgAutoInsurance: 185 },
  { name: "North Carolina", abbr: "NC", medianHomePrice: 335_000, propertyTaxRate: 0.008, avgAutoInsurance: 105 },
  { name: "North Dakota", abbr: "ND", medianHomePrice: 255_000, propertyTaxRate: 0.009, avgAutoInsurance: 100 },
  { name: "Ohio", abbr: "OH", medianHomePrice: 235_000, propertyTaxRate: 0.015, avgAutoInsurance: 95 },
  { name: "Oklahoma", abbr: "OK", medianHomePrice: 215_000, propertyTaxRate: 0.009, avgAutoInsurance: 155 },
  { name: "Oregon", abbr: "OR", medianHomePrice: 480_000, propertyTaxRate: 0.009, avgAutoInsurance: 120 },
  { name: "Pennsylvania", abbr: "PA", medianHomePrice: 270_000, propertyTaxRate: 0.016, avgAutoInsurance: 135 },
  { name: "Rhode Island", abbr: "RI", medianHomePrice: 430_000, propertyTaxRate: 0.014, avgAutoInsurance: 175 },
  { name: "South Carolina", abbr: "SC", medianHomePrice: 310_000, propertyTaxRate: 0.005, avgAutoInsurance: 145 },
  { name: "South Dakota", abbr: "SD", medianHomePrice: 295_000, propertyTaxRate: 0.012, avgAutoInsurance: 115 },
  { name: "Tennessee", abbr: "TN", medianHomePrice: 320_000, propertyTaxRate: 0.006, avgAutoInsurance: 130 },
  { name: "Texas", abbr: "TX", medianHomePrice: 305_000, propertyTaxRate: 0.016, avgAutoInsurance: 175 },
  { name: "Utah", abbr: "UT", medianHomePrice: 510_000, propertyTaxRate: 0.006, avgAutoInsurance: 130 },
  { name: "Vermont", abbr: "VT", medianHomePrice: 385_000, propertyTaxRate: 0.018, avgAutoInsurance: 85 },
  { name: "Virginia", abbr: "VA", medianHomePrice: 390_000, propertyTaxRate: 0.008, avgAutoInsurance: 115 },
  { name: "Washington", abbr: "WA", medianHomePrice: 570_000, propertyTaxRate: 0.009, avgAutoInsurance: 135 },
  { name: "West Virginia", abbr: "WV", medianHomePrice: 155_000, propertyTaxRate: 0.006, avgAutoInsurance: 130 },
  { name: "Wisconsin", abbr: "WI", medianHomePrice: 290_000, propertyTaxRate: 0.015, avgAutoInsurance: 100 },
  { name: "Wyoming", abbr: "WY", medianHomePrice: 335_000, propertyTaxRate: 0.006, avgAutoInsurance: 115 },
  { name: "Washington D.C.", abbr: "DC", medianHomePrice: 625_000, propertyTaxRate: 0.008, avgAutoInsurance: 170 },
];

export function getStateMarket(name: string): StateMarket | undefined {
  return STATE_MARKETS.find((state) => state.name === name);
}
