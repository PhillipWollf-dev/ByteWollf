import {
  ArrowLeftRight,
  ChartColumn,
  HandCoins,
  House,
  Landmark,
  LayoutDashboard,
  Repeat,
  Settings,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  title: string;
  href: string;
  icon: LucideIcon;
};

/** Single source of truth for the main navigation (sidebar + page titles). */
export const mainNav: NavItem[] = [
  { title: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { title: "Accounts", href: "/accounts", icon: Landmark },
  { title: "Transactions", href: "/transactions", icon: ArrowLeftRight },
  { title: "Recurring", href: "/recurring", icon: Repeat },
  { title: "Loans & Debt", href: "/loans", icon: HandCoins },
  { title: "Affordability", href: "/affordability", icon: House },
  { title: "Reports", href: "/reports", icon: ChartColumn },
];

export const secondaryNav: NavItem[] = [{ title: "Settings", href: "/settings", icon: Settings }];
