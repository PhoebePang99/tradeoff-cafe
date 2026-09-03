import type { Metadata } from "next";
import { Roboto_Slab, DM_Sans, DM_Mono } from "next/font/google";
import "./globals.css";

const displaySlab = Roboto_Slab({
  variable: "--font-display-slab",
  subsets: ["latin"],
  weight: ["500", "800"],
});

const bodySans = DM_Sans({
  variable: "--font-body-sans",
  subsets: ["latin"],
  weight: ["400", "500", "700"],
});

const monoDm = DM_Mono({
  variable: "--font-mono-dm",
  subsets: ["latin"],
  weight: ["400", "500"],
});

export const metadata: Metadata = {
  title: "Tradeoff Café",
  description:
    "Scenario simulator for Australian café owners: test prices, rosters, hours and prep levels against your current trading week before you change anything for real.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en-AU"
      className={`${displaySlab.variable} ${bodySans.variable} ${monoDm.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
