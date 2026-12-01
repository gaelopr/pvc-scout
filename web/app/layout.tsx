import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const mono = JetBrains_Mono({
  variable: "--font-mono-num",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "PVC Scout — ventricular ectopic burden from one ECG lead",
  description:
    "Detect ventricular ectopic beats and estimate PVC burden from a single-lead ECG, with the held-out evaluation alongside every number.",
  icons: [{ url: "/logo.svg", type: "image/svg+xml" }],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
