import type { Metadata } from "next";
import { Playground } from "./playground";

export const metadata: Metadata = {
  title: "Scene playground",
  robots: { index: false },
};

export default function Page() {
  return <Playground />;
}
