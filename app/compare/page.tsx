import { ExtrasPage, extrasMetadata } from "@/components/shell/extras-page";

export const metadata = extrasMetadata("/compare");

export default function Page() {
  return <ExtrasPage path="/compare" />;
}
