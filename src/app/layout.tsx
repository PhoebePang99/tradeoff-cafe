import type { Metadata } from "next";
import { Bitter, DM_Mono, DM_Sans } from "next/font/google";
import "./globals.css";

// Fonts are the only Next-specific piece; everything under src/sim and
// src/components reads them through CSS variables with system fallbacks.
const display = Bitter({ variable: "--font-display", subsets: ["latin"], weight: ["500", "800"] });
const sans = DM_Sans({ variable: "--font-sans", subsets: ["latin"] });
const mono = DM_Mono({ variable: "--font-mono", subsets: ["latin"], weight: ["400", "500"] });

export const metadata: Metadata = {
  title: "Tradeoff Cafe Live",
  description: "Watch a Surry Hills cafe run through a trading day, change the conditions, and see what it does to the numbers an owner cares about.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
