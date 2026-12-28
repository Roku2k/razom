import Image from "next/image";
import type { Breakfast } from "@/lib/breakfast/read";

const NEEDED = 3;

/** A round photo. The circle is yellow until the photo is there, and stays so without one. */
export function MemberPhoto({ url, alt, className }: { url: string | null; alt: string; className: string }) {
  if (!url) return <span className={`${className} rounded-full bg-sun`} />;
  return <Image src={url} alt={alt} width={56} height={56} unoptimized className={`${className} rounded-full bg-sun object-cover`} />;
}

/**
 * One circle for each member and, while people can still join, dashed ones up to three (spec 05-join-screens, section 6). Decoration only:
 * the names are on the group page. The circles shrink when five of them do not fit in one row.
 */
export function MemberPhotos({ breakfast, size }: { breakfast: Breakfast; size: "small" | "large" }) {
  const { members } = breakfast;
  const free = breakfast.status === "forming" ? Math.max(0, NEEDED - members.length) : 0;
  const circle = `aspect-square min-w-0 shrink ${size === "small" ? "w-9" : "w-13"}`;
  return (
    <div className={`flex min-w-0 ${size === "small" ? "gap-2" : "gap-2.5"}`}>
      {members.map((m) => (
        <MemberPhoto key={m.memberId} url={m.photoUrl} alt="" className={circle} />
      ))}
      {Array.from({ length: free }, (_, i) => (
        <span key={i} data-free-spot="" className={`${circle} rounded-full border-2 border-dashed border-field-border`} />
      ))}
    </div>
  );
}
