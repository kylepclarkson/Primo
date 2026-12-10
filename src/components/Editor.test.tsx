// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Editor } from "./Editor";

describe("<Editor />", () => {
  it("renders every editor region", () => {
    render(<Editor />);
    for (const name of ["Toolbar", "Layers", "Canvas", "Inspector", "Timeline"]) {
      expect(screen.getByLabelText(name)).toBeDefined();
    }
  });
});
