// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Section } from "./fields";

afterEach(cleanup);

describe("Section", () => {
  it("titles its section with a heading that reads as written", () => {
    render(
      <Section title="Animation timing">
        <p>Body</p>
      </Section>,
    );
    expect(screen.getByRole("heading", { level: 3, name: "Animation timing" })).toBeTruthy();
  });
});
