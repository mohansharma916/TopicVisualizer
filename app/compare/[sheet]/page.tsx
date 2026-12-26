import { notFound } from "next/navigation";
import { SheetPage, sheetMetadata } from "@/components/shell/sheet-page";
import { comparisons } from "@/content/comparisons";

type Props = PageProps<"/compare/[sheet]">;

export const dynamicParams = false;

export const generateStaticParams = () => comparisons.map(({ slug }) => ({ sheet: slug }));

async function sheetFrom({ params }: Props) {
  const { sheet } = await params;
  return comparisons.find(({ slug }) => slug === sheet) ?? notFound();
}

export const generateMetadata = async (props: Props) => sheetMetadata(await sheetFrom(props));

export default async function ComparePage(props: Props) {
  return <SheetPage sheet={await sheetFrom(props)} />;
}
