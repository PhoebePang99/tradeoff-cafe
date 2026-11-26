import type { Metadata } from "next";
import { Geist } from "next/font/google";
import "./globals.css";

// The font is the only Next-specific piece; everything under src/sim,
// src/scene and src/components reads it through a CSS variable with system
// fallbacks.
const sans = Geist({ variable: "--font-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "tradeoff. Café operations",
  description: "A digital twin of a Surry Hills café. Try a roster, price or opening-hours change and see what it does to revenue, profit and wait times before you make it for real.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={sans.variable}>
      <body>{children}</body>
    </html>
  );
}
