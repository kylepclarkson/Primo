import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Primo",
  description:
    "Draw primitive SVG shapes, animate them with CSS keyframes, and export plain .svg + .css.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="h-full">{children}</body>
    </html>
  );
}
