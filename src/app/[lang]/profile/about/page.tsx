import type { Metadata } from "next";
import { StepPage, stepMetadata } from "../step-page";

export function generateMetadata({ params }: PageProps<"/[lang]/profile/about">): Promise<Metadata> {
  return stepMetadata(params, "about");
}

export default function About({ params }: PageProps<"/[lang]/profile/about">) {
  return <StepPage params={params} step="about" />;
}
