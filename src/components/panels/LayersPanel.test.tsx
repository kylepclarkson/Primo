// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { updateNode } from "@/core/model/tree";
import type { PrimoDocument } from "@/core/model/types";
import { emptyDoc, withGroup, withShape } from "@/core/testing";
import { createEditorStores } from "@/store/editor-stores";
import { EditorStoresProvider } from "@/store/react";
import { LayersPanel } from "./LayersPanel";

afterEach(cleanup);

// jsdom has no DragEvent, so drag events would lose their pointer position.
beforeAll(() => {
  const w = globalThis as unknown as { DragEvent?: unknown };
  w.DragEvent ??= class DragEvent extends MouseEvent {};
});

/** root: [a, g: [x, y], b], with readable names. */
function doc(): PrimoDocument {
  let d = withShape(emptyDoc(), "a");
  d = withGroup(d, "g");
  d = withShape(d, "x", { parent: "g" });
  d = withShape(d, "y", { parent: "g" });
  d = withShape(d, "b");
  for (const id of ["a", "g", "x", "y", "b"]) d = updateNode(d, id, { name: `Layer ${id}` });
  return d;
}

function setup(d = doc()) {
  const stores = createEditorStores(d);
  render(
    <EditorStoresProvider stores={stores}>
      <LayersPanel />
    </EditorStoresProvider>,
  );
  const row = (id: string) => screen.getByRole("treeitem", { name: `Layer ${id}` });
  return {
    stores,
    row,
    doc: () => stores.documents.getState().doc,
    selection: () => stores.ui.getState().selection,
    undoSteps: () => stores.documents.temporal.getState().pastStates.length,
  };
}

/** Make a row report a 20px-tall box at the top of the page, so drop zones can be hit. */
function layout(el: HTMLElement) {
  vi.spyOn(el, "getBoundingClientRect").mockReturnValue({
    top: 0,
    height: 20,
    left: 0,
    width: 200,
  } as DOMRect);
}

/** Drag `from` onto `to`, releasing at `y` px from the top of the 20px row. */
function dragOnto(from: HTMLElement, to: HTMLElement, y: number) {
  layout(to);
  fireEvent.dragStart(from);
  fireEvent.dragOver(to, { clientY: y });
  fireEvent.drop(to, { clientY: y });
  fireEvent.dragEnd(from);
}

