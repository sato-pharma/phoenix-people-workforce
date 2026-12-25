import Image from "next/image";

import { EMPTY_PICTURES, emptyPictureFor, type EmptyPictureName } from "@/lib/ui/empty-picture";

/** The phoenix picture over an empty screen's words, chosen by those words. It says nothing they do not, so it is silent. */
export function EmptyPicture({ message, picture, title }: { message?: unknown; picture?: EmptyPictureName; title: unknown }) {
  const { height, src, width } = EMPTY_PICTURES[picture ?? emptyPictureFor(title, message)];
  return <Image alt="" className="mx-auto h-24 w-auto max-w-full object-contain sm:h-28" height={height} src={src} unoptimized width={width} />;
}
