import type { Metadata } from "next";
import { StepPage, stepMetadata } from "../step-page";

export function generateMetadata({ params }: PageProps<"/[lang]/profile/interests">): Promise<Metadata> {
  return stepMetadata(params, "interests");
}

export default function Interests({ params }: PageProps<"/[lang]/profile/interests">) {
  return <StepPage params={params} step="interests" />;
}
