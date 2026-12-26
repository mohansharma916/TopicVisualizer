import { notFound } from "next/navigation";
import { SheetPage, sheetMetadata } from "@/components/shell/sheet-page";
import { cheatSheets } from "@/content/cheatsheets";

type Props = PageProps<"/cheatsheets/[sheet]">;

export const dynamicParams = false;

export const generateStaticParams = () => cheatSheets.map(({ slug }) => ({ sheet: slug }));

async function sheetFrom({ params }: Props) {
  const { sheet } = await params;
  return cheatSheets.find(({ slug }) => slug === sheet) ?? notFound();
}

export const generateMetadata = async (props: Props) => sheetMetadata(await sheetFrom(props));

export default async function CheatSheetPage(props: Props) {
  return <SheetPage sheet={await sheetFrom(props)} />;
}
