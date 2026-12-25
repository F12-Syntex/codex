import { FONT_FACE_CSS } from "./reader/lib/constants";
import type { Metadata } from "next";
import { Geist_Mono, Literata, Wix_Madefor_Display, Wix_Madefor_Text } from "next/font/google";
import { MotionConfig } from "motion/react";
import "./globals.css";

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

/** Titles, big numbers and buttons: feeds `--font-display` (globals.css). */
const wixDisplay = Wix_Madefor_Display({
  variable: "--font-wix-display",
  subsets: ["latin"],
  display: "swap",
});

/** Everything else in the interface: feeds `--font-ui`. */
const wixText = Wix_Madefor_Text({
  variable: "--font-wix-text",
  subsets: ["latin"],
  style: ["normal", "italic"],
  display: "swap",
});

/** Words from a book, wherever they are shown: feeds `--font-book`. */
const literata = Literata({
  variable: "--font-literata",
  subsets: ["latin"],
  axes: ["opsz"],
  style: ["normal", "italic"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Codex",
  description: "Codex — read, listen and remember your books",
  icons: { icon: "/codex-logo.svg" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Theme attributes (data-accent / data-appearance / data-cursor), the
  // custom accent and color-scheme are set on <html> at runtime by each window, so portals inherit them.
  return (
    <html
      lang="en"
      className={`${geistMono.variable} ${wixDisplay.variable} ${wixText.variable} ${literata.variable}`}
    >
      <body className="bg-canvas font-sans text-base text-label antialiased select-none">
        {/* Reading typefaces (one registry: @shared/reader-fonts). */}
        <style dangerouslySetInnerHTML={{ __html: FONT_FACE_CSS }} />
        {/* Every window: motion (incl. exits and portaled overlays) honours
            prefers-reduced-motion, not just components that check it. */}
        <MotionConfig reducedMotion="user">
          <div className="flex h-screen flex-col overflow-hidden">
            {children}
          </div>
        </MotionConfig>
      </body>
    </html>
  );
}
