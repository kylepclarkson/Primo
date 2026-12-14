// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EMITTERS, ExportError, type Emitter } from "@/core/export";
import { getFixture } from "@/core/export/fixtures";
import { setName } from "@/core/model/settings";
import { createEditorStores } from "@/store/editor-stores";
import { EditorStoresProvider } from "@/store/react";
import { Editor } from "../Editor";
import { DOWNLOAD_GAP_MS, ExportDialog, STATUS_MS, type ExportDialogEnv } from "./ExportDialog";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** An animated project with one shape. */
const doc = () => ({ ...getFixture("multi-track").doc(), projectId: "test01", name: "My Logo" });

/** Open the dialog, switched to `format` (a radio label) if given. */
function setup(
  options: {
    emitters?: readonly Emitter[];
    env?: ExportDialogEnv;
    withEditor?: boolean;
    format?: string;
  } = {},
) {
  const stores = createEditorStores(doc());
  const download = vi.fn();
  const onClose = vi.fn();
  render(
    <EditorStoresProvider stores={stores}>
      <ExportDialog
        onClose={onClose}
        emitters={options.emitters}
        env={{ download, ...options.env }}
      />
    </EditorStoresProvider>,
  );
  if (options.format) fireEvent.click(screen.getByRole("radio", { name: options.format }));
  const preview = (name: string) =>
    within(screen.getByRole("region", { name })).getByLabelText(`${name} contents`).textContent;
  return { stores, download, onClose, preview };
}

const SVG_CSS = "SVG + CSS";

/** A second format, as a P1 React emitter would register itself. */
const fakeEmitter: Emitter = {
  id: "fake",
  label: "Fake format",
  emit: (ir, options) => [
    {
      name: `${options.fileBase}.txt`,
      mime: "text/plain",
      content: `${ir.svg.tag} reduced:${options.reducedMotion}`,
    },
  ],
};

