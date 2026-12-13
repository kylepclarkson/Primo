import type { Metadata } from "next";
import { FixtureFrame } from "../fixture-frame";

export const metadata: Metadata = { title: "Primo export fixtures — no CSS" };

/** The export fixtures with no CSS: each SVG shows its resting frame. */
export default function ExamplesNoCssPage() {
  return <FixtureFrame page="noCss" />;
}
