import type { Metadata } from "next";
import { Gabarito, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { PageViews } from "@/components/page-views";
import { Sync } from "@/components/sync";
import { Header } from "@/components/shell/header";
import { SubNav } from "@/components/shell/sub-nav";
import { floorPlane, UNIT } from "@/lib/iso";
import { motionCssVars } from "@/lib/motion";
import { siteDescription, siteName, siteUrl } from "@/lib/site";
import "./globals.css";

const sans = Gabarito({ variable: "--font-sans", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  metadataBase: siteUrl,
  applicationName: siteName,
  title: { default: `${siteName}: Learn Algorithms and System Design Visually`, template: `%s | ${siteName}` },
  description: siteDescription,
  keywords: [
    "interactive computer science lessons",
    "algorithms visualizer",
    "system design visualizer",
    "networking packets",
    "cybersecurity attacks",
    "AI and LLM explained",
    "AWS architecture",
  ],
  authors: [{ name: siteName, url: siteUrl }],
  creator: siteName,
  publisher: siteName,
  category: "education",
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-snippet": -1,
      "max-image-preview": "large",
      "max-video-preview": -1,
    },
  },
  openGraph: {
    siteName,
    type: "website",
    locale: "en_US",
    title: `${siteName}: Learn Algorithms, Systems & AI Visually`,
    description: siteDescription,
  },
  twitter: {
    card: "summary_large_image",
    title: `${siteName}: Learn Algorithms, Systems & AI Visually`,
    description: siteDescription,
  },
  alternates: {
    types: {
      "text/plain": "/llms.txt",
    },
  },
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
        <SubNav />
        {children}
        {process.env.AMPLIFY_BACKEND_URL && (
          <footer>
            <Link href="/privacy">Privacy</Link>
          </footer>
        )}
        <PageViews />
        <Sync />
      </body>
    </html>
  );
}
