// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EXAMPLES } from "@/core/examples";
import type { PrimoDocument } from "@/core/model/types";
import { parseProject, serializeProject } from "@/core/persistence/project-file";
import { emptyDoc, withShape } from "@/core/testing";
import { createEditorStores } from "@/store/editor-stores";
import { memoryBackend, type ProjectRecord } from "@/store/project-db";
import { recordFor } from "@/store/project-library";
import { EditorStoresProvider } from "@/store/react";
import { memoryStorage } from "@/store/storage";
import { UNSAVED_KEY } from "@/store/unsaved";
import { Editor } from "../Editor";
import { Notices } from "./Notices";
import { ProjectMenu, type ProjectMenuEnv } from "./ProjectMenu";

afterEach(cleanup);

const savedDoc = (raw: string | undefined): PrimoDocument => {
  const parsed = parseProject(raw ?? "");
  if (!parsed.ok) throw new Error("unreadable");
  return parsed.value;
};

const named = (name: string, projectId = "test01"): PrimoDocument => ({
  ...withShape(emptyDoc(), "a"),
  projectId,
  name,
});

/** Let the library's reads and writes (promises) finish, and React catch up. */
const settle = () => act(async () => {});

/**
 * The menu over a library holding `records`; the first one is open
 * (or `doc`, saved under "a", if none are given).
 */
function setup(
  doc: PrimoDocument = withShape(emptyDoc(), "a"),
  env: ProjectMenuEnv = {},
  records: ProjectRecord[] = [recordFor("a", doc, { modified: 1000 })],
) {
  const backend = memoryBackend(records);
  const stores = createEditorStores(savedDoc(records[0]?.raw ?? serializeProject(doc)), {
    backend,
    projectKey: records[0]?.summary.id ?? "a",
  });
  stores.library.attach();
  const download = vi.fn();
  render(
    <EditorStoresProvider stores={stores}>
      <ProjectMenu env={{ download, ...env }} />
      <Notices />
    </EditorStoresProvider>,
  );
  const menu = (item: string) => {
    fireEvent.click(screen.getByRole("button", { name: /^Project ▾/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: item }));
  };
  const importFile = async (item: string, text: string, name = "logo.primo.json") => {
    menu(item);
    const input = screen.getByLabelText("Project file");
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File([text], name)] } });
    });
  };
  const savedNames = () => [...backend.records.values()].map((r) => savedDoc(r.raw).name).sort();
  return {
    stores,
    backend,
    download,
    menu,
    importFile,
    savedNames,
    doc: () => stores.documents.getState().doc,
  };
}

const otherProject = () => ({
  ...withShape(withShape(emptyDoc(), "x"), "y"),
  projectId: "other1",
  name: "Logo",
});

