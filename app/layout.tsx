import { Analytics } from "@vercel/analytics/next";
import type { Metadata } from "next";
import { Gabarito, Geist_Mono } from "next/font/google";
import { Header } from "@/components/shell/header";
import { floorPlane, UNIT } from "@/lib/iso";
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
        {/* Paint for the scenes: the lines of the floor, and light around a lamp. */}
        <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
          <pattern id="floor" width={UNIT} height={UNIT} patternUnits="userSpaceOnUse" patternTransform={`matrix(${floorPlane.join(" ")} 0 0)`}>
            <path d={`M${UNIT} 0H0V${UNIT}`} fill="none" stroke="var(--grid)" strokeWidth="2" />
          </pattern>
          <radialGradient id="glow">
            <stop offset="0" stopColor="#fff0a8" stopOpacity="0.85" />
            <stop offset="0.35" stopColor="#ffd34d" stopOpacity="0.4" />
            <stop offset="1" stopColor="#ffd34d" stopOpacity="0" />
          </radialGradient>
        </svg>
        <Header />
        {children}
        {process.env.VERCEL && <Analytics />}
      </body>
    </html>
  );
}
