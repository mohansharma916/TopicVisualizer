import { Analytics } from "@vercel/analytics/next";
import type { Metadata } from "next";
import { Gabarito, Geist_Mono } from "next/font/google";
import { Header } from "@/components/shell/header";
import { motionCssVars } from "@/lib/motion";
import { siteName, siteUrl } from "@/lib/site";
import "./globals.css";

const sans = Gabarito({ variable: "--font-sans", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  metadataBase: siteUrl,
  title: { default: `${siteName}: Learn Algorithms and System Design Visually`, template: `%s | ${siteName}` },
  openGraph: { siteName, type: "website" },
  twitter: { card: "summary_large_image" },
  description:
    "Free animated lessons that show how algorithms and large systems work. Go one step at a time, forwards or back, and try each one on your own numbers.",
};

// Runs before first paint so a saved theme never flashes. No saved theme means the system setting applies.
const themeScript = `try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${sans.variable} ${mono.variable}`}
      style={motionCssVars as React.CSSProperties}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <Header />
        {children}
        {process.env.VERCEL && <Analytics />}
      </body>
    </html>
  );
}
