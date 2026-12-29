import { lessonLinks } from "@/lib/lessons";

export const dynamic = "force-static";

/** The list behind the search box and the menu. They fetch it when they open, so that pages need not carry it. */
export const GET = () => Response.json(lessonLinks);
