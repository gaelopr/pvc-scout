import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { AppShell } from "@/components/app/app-shell";
import { ServiceWorkerRegister } from "@/components/app/sw-register";
import { ToastProvider } from "@/components/ui/toast";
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

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#0d7a72" },
    { media: "(prefers-color-scheme: dark)", color: "#0a625c" },
  ],
};

export const metadata: Metadata = {
  title: {
    default: "PVC Scout — ventricular ectopic burden from one ECG lead",
    template: "%s · PVC Scout",
  },
  description:
    "Detect ventricular ectopic beats and estimate PVC burden from a single-lead ECG, with the held-out evaluation alongside every number.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "PVC Scout",
  },
  icons: [
    { url: "/logo-mark.png", type: "image/png", sizes: "192x192" },
    { url: "/logo-mark.png", type: "image/png", sizes: "512x512" },
    { url: "/logo-mark.png", rel: "apple-touch-icon" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <ToastProvider>
          <AppShell>{children}</AppShell>
        </ToastProvider>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
