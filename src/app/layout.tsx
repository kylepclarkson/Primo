import type { Metadata } from "next";
import { Instrument_Sans } from "next/font/google";
import "./globals.css";

/**
 * The one interface typeface. next/font downloads it at build time and serves
 * it from the app's own origin, with fallback metrics so nothing shifts on load.
 * It has tabular figures, for numbers that hold still while they change.
 */
const instrumentSans = Instrument_Sans({
  // latin-ext too, so names like "Źródło" don't switch fonts mid-word.
  subsets: ["latin", "latin-ext"],
  variable: "--font-instrument-sans",
});

export const metadata: Metadata = {
  title: "Primo",
  description:
    "Draw primitive SVG shapes, animate them with CSS keyframes, and export plain .svg + .css.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${instrumentSans.variable} h-full antialiased`}>
      <body className="h-full">{children}</body>
    </html>
  );
}
