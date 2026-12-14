// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEY } from "@/core/brand";
import { serializeProject } from "@/core/persistence/project-file";
import { emptyDoc, withShape } from "@/core/testing";
import { createEditorStores } from "@/store/editor-stores";
import { EditorStoresProvider } from "@/store/react";
import { memoryStorage } from "@/store/storage";
import { announceRecovery } from "../BrowserOnlyEditor";
import { Editor } from "../Editor";
import { Notices } from "./Notices";
import { ProjectMenu, type ProjectMenuEnv } from "./ProjectMenu";

afterEach(cleanup);

function setup(doc = withShape(emptyDoc(), "a"), env: ProjectMenuEnv = {}) {
  const stores = createEditorStores(doc);
  const download = vi.fn();
  render(
    <EditorStoresProvider stores={stores}>
      <ProjectMenu env={{ download, ...env }} />
      <Notices />
    </EditorStoresProvider>,
  );
  const menu = (item: string) => {
    fireEvent.click(screen.getByRole("button", { name: /Project/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: item }));
  };
  const importFile = async (item: string, text: string, name = "logo.primo.json") => {
    menu(item);
    const input = screen.getByLabelText("Project file");
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File([text], name)] } });
    });
  };
  /** The "Replace this project?" dialog, if it is open. */
  const dialog = () => screen.queryByRole("alertdialog", { name: "Replace this project?" });
  /** Answer the open dialog by clicking one of its buttons. */
  const answer = (
    label:
      | "Cancel"
      | "Replace without saving"
      | "Export project first"
      | "Download again"
      | "Replace project",
  ) => {
    const open = dialog();
    if (!open) throw new Error("The replace dialog isn't open");
    fireEvent.click(within(open).getByRole("button", { name: label }));
  };
  return {
    stores,
    download,
    dialog,
    answer,
    menu,
    importFile,
    doc: () => stores.documents.getState().doc,
  };
}

const otherProject = () => ({
  ...withShape(withShape(emptyDoc(), "x"), "y"),
  projectId: "other1",
  name: "Logo",
});

