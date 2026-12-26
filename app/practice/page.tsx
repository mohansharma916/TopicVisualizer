import { ExtrasPage, extrasMetadata } from "@/components/shell/extras-page";

export const metadata = extrasMetadata("/practice");

export default function Page() {
  return <ExtrasPage path="/practice" />;
}