describe("<ExportDialog />", () => {
  it("lists every registered format, with the first one chosen", () => {
    setup();
    const formats = screen.getAllByRole("radio");
    expect(formats.map((r) => r.closest("label")?.textContent)).toEqual(
      EMITTERS.map((e) => e.label),
    );
    expect(
      (screen.getByRole("radio", { name: "Animated SVG (single file)" }) as HTMLInputElement)
        .checked,
    ).toBe(true);
  });

  it("exports one self-contained .svg by default", () => {
    const { preview, download } = setup();
    const svg = preview("my-logo.svg");
    expect(svg).toMatch(/^<svg [^]*<style>[^]*\.primo-test01-[^]*<\/style>/);
    expect(svg).toContain("prefers-reduced-motion");
    expect(screen.queryByRole("region", { name: "my-logo.css" })).toBeNull();
    expect(screen.getByText(/Saved as my-logo.svg$/)).toBeTruthy();

    fireEvent.click(screen.getByRole("checkbox", { name: /reduced motion/ }));
    expect(preview("my-logo.svg")).not.toContain("prefers-reduced-motion");

    fireEvent.click(screen.getByRole("button", { name: "Download file" }));
    expect(download).toHaveBeenCalledTimes(1);
    expect(download).toHaveBeenCalledWith("my-logo.svg", preview("my-logo.svg"), "image/svg+xml");
    expect(screen.queryByText(/may ask before saving more than one file/)).toBeNull();
  });

  it("explains that the single file works in <img>", () => {
    setup();
    const usage = screen.getByRole("region", { name: "Using the file" });
    expect(usage.textContent).toContain('<img src="my-logo.svg" alt="…">');
    expect(screen.queryByRole("region", { name: "Using the files" })).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: SVG_CSS }));
    expect(screen.queryByRole("region", { name: "Using the file" })).toBeNull();
    expect(screen.getByRole("region", { name: "Using the files" }).textContent).toContain(
      "For an <img>, export an Animated SVG (single file).",
    );
  });

  it("previews the .svg and the .css, named after the project", () => {
    const { preview } = setup({ format: SVG_CSS });
    expect(preview("my-logo.svg")).toMatch(/^<svg /);
    expect(preview("my-logo.css")).toContain("primo-test01");
    expect(screen.getByText(/Saved as my-logo.svg and my-logo.css/)).toBeTruthy();
  });

  it("includes the reduced-motion block until it is turned off", () => {
    const { preview } = setup({ format: SVG_CSS });
    expect(preview("my-logo.css")).toContain("prefers-reduced-motion");
    fireEvent.click(screen.getByRole("checkbox", { name: /reduced motion/ }));
    expect(preview("my-logo.css")).not.toContain("prefers-reduced-motion");
  });

  it("names the files after the file-name field, made safe on blur", () => {
    vi.useFakeTimers();
    const { download } = setup({ format: SVG_CSS });
    const field = screen.getByLabelText("File name");
    fireEvent.change(field, { target: { value: "Hero Banner!" } });
    expect(screen.getByRole("region", { name: "hero-banner.svg" })).toBeTruthy();
    fireEvent.blur(field);
    expect((field as HTMLInputElement).value).toBe("hero-banner");

    // An empty name falls back to one made from the project id.
    fireEvent.change(field, { target: { value: "  " } });
    fireEvent.blur(field);
    expect((field as HTMLInputElement).value).toBe("primo-test01");

    fireEvent.click(screen.getByRole("button", { name: "Download both files" }));
    // The second file follows a moment later: some browsers drop downloads started together.
    expect(download.mock.calls.map(([name]) => name)).toEqual(["primo-test01.svg"]);
    act(() => vi.advanceTimersByTime(DOWNLOAD_GAP_MS));
    expect(download.mock.calls.map(([name, , mime]) => [name, mime])).toEqual([
      ["primo-test01.svg", "image/svg+xml"],
      ["primo-test01.css", "text/css"],
    ]);
  });

  it("downloads one file", () => {
    const { download, preview } = setup({ format: SVG_CSS });
    fireEvent.click(screen.getByRole("button", { name: "Download my-logo.css" }));
    expect(download).toHaveBeenCalledTimes(1);
    expect(download).toHaveBeenCalledWith("my-logo.css", preview("my-logo.css"), "text/css");
  });

  it("copies a file with the clipboard API and says so", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    try {
      const { preview } = setup();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy my-logo.svg" }));
      });
      expect(writeText).toHaveBeenCalledWith(preview("my-logo.svg"));
      expect(screen.getByRole("status").textContent).toContain("Copied my-logo.svg.");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("explains a failed copy, and clears messages after a while", async () => {
    vi.useFakeTimers();
    setup({ format: SVG_CSS, env: { copy: () => Promise.reject(new Error("denied")) } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy my-logo.css" }));
    });
    expect(screen.getByRole("status").textContent).toContain("Couldn't copy my-logo.css.");
    act(() => vi.advanceTimersByTime(STATUS_MS));
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("shows a repeated message for the full time again", async () => {
    vi.useFakeTimers();
    setup({ format: SVG_CSS, env: { copy: () => Promise.resolve() } });
    const copySvg = async () =>
      act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy my-logo.svg" }));
      });
    await copySvg();
    act(() => vi.advanceTimersByTime(STATUS_MS - 100));
    await copySvg();
    act(() => vi.advanceTimersByTime(STATUS_MS - 100));
    expect(screen.getByRole("status").textContent).toBe("Copied my-logo.svg.");
    act(() => vi.advanceTimersByTime(100));
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("warns that saving both files may need the browser's permission", () => {
    setup({ format: SVG_CSS });
    const note = screen.getByText(/may ask before saving more than one file/);
    expect(
      screen.getByRole("button", { name: "Download both files" }).getAttribute("aria-describedby"),
    ).toBe(note.id);
  });

  it("renames the files after a project that replaces this one", () => {
    const { stores } = setup({ format: SVG_CSS });
    fireEvent.change(screen.getByLabelText("File name"), { target: { value: "custom" } });
    act(() => {
      stores.documents.getState().reset({ ...doc(), projectId: "other1", name: "Second Logo" });
    });
    expect((screen.getByLabelText("File name") as HTMLInputElement).value).toBe("second-logo");
    expect(screen.getByRole("region", { name: "second-logo.css" })).toBeTruthy();
    // The same project, renamed, keeps the name the user typed.
    fireEvent.change(screen.getByLabelText("File name"), { target: { value: "custom" } });
    act(() => {
      stores.documents.getState().reset({ ...doc(), projectId: "other1", name: "Third" });
    });
    expect((screen.getByLabelText("File name") as HTMLInputElement).value).toBe("custom");
  });

  it("explains how to use the files, and that <img> won't animate", () => {
    setup({ format: SVG_CSS });
    const usage = screen.getByRole("region", { name: "Using the files" });
    expect(usage.textContent).toContain('<link rel="stylesheet" href="my-logo.css">');
    expect(usage.textContent).toMatch(
      /can't reach an SVG loaded with <img src> or CSS background-image/,
    );
  });

  it("shows a newly registered format with no other changes, and exports with it", () => {
    const { preview, download } = setup({ emitters: [...EMITTERS, fakeEmitter] });
    fireEvent.click(screen.getByRole("radio", { name: "Fake format" }));
    expect(preview("my-logo.txt")).toBe("svg reduced:true");
    fireEvent.click(screen.getByRole("checkbox", { name: /reduced motion/ }));
    expect(preview("my-logo.txt")).toBe("svg reduced:false");
    // The SVG + CSS how-to doesn't apply to it.
    expect(screen.queryByRole("region", { name: "Using the files" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Download file" }));
    expect(download).toHaveBeenCalledWith("my-logo.txt", "svg reduced:false", "text/plain");
  });

  it("shows why a project can't be exported, with nothing to download", () => {
    const broken: Emitter = {
      id: "broken",
      label: "Broken",
      emit: () => {
        throw new ExportError('Unsafe id "x y"');
      },
    };
    setup({ emitters: [broken] });
    expect(screen.getByRole("alert").textContent).toContain(`can't be exported: Unsafe id "x y"`);
    expect(
      (screen.getByRole("button", { name: "Download files" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("closes on Esc, the close button and a press outside", () => {
    const { onClose } = setup();
    const dialog = screen.getByRole("dialog", { name: "Export" });
    fireEvent.keyDown(dialog, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.pointerDown(dialog);
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.pointerDown(dialog.parentElement!);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("keeps Tab inside the dialog", () => {
    setup({ format: SVG_CSS });
    const close = screen.getByRole("button", { name: "Close" });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    const last = screen.getByRole("button", { name: "Download both files" });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(close);
  });

  it("can take focus itself, so a click on its text keeps focus inside", () => {
    setup();
    const dialog = screen.getByRole("dialog");
    dialog.focus();
    expect(document.activeElement).toBe(dialog);
  });

  it("brings Tab back from outside, from either end", () => {
    setup({ format: SVG_CSS });
    const close = screen.getByRole("button", { name: "Close" });
    const last = screen.getByRole("button", { name: "Download both files" });
    for (const from of [document.body, screen.getByRole("dialog")]) {
      from.focus();
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Tab" });
      expect(document.activeElement).toBe(close);
      from.focus();
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Tab", shiftKey: true });
      expect(document.activeElement).toBe(last);
    }
  });
});

describe("Export in the editor", () => {
  it("opens from the toolbar, keeps keys from the editor, and returns focus on close", () => {
    const stores = createEditorStores(doc());
    const [id] = stores.documents.getState().doc.root;
    stores.ui.getState().select([id!]);
    stores.documents.getState().apply((d) => setName(d, "Renamed"));
    render(<Editor stores={stores} />);
    const open = screen.getByRole("button", { name: "Export…" });
    open.focus();
    fireEvent.click(open);
    screen.getByRole("dialog", { name: "Export" });

    // Delete and tool keys pressed in the dialog don't edit the drawing behind it.
    fireEvent.keyDown(screen.getByRole("button", { name: "Close" }), { key: "Delete" });
    fireEvent.keyDown(screen.getByRole("button", { name: "Close" }), { key: "r" });
    expect(stores.documents.getState().doc.nodes[id!]).toBeDefined();
    expect(stores.ui.getState().tool).toBe("select");

    // Nor with focus on the page itself, as after a click on the dialog's text
    // in a browser that doesn't focus the dialog.
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);
    for (const key of ["Delete", "Backspace", "r", " "]) fireEvent.keyDown(document.body, { key });
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    expect(stores.documents.getState().doc.nodes[id!]).toBeDefined();
    expect(stores.ui.getState().tool).toBe("select");
    expect(stores.playback.getState().playing).toBe(false);
    expect(stores.documents.getState().doc.name).toBe("Renamed");

    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(open);
    // The selection survives: Esc closed the dialog and went no further.
    expect(stores.ui.getState().selection).toEqual([id]);
  });
});
