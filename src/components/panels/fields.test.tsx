// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ColorField, Section, swatchValue } from "./fields";
import { createEditorStores } from "@/store/editor-stores";
import { EditorStoresProvider } from "@/store/react";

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

describe("swatchValue", () => {
  it("previews any color export accepts, keeping its alpha, with an opaque hex for the picker", () => {
    expect(swatchValue("#F80")).toEqual({ preview: "#ff8800", hex: "#ff8800" });
    expect(swatchValue("rgba(255,0,0,.5)")).toEqual({
      preview: "rgba(255, 0, 0, 0.5)",
      hex: "#ff0000",
    });
    expect(swatchValue("hsl(120, 100%, 50%)")).toEqual({ preview: "#00ff00", hex: "#00ff00" });
    expect(swatchValue("rebeccapurple")).toEqual({ preview: "#663399", hex: "#663399" });
    expect(swatchValue("#0000ff80")).toEqual({
      preview: "rgba(0, 0, 255, 0.502)",
      hex: "#0000ff",
    });
  });

  it("marks no paint, and gives up on colors the editor can't resolve", () => {
    expect(swatchValue("none")).toBe("none");
    expect(swatchValue(" None ")).toBe("none");
    expect(swatchValue("currentcolor")).toBeNull();
  });
});

describe("ColorField swatch", () => {
  const renderField = (value: string) =>
    render(
      <EditorStoresProvider stores={createEditorStores()}>
        <ColorField label="Fill" value={value} onChange={() => {}} />
      </EditorStoresProvider>,
    );
  const picker = () => screen.getByLabelText<HTMLInputElement>("Fill swatch");

  it("paints a translucent color over the checkerboard, and opens the picker on its hex", () => {
    renderField("rgba(255, 0, 0, 0.5)");
    expect(screen.getByTestId("swatch-preview").style.background).toBe("rgba(255, 0, 0, 0.5)");
    expect(picker().value).toBe("#ff0000");
    expect(screen.queryByTestId("swatch-none")).toBeNull();
  });

  it("crosses out no paint instead of showing black", () => {
    renderField("none");
    expect(screen.getByTestId("swatch-none")).toBeTruthy();
    expect(screen.queryByTestId("swatch-preview")).toBeNull();
  });
});
