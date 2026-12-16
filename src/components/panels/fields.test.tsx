// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Section } from "./fields";

afterEach(cleanup);

describe("Section", () => {
  it("titles read as written, in sentence case and the ink colour, not shouted in capitals", () => {
    render(
      <Section title="Animation timing">
        <p>Body</p>
      </Section>,
    );
    const title = screen.getByRole("heading", { level: 3, name: "Animation timing" });
    expect(title.className).not.toMatch(/\buppercase\b/);
    expect(title.className).not.toMatch(/\btracking-/);
    expect(title.className).toContain("text-foreground");
  });
});
