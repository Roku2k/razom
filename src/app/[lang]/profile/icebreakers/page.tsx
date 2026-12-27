import type { Metadata } from "next";
import { StepPage, stepMetadata } from "../step-page";

export function generateMetadata({ params }: PageProps<"/[lang]/profile/icebreakers">): Promise<Metadata> {
  return stepMetadata(params, "icebreakers");
}

export default function Icebreakers({ params }: PageProps<"/[lang]/profile/icebreakers">) {
  return <StepPage params={params} step="icebreakers" />;
}