describe("<LayersPanel />", () => {
  it("lists layers top first, indented by depth", () => {
    setup();
    const rows = within(screen.getByRole("tree")).getAllByRole("treeitem");
    expect(rows.map((r) => [r.getAttribute("aria-label"), r.getAttribute("aria-level")])).toEqual([
      ["Layer b", "1"],
      ["Layer g", "1"],
      ["Layer y", "2"],
      ["Layer x", "2"],
      ["Layer a", "1"],
    ]);
  });

  it("puts the collapse button on the title row and the actions in their own toolbar", () => {
    setup();
    const title = screen.getByRole("heading", { name: "Layers" });
    const toggle = screen.getByRole("button", { name: "Collapse layers" });
    expect(toggle.parentElement).toBe(title.parentElement);
    const actions = screen.getByRole("toolbar", { name: "Layer actions" });
    expect(within(actions).getByRole("button", { name: "Group" })).toBeDefined();
    expect(within(actions).queryByRole("button", { name: "Collapse layers" })).toBeNull();
  });

  it("shows a hint when there are no layers", () => {
    setup(emptyDoc());
    expect(screen.getByText("Draw a shape to add a layer.")).toBeDefined();
  });

  it("selects on click, and Shift or Ctrl/Cmd adds and removes", () => {
    const h = setup();
    fireEvent.click(h.row("a"));
    expect(h.selection()).toEqual(["a"]);
    fireEvent.click(h.row("x"), { shiftKey: true });
    expect(h.selection()).toEqual(["a", "x"]);
    fireEvent.click(h.row("a"), { metaKey: true });
    expect(h.selection()).toEqual(["x"]);
    expect(h.row("x").getAttribute("aria-selected")).toBe("true");
    expect(h.undoSteps()).toBe(0);
  });

  it("renames on double-click; Enter commits, Esc keeps the old name", () => {
    const h = setup();
    fireEvent.doubleClick(within(h.row("a")).getByText("Layer a"));
    let input = screen.getByRole("textbox", { name: "Layer name" });
    fireEvent.change(input, { target: { value: "  Sun  " } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);
    expect(h.doc().nodes.a.name).toBe("Sun");
    expect(h.undoSteps()).toBe(1);

    fireEvent.doubleClick(within(h.row("b")).getByText("Layer b"));
    input = screen.getByRole("textbox", { name: "Layer name" });
    fireEvent.change(input, { target: { value: "Moon" } });
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.blur(input);
    expect(h.doc().nodes.b.name).toBe("Layer b");

    // An empty name is ignored.
    fireEvent.doubleClick(within(h.row("b")).getByText("Layer b"));
    input = screen.getByRole("textbox", { name: "Layer name" });
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.blur(input);
    expect(h.doc().nodes.b.name).toBe("Layer b");
    expect(h.undoSteps()).toBe(1);
  });

  it("toggles visibility and locking without changing the selection", () => {
    const h = setup();
    fireEvent.click(screen.getByRole("button", { name: "Hide Layer a" }));
    expect(h.doc().nodes.a.visible).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Show Layer a" }));
    expect(h.doc().nodes.a.visible).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Lock Layer g" }));
    expect(h.doc().nodes.g.locked).toBe(true);
    expect(
      screen.getByRole("button", { name: "Unlock Layer g" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(h.selection()).toEqual([]);
    expect(h.undoSteps()).toBe(3);
  });

  it("collapses and expands groups", () => {
    const h = setup();
    fireEvent.click(screen.getByRole("button", { name: "Collapse Layer g" }));
    expect(screen.queryByRole("treeitem", { name: "Layer x" })).toBeNull();
    expect(h.row("g").getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "Expand Layer g" }));
    expect(h.row("x")).toBeDefined();
  });

  it("drag and drop reorders: the top half drops above, the bottom half below", () => {
    const h = setup();
    dragOnto(h.row("a"), h.row("b"), 2);
    expect(h.doc().root).toEqual(["g", "b", "a"]);
    dragOnto(h.row("a"), h.row("g"), 2);
    expect(h.doc().root).toEqual(["g", "a", "b"]);
    expect(h.undoSteps()).toBe(2);
  });

  it("drag and drop moves nodes into and out of groups, keeping their world pose", () => {
    const h = setup();
    dragOnto(h.row("b"), h.row("g"), 10);
    const g = h.doc().nodes.g;
    expect(g.kind === "group" && g.children).toEqual(["x", "y", "b"]);
    dragOnto(h.row("x"), h.row("a"), 18);
    expect(h.doc().root).toEqual(["x", "a", "g"]);
  });

  it("ignores drops that would change nothing or that aren't allowed", () => {
    const h = setup();
    dragOnto(h.row("a"), h.row("a"), 2);
    dragOnto(h.row("g"), h.row("x"), 18);
    dragOnto(h.row("b"), h.row("g"), 2); // already right above g
    fireEvent.drop(h.row("b"), { clientY: 2 }); // no drag in progress
    expect(h.undoSteps()).toBe(0);
  });

  it("header buttons group, ungroup, duplicate, reorder and delete the selection", () => {
    const h = setup();
    const button = (name: string) => screen.getByRole("button", { name });
    expect((button("Group") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(h.row("a"));
    fireEvent.click(button("Move up"));
    expect(h.doc().root).toEqual(["g", "a", "b"]);
    fireEvent.click(button("Move down"));
    expect(h.doc().root).toEqual(["a", "g", "b"]);
    fireEvent.click(button("Duplicate"));
    expect(h.doc().root).toHaveLength(4);
    fireEvent.click(button("Delete"));
    expect(h.doc().root).toEqual(["a", "g", "b"]);

    fireEvent.click(h.row("a"));
    fireEvent.click(h.row("b"), { shiftKey: true });
    fireEvent.click(button("Group"));
    const [group] = h.selection();
    expect(h.doc().nodes[group].kind).toBe("group");
    fireEvent.click(button("Ungroup"));
    expect(h.doc().nodes[group]).toBeUndefined();
    expect(h.selection()).toEqual(["a", "b"]);
  });

  it("the Combine menu replaces the selected shapes with one shape, as one undo step", () => {
    const { stores, doc, selection, undoSteps } = setup();
    const combine = screen.getByRole("button", { name: "Combine" });
    // One shape is not enough.
    stores.ui.getState().select(["a"]);
    expect(screen.getByRole("button", { name: "Combine" })).toHaveProperty("disabled", true);

    act(() => stores.ui.getState().select(["a", "b"]));
    expect(combine).toHaveProperty("disabled", false);
    fireEvent.click(combine);
    expect(combine.getAttribute("aria-expanded")).toBe("true");
    const menu = screen.getByRole("menu", { name: "Combine" });
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual([
      "UnionMerge into one outline",
      "SubtractCut the others out of the bottom shape",
      "IntersectKeep only where they all overlap",
      "ExcludeKeep where an odd number overlap",
    ]);
    fireEvent.click(within(menu).getByRole("menuitem", { name: /^Union/ }));

    expect(screen.queryByRole("menu", { name: "Combine" })).toBeNull();
    const [id] = selection();
    expect(doc().nodes[id]).toMatchObject({ shape: "path", name: "Union" });
    expect(doc().root).toEqual(["g", id]);
    expect(screen.getByRole("treeitem", { name: "Union" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    expect(undoSteps()).toBe(1);
  });

  it("the Combine menu closes for good when the selection stops allowing it", () => {
    const { stores } = setup();
    act(() => stores.ui.getState().select(["a", "b"]));
    fireEvent.click(screen.getByRole("button", { name: "Combine" }));
    expect(screen.getByRole("menu", { name: "Combine" })).toBeTruthy();
    act(() => stores.ui.getState().select(["a"]));
    expect(screen.queryByRole("menu", { name: "Combine" })).toBeNull();
    act(() => stores.ui.getState().select(["a", "b"]));
    expect(screen.queryByRole("menu", { name: "Combine" })).toBeNull();
    expect(screen.getByRole("button", { name: "Combine" }).getAttribute("aria-expanded")).toBe(
      "false",
    );
  });

  it("the Combine menu uses the shapes inside a selected group", () => {
    const { stores, doc } = setup();
    act(() => stores.ui.getState().select(["g"]));
    fireEvent.click(screen.getByRole("button", { name: "Combine" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Union/ }));
    expect(doc().nodes.g).toMatchObject({ children: [expect.any(String)] });
    expect(doc().nodes.x).toBeUndefined();
  });

  it("collapsing a group commits a rename in progress inside it", () => {
    const h = setup();
    fireEvent.doubleClick(within(h.row("x")).getByText("Layer x"));
    fireEvent.change(screen.getByRole("textbox", { name: "Layer name" }), {
      target: { value: "Planet" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Collapse Layer g" }));
    expect(h.doc().nodes.x.name).toBe("Planet");
    fireEvent.click(screen.getByRole("button", { name: "Expand Layer g" }));
    expect(screen.queryByRole("textbox", { name: "Layer name" })).toBeNull();
  });
});
