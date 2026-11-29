import type { Metadata } from "next";
import { Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const jakartaSans = Plus_Jakarta_Sans({
  variable: "--font-z-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-z-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "DealDesk by Z360 — Deep Agent Scoping & Margin Harness",
  description:
    "Autonomous LangGraph Deep Agent harness for live prospect research, deterministic pricing, guardrail enforcement, and human-in-the-loop approval.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${jakartaSans.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-[var(--surface-page-tint)] text-[var(--z-ink-900)] font-sans antialiased selection:bg-[var(--z-blue-200)] selection:text-[var(--z-blue-900)]">
        {children}
      </body>
    </html>
  );
}