describe("<ProjectMenu />", () => {
  it("exports the project as <name>.primo.json", () => {
    const h = setup({ ...withShape(emptyDoc(), "a"), name: "My Logo" });
    h.menu("Export project (.primo.json)");
    expect(h.download).toHaveBeenCalledWith(
      "my-logo.primo.json",
      serializeProject(h.doc()),
      "application/json",
    );
  });

  it("imports a project after asking, keeping its project id", async () => {
    const h = setup();
    h.stores.ui.getState().select(["a"]);
    await h.importFile("Import…", serializeProject(otherProject()));
    expect(h.doc().projectId).toBe("test01");
    h.answer("Replace without saving");
    expect(h.dialog()).toBeNull();
    expect(h.doc()).toEqual(otherProject());
    expect(h.stores.ui.getState().selection).toEqual([]);
    expect(h.stores.documents.temporal.getState().pastStates).toHaveLength(0);
    expect(screen.getByRole("status").textContent).toContain('Imported "Logo"');
  });

  it("import as copy gives the project a new id", async () => {
    const h = setup();
    await h.importFile("Import as copy…", serializeProject(otherProject()));
    h.answer("Replace without saving");
    expect(h.doc().projectId).not.toBe("other1");
    expect(h.doc().projectId).toMatch(/^[a-z0-9]{6}$/);
    expect({ ...h.doc(), projectId: "other1" }).toEqual(otherProject());
    expect(screen.getByRole("status").textContent).toContain("new project id");
  });

  it("keeps the current project on Cancel, Esc or a click outside", async () => {
    const h = setup();
    const before = h.doc();
    await h.importFile("Import…", serializeProject(otherProject()));
    h.answer("Cancel");
    expect(h.dialog()).toBeNull();
    h.menu("New project");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(h.dialog()).toBeNull();
    h.menu("New project");
    fireEvent.pointerDown(h.dialog()!.parentElement!);
    expect(h.dialog()).toBeNull();
    // Exporting first and then cancelling keeps the project too.
    h.menu("New project");
    h.answer("Export project first");
    h.answer("Cancel");
    expect(h.download).toHaveBeenCalledOnce();
    h.download.mockClear();
    expect(h.doc()).toBe(before);
    expect(screen.queryByRole("status")).toBeNull();
    expect(h.download).not.toHaveBeenCalled();
  });

  it("focuses Cancel, so Enter never replaces the project by accident", () => {
    const h = setup();
    h.menu("New project");
    expect(document.activeElement).toBe(
      within(h.dialog()!).getByRole("button", { name: "Cancel" }),
    );
  });

  it("Export project first downloads the project, and replaces it only when asked again", async () => {
    const h = setup({ ...withShape(emptyDoc(), "a"), name: "My Logo" });
    const before = h.doc();
    await h.importFile("Import…", serializeProject(otherProject()));
    h.answer("Export project first");
    const file = ["my-logo.primo.json", serializeProject(before), "application/json"];
    expect(h.download).toHaveBeenCalledWith(...file);
    // The download may not have been saved (a cancelled Save dialog), so nothing is replaced yet.
    expect(h.doc()).toBe(before);
    expect(h.dialog()!.textContent).toContain("Check that “my-logo.primo.json” was saved");
    expect(document.activeElement?.textContent).toBe("Cancel");
    h.answer("Download again");
    expect(h.download).toHaveBeenCalledTimes(2);
    h.answer("Replace project");
    expect(h.dialog()).toBeNull();
    expect(h.doc()).toEqual(otherProject());
    expect(screen.getByRole("status").textContent).toContain('Imported "Logo"');
  });

  it("explains why a file was rejected, and changes nothing", async () => {
    const h = setup();
    const before = h.doc();
    const future = JSON.stringify({ format: "primo-project", version: 9, document: {} });
    await h.importFile("Import…", future, "future.primo.json");
    expect(h.doc()).toBe(before);
    expect(h.dialog()).toBeNull();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain('Couldn\'t import "future.primo.json"');
    expect(alert.textContent).toContain("newer version");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("asks before replacing an empty project whose settings were changed", () => {
    const h = setup({ ...emptyDoc(), name: "Renamed" });
    h.menu("New project");
    expect(h.dialog()).not.toBeNull();
  });

  it("replacing the project closes notices about the old one", () => {
    const h = setup();
    const onDismiss = vi.fn();
    act(() => h.stores.ui.getState().setNotice({ kind: "error", message: "Old news", onDismiss }));
    h.menu("New project");
    h.answer("Replace without saving");
    expect(screen.queryByText("Old news")).toBeNull();
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("New starts an empty project; an empty project is replaced without asking", () => {
    const h = setup();
    h.menu("New project");
    h.answer("Replace without saving");
    expect(h.doc().root).toEqual([]);
    expect(h.doc().projectId).not.toBe("test01");
    const blank = h.doc();
    h.menu("New project");
    expect(h.dialog()).toBeNull();
    expect(h.doc()).not.toBe(blank);
  });

  it("renames the project; Esc puts the name back; blank becomes Untitled", () => {
    const h = setup();
    const name = () => screen.getByRole("textbox", { name: "Project name" });
    fireEvent.change(name(), { target: { value: "  Banner  " } });
    fireEvent.blur(name());
    expect(h.doc().name).toBe("Banner");
    fireEvent.change(name(), { target: { value: "Nope" } });
    fireEvent.keyDown(name(), { key: "Escape" });
    fireEvent.blur(name());
    expect(h.doc().name).toBe("Banner");
    fireEvent.change(name(), { target: { value: "   " } });
    fireEvent.blur(name());
    expect(h.doc().name).toBe("Untitled");
    expect((name() as HTMLInputElement).value).toBe("Untitled");
  });

  it("closes the menu on Esc or a click outside", () => {
    setup();
    const toggle = screen.getByRole("button", { name: /Project/ });
    fireEvent.click(toggle);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(toggle);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });
});

describe("<ProjectMenu /> unreadable files", () => {
  it("says so when the chosen file can't be read", async () => {
    const h = setup();
    const before = h.doc();
    const file = new File(["{}"], "locked.primo.json");
    file.text = () => Promise.reject(new Error("NotReadableError"));
    h.menu("Import…");
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Project file"), { target: { files: [file] } });
    });
    expect(screen.getByRole("alert").textContent).toContain('Couldn\'t read "locked.primo.json"');
    expect(h.doc()).toBe(before);
  });
});

describe("<Editor storage>", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("autosaves changes, and saves at once when the page is hidden", () => {
    const stores = createEditorStores(emptyDoc());
    const storage = memoryStorage();
    render(<Editor stores={stores} storage={storage} />);
    act(() => stores.documents.getState().apply((d) => ({ ...d, name: "Saved" })));
    act(() => vi.advanceTimersByTime(500));
    expect(JSON.parse(storage.data.get(STORAGE_KEY)!).document.name).toBe("Saved");

    act(() => stores.documents.getState().apply((d) => ({ ...d, name: "Hidden" })));
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    fireEvent(document, new Event("visibilitychange"));
    expect(JSON.parse(storage.data.get(STORAGE_KEY)!).document.name).toBe("Hidden");
  });

  it("warns, without blocking, when storage is full", () => {
    const stores = createEditorStores(emptyDoc());
    const storage = memoryStorage();
    storage.failWith = new DOMException("full", "QuotaExceededError");
    render(<Editor stores={stores} storage={storage} />);
    act(() => stores.documents.getState().apply((d) => ({ ...d, name: "Too big" })));
    act(() => vi.advanceTimersByTime(500));
    expect(screen.getByRole("alert").textContent).toMatch(/storage is full/);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(stores.documents.getState().doc.name).toBe("Too big");
  });
});

describe("announceRecovery", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const error = { code: "invalid-json" as const, message: "Bad", details: [] };

  it("names the backup key when the old data was backed up", () => {
    const stores = createEditorStores(emptyDoc());
    announceRecovery(stores, { error, backupKey: "primo:project:backup:2", raw: "{" });
    expect(stores.ui.getState().notice?.message).toContain('"primo:project:backup:2"');
    expect(stores.ui.getState().autosavePaused).toBe(false);
  });

  it("without a backup, holds autosave back until the notice is closed, and offers the data", () => {
    const stores = createEditorStores(emptyDoc());
    const storage = memoryStorage({ [STORAGE_KEY]: "{ precious" });
    const download = vi.fn();
    announceRecovery(stores, { error, backupKey: null, raw: "{ precious" }, download);
    render(<Editor stores={stores} storage={storage} />);

    act(() => stores.documents.getState().apply((d) => ({ ...d, name: "New work" })));
    act(() => vi.advanceTimersByTime(1000));
    expect(storage.data.get(STORAGE_KEY)).toBe("{ precious");

    fireEvent.click(screen.getByRole("button", { name: "Download old data" }));
    expect(download).toHaveBeenCalledWith(
      "primo-unreadable-project.json",
      "{ precious",
      "application/json",
    );
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(JSON.parse(storage.data.get(STORAGE_KEY)!).document.name).toBe("New work");
  });
});
