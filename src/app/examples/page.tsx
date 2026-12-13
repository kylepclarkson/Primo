import type { Metadata } from "next";
import { FixtureFrame } from "./fixture-frame";

export const metadata: Metadata = { title: "Primo export fixtures" };

/** Every export fixture with its exported CSS: the cross-browser check. */
export default function ExamplesPage() {
  return <FixtureFrame page="index" />;
}