describe("<ProjectMenu />", () => {
  it("downloads the project file as <name>.primo.json", () => {
    const h = setup({ ...withShape(emptyDoc(), "a"), name: "My Logo" });
    fireEvent.click(screen.getByRole("button", { name: /^Project ▾/ }));
    const item = screen.getByRole("menuitem", { name: "Download project file" });
    const hint = document.getElementById(item.getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toBe(".primo.json, to open in Primo later");
    fireEvent.click(item);
    expect(h.download).toHaveBeenCalledWith(
      "my-logo.primo.json",
      serializeProject(h.doc()),
      "application/json",
    );
  });

  it("opens a project file as a new one, keeping its project id; the open one stays saved", async () => {
    const h = setup(named("Mine"));
    h.stores.ui.getState().select(["a"]);
    act(() => h.stores.documents.getState().apply((d) => ({ ...d, name: "Mine, edited" })));
    await h.importFile("Open project file…", serializeProject(otherProject()));
    expect(h.doc()).toEqual(otherProject());
    expect(h.stores.ui.getState().selection).toEqual([]);
    expect(h.stores.documents.temporal.getState().pastStates).toHaveLength(0);
    expect(screen.getByRole("status").textContent).toContain('Opened "Logo"');
    expect(h.savedNames()).toEqual(["Logo", "Mine, edited"]);
    // Opening the same file again adds another project; it never replaces one.
    await h.importFile("Open project file…", serializeProject(otherProject()));
    expect(h.savedNames()).toEqual(["Logo", "Logo", "Mine, edited"]);
  });

  it("New from example lists every example and opens one as a new project", async () => {
    const h = setup(named("Mine"));
    fireEvent.click(screen.getByRole("button", { name: /^Project ▾/ }));
    const group = screen.getByRole("group", { name: "New from example" });
    expect(
      within(group)
        .getAllByRole("menuitem")
        .map((i) => i.textContent),
    ).toEqual(EXAMPLES.map((e) => e.title));
    fireEvent.click(within(group).getByRole("menuitem", { name: "Beach" }));
    expect(screen.queryByRole("menu")).toBeNull();
    await waitFor(() => expect(h.doc().name).toBe("Beach"));
    expect(h.doc().projectId).not.toBe("test01");
    expect(h.savedNames()).toEqual(["Beach", "Mine"]);
  });

  it("opening a copy gives the project a new id", async () => {
    const h = setup();
    await h.importFile("Open project file as a copy…", serializeProject(otherProject()));
    expect(h.doc().projectId).not.toBe("other1");
    expect(h.doc().projectId).toMatch(/^[a-z0-9]{6}$/);
    expect({ ...h.doc(), projectId: "other1" }).toEqual(otherProject());
    expect(screen.getByRole("status").textContent).toContain(
      'Opened a copy of "Logo" with a new project id.',
    );
  });

  it("keeps the open project when it can't be saved before New or Open", async () => {
    const h = setup(named("Mine"));
    act(() => h.stores.documents.getState().apply((d) => ({ ...d, name: "Mine, edited" })));
    h.backend.failWith = new DOMException("full", "QuotaExceededError");
    h.menu("New project");
    await settle();
    expect(h.doc().name).toBe("Mine, edited");
    expect(screen.getByRole("alert").textContent).toContain(
      '"Mine, edited" couldn\'t be saved, so it is still open',
    );
    // It points at the project file, not the toolbar's Export… (which makes an SVG).
    expect(screen.getByRole("alert").textContent).toContain("Download the project file");
    await h.importFile("Open project file…", serializeProject(otherProject()));
    expect(h.doc().name).toBe("Mine, edited");
    expect(screen.queryByText(/Opened/)).toBeNull();
  });

  it("save warnings point at the project file, not the SVG export", () => {
    const h = setup();
    for (const problem of ["quota", "unavailable"] as const) {
      act(() => h.stores.ui.getState().setSaveProblem(problem));
      const text = screen.getByRole("alert").textContent ?? "";
      expect(text).toContain("Download the project file");
      expect(text).not.toMatch(/\bExport\b/);
    }
  });

  it("explains why a file was rejected, and changes nothing", async () => {
    const h = setup();
    const before = h.doc();
    const future = JSON.stringify({ format: "primo-project", version: 9, document: {} });
    await h.importFile("Open project file…", future, "future.primo.json");
    expect(h.doc()).toBe(before);
    expect(h.backend.records.size).toBe(1);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain('Couldn\'t open "future.primo.json"');
    expect(alert.textContent).toContain("newer version");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("New starts an empty project, and keeps the open one", async () => {
    const h = setup(named("Mine"));
    h.menu("New project");
    await settle();
    expect(h.doc().root).toEqual([]);
    expect(h.doc().projectId).not.toBe("test01");
    expect(h.stores.library.currentId()).not.toBe("a");
    expect(h.savedNames()).toEqual(["Mine"]);
  });

  it("switching projects closes notices about the old one", async () => {
    const h = setup();
    const onDismiss = vi.fn();
    act(() => h.stores.ui.getState().setNotice({ kind: "error", message: "Old news", onDismiss }));
    h.menu("New project");
    await settle();
    expect(screen.queryByText("Old news")).toBeNull();
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("renames the project; Esc puts the name back; a blank name keeps the old one", () => {
    const h = setup();
    const name = () => screen.getByRole("textbox", { name: "Project name" });
    expect(name().getAttribute("title")).toBe(`${h.doc().name}. Click to rename.`);
    fireEvent.change(name(), { target: { value: "  Banner  " } });
    fireEvent.blur(name());
    expect(h.doc().name).toBe("Banner");
    // One undo step.
    expect(h.stores.documents.temporal.getState().pastStates).toHaveLength(1);
    fireEvent.change(name(), { target: { value: "Nope" } });
    fireEvent.keyDown(name(), { key: "Escape" });
    fireEvent.blur(name());
    expect(h.doc().name).toBe("Banner");
    fireEvent.change(name(), { target: { value: "   " } });
    fireEvent.blur(name());
    expect(h.doc().name).toBe("Banner");
    expect((name() as HTMLInputElement).value).toBe("Banner");
    expect(h.stores.documents.temporal.getState().pastStates).toHaveLength(1);
  });

  it("a rename made with Enter shows in Projects…", async () => {
    const h = setup();
    const name = screen.getByRole("textbox", { name: "Project name" });
    name.focus();
    fireEvent.change(name, { target: { value: "Poster" } });
    fireEvent.keyDown(name, { key: "Enter" });
    expect(document.activeElement).not.toBe(name);
    expect(h.doc().name).toBe("Poster");
    h.menu("Projects…");
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Poster")).toBeDefined();
  });

  it("closes the menu on Esc or a click outside", () => {
    setup();
    const toggle = screen.getByRole("button", { name: /^Project ▾/ });
    fireEvent.click(toggle);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(toggle);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("says so when the chosen file can't be read", async () => {
    const h = setup();
    const before = h.doc();
    const file = new File(["{}"], "locked.primo.json");
    file.text = () => Promise.reject(new Error("NotReadableError"));
    h.menu("Open project file…");
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Project file"), { target: { files: [file] } });
    });
    expect(screen.getByRole("alert").textContent).toContain('Couldn\'t read "locked.primo.json"');
    expect(h.doc()).toBe(before);
  });
});

describe("<ProjectsDialog />", () => {
  const library = () => [
    recordFor("a", named("Alpha"), { modified: 3000 }),
    recordFor("c", named("Charlie", "cccccc"), { modified: 1000 }),
    recordFor("b", named("Bravo", "bbbbbb"), { modified: 2000 }),
  ];
  const open = async (records = library()) => {
    const h = setup(undefined, {}, records);
    h.menu("Projects…");
    await settle();
    return h;
  };
  const dialog = () => screen.getByRole("dialog", { name: "Projects" });
  const rows = () =>
    within(dialog())
      .queryAllByRole("listitem")
      .map((li) => li.getAttribute("aria-label"));
  const row = (name: string) => within(dialog()).getByRole("listitem", { name });
  const click = async (name: string, button: string) => {
    fireEvent.click(within(row(name)).getByRole("button", { name: button }));
    await settle();
  };

  it("lists saved projects newest first, with a thumbnail, and marks the open one", async () => {
    await open();
    expect(rows()).toEqual(["Alpha", "Bravo", "Charlie"]);
    expect(within(row("Alpha")).getByText("(open)")).toBeTruthy();
    const img = row("Bravo").querySelector("img")!;
    expect(img.getAttribute("src")).toMatch(/^data:image\/svg\+xml;charset=utf-8,%3Csvg/);
    expect(
      (within(row("Alpha")).getByRole("button", { name: "Delete" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("opens a project and closes", async () => {
    const h = await open();
    await click("Bravo", "Open");
    expect(h.doc().name).toBe("Bravo");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("explains a project that can't be opened, offers its data, and stays", async () => {
    const h = await open([
      ...library(),
      { summary: { id: "bad", name: "Broken", modified: 500 }, raw: "{ precious" },
    ]);
    await click("Broken", "Open");
    expect(h.doc().name).toBe("Alpha");
    expect(within(dialog()).getByRole("alert").textContent).toContain(
      '"Broken" couldn\'t be opened',
    );
    fireEvent.click(within(dialog()).getByRole("button", { name: "Download its data" }));
    expect(h.download).toHaveBeenCalledWith(
      "primo-unreadable-project.json",
      "{ precious",
      "application/json",
    );
  });

  it("duplicates a project", async () => {
    await open();
    await click("Charlie", "Duplicate");
    expect(rows()[0]).toBe("Charlie copy");
    expect(rows()).toHaveLength(4);
  });

  it("renames a project; Esc backs out of a rename without closing", async () => {
    const h = await open();
    await click("Bravo", "Rename");
    const input = within(dialog()).getByRole("textbox", { name: "New name" });
    fireEvent.change(input, { target: { value: "Nope" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(within(dialog()).queryByRole("textbox", { name: "New name" })).toBeNull();
    expect(rows()).toContain("Bravo");

    await click("Bravo", "Rename");
    fireEvent.change(within(dialog()).getByRole("textbox", { name: "New name" }), {
      target: { value: "Bravo two" },
    });
    fireEvent.click(within(dialog()).getByRole("button", { name: "Save" }));
    await settle();
    expect(rows()).toContain("Bravo two");
    // Renaming the open project renames it in the editor; Enter submits.
    await click("Alpha", "Rename");
    const field = within(dialog()).getByRole("textbox", { name: "New name" });
    fireEvent.change(field, { target: { value: "Alpha renamed" } });
    fireEvent.submit(field);
    await settle();
    expect(h.doc().name).toBe("Alpha renamed");
    expect(rows()).toContain("Alpha renamed");
  });

  it("asks before deleting, and can undo it until the dialog closes", async () => {
    const h = await open();
    await click("Bravo", "Delete");
    await click("Bravo", "Keep");
    expect(rows()).toContain("Bravo");
    await click("Bravo", "Delete");
    await click("Bravo", "Delete");
    expect(rows()).toEqual(["Alpha", "Charlie"]);
    expect(h.backend.records.has("b")).toBe(false);
    const status = within(dialog()).getByRole("status");
    expect(status.textContent).toContain("Deleted “Bravo”");
    fireEvent.click(within(status).getByRole("button", { name: "Undo" }));
    await settle();
    expect(rows()).toEqual(["Alpha", "Bravo", "Charlie"]);
    expect(h.backend.records.get("b")).toEqual(library()[2]);
  });

  it("says when deleting fails", async () => {
    const h = await open();
    h.backend.failWith = new DOMException("full", "QuotaExceededError");
    await click("Bravo", "Delete");
    await click("Bravo", "Delete");
    expect(within(dialog()).getByRole("alert").textContent).toContain("refused");
    expect(rows()).toContain("Bravo");
  });

  it("starts a new project from the dialog", async () => {
    const h = await open();
    fireEvent.click(within(dialog()).getByRole("button", { name: "New project" }));
    await settle();
    expect(h.doc().root).toEqual([]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("stays on the open project, and says why, when it can't be saved first", async () => {
    const h = await open();
    act(() => h.stores.documents.getState().apply((d) => ({ ...d, name: "Alpha edited" })));
    h.backend.failWith = new DOMException("full", "QuotaExceededError");
    await click("Bravo", "Open");
    expect(h.doc().name).toBe("Alpha edited");
    expect(within(dialog()).getByRole("alert").textContent).toContain(
      '"Alpha edited" couldn\'t be saved, so it is still open',
    );
    fireEvent.click(within(dialog()).getByRole("button", { name: "New project" }));
    await settle();
    expect(h.doc().name).toBe("Alpha edited");
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("closes with Close, Esc or a click outside", async () => {
    const h = await open();
    fireEvent.click(within(dialog()).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    h.menu("Projects…");
    await settle();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    h.menu("Projects…");
    await settle();
    fireEvent.pointerDown(dialog().parentElement!);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(h.stores.ui.getState().projectsOpen).toBe(false);
  });

  it("says when nothing is saved yet", async () => {
    await open([]);
    expect(within(dialog()).getByText("No projects are saved yet.")).toBeTruthy();
  });
});

describe("<Editor autosave>", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setupEditor = () => {
    const backend = memoryBackend();
    const scratch = memoryStorage();
    const stores = createEditorStores(emptyDoc(), { backend, projectKey: "a", scratch });
    render(<Editor stores={stores} autosave />);
    const saved = () => savedDoc(backend.records.get("a")?.raw).name;
    return { backend, scratch, stores, saved };
  };

  it("autosaves changes, and saves at once when the page is hidden", async () => {
    const { stores, saved } = setupEditor();
    act(() => stores.documents.getState().apply((d) => ({ ...d, name: "Saved" })));
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(saved()).toBe("Saved");

    act(() => stores.documents.getState().apply((d) => ({ ...d, name: "Hidden" })));
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    fireEvent(document, new Event("visibilitychange"));
    expect(saved()).toBe("Hidden");
  });

  it("on pagehide, keeps a synchronous copy until the save is done", async () => {
    const { scratch, stores, saved } = setupEditor();
    act(() => stores.documents.getState().apply((d) => ({ ...d, name: "Closing" })));
    fireEvent(window, new Event("pagehide"));
    // Written at once, before the database write finishes.
    expect(savedDoc(JSON.parse(scratch.data.get(UNSAVED_KEY)!).a.raw).name).toBe("Closing");
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(saved()).toBe("Closing");
    expect(scratch.data.has(UNSAVED_KEY)).toBe(false);
  });

  it("warns, without blocking, when storage is full", async () => {
    const { backend, stores } = setupEditor();
    backend.failWith = new DOMException("full", "QuotaExceededError");
    act(() => stores.documents.getState().apply((d) => ({ ...d, name: "Too big" })));
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.getByRole("alert").textContent).toMatch(/storage is full/);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(stores.documents.getState().doc.name).toBe("Too big");
  });
});
