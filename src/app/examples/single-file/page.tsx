import type { Metadata } from "next";
import { FixtureFrame } from "../fixture-frame";

export const metadata: Metadata = { title: "Primo export fixtures — single file" };

/** Each export fixture's single-file SVG in an `<img>`: each animates on its own. */
export default function ExamplesSingleFilePage() {
  return <FixtureFrame page="singleFile" />;
}
