import type { Metadata } from "next";
import { Gabarito, Geist_Mono } from "next/font/google";
import { Header } from "@/components/shell/header";
import { motionCssVars } from "@/lib/motion";
import { siteUrl } from "@/lib/site";
import "./globals.css";

const sans = Gabarito({ variable: "--font-sans", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  metadataBase: siteUrl,
  title: { default: "TopicVisualizer", template: "%s | TopicVisualizer" },
  description:
    "Learn algorithms, system design, protocols and electronics through step-by-step animated visuals.",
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
      </body>
    </html>
  );
}
