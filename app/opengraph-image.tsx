import { coverScene, lessons } from "@/lib/lessons";
import { shareImage, shareSize } from "@/lib/share-image";

export const dynamic = "force-static";
export const alt = "A lesson scene drawn with isometric blocks";
export const size = shareSize;
export const contentType = "image/png";

export default function Image() {
  return shareImage("See how it works", "Animated lessons, step by step", coverScene(lessons[0]));
}
