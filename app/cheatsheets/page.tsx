import { ExtrasPage, extrasMetadata } from "@/components/shell/extras-page";

export const metadata = extrasMetadata("/cheatsheets");

export default function Page() {
  return <ExtrasPage path="/cheatsheets" />;
}
