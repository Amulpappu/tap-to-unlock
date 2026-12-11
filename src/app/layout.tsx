import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Orbitron } from "next/font/google";
import "./globals.css";

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

const orbitron = Orbitron({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800", "900"],
  variable: "--font-orbitron",
  display: "swap",
});

export const metadata: Metadata = {
  title: "MERRY CHRISTMAS // Tap-to-Unlock — Rathinam Cyber Security",
  description:
    "Real-time synchronized tap-to-unlock group photo reveal and Christmas class video experience for B.E. CSE (Cyber Security) - B.",
};

export const viewport: Viewport = {
  themeColor: "#0d1117",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${jetbrainsMono.variable} ${orbitron.variable}`}>
      <body className="min-h-dvh bg-[#0d1117] text-[#e6edf3] antialiased selection:bg-[#3fb950]/30 selection:text-[#e6edf3]">
        {children}
      </body>
    </html>
  );
}
