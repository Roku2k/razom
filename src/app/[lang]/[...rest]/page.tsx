import { notFound } from "next/navigation";

// Any unknown path under a language shows the "not found" page in that language.
export function generateStaticParams() {
  return [{ rest: ["not-found"] }];
}

export default function CatchAll() {
  notFound();
}
