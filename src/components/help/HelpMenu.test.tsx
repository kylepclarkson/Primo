// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { APP_VERSION, REPO_URL } from "@/core/brand";
import { EXAMPLES } from "@/core/examples";
import { emptyDoc, withShape } from "@/core/testing";
import { shortcutGroups } from "@/editor/shortcuts";
import { toolList } from "@/editor/tools";
import { createEditorStores } from "@/store/editor-stores";
import { Editor } from "../Editor";
import { reportProblemUrl } from "./HelpMenu";

afterEach(cleanup);

function setup() {
  const stores = createEditorStores({ ...withShape(emptyDoc(), "a"), name: "Secret plans" });
  render(<Editor stores={stores} />);
  const dialog = () => screen.queryByRole("dialog", { name: "Keyboard shortcuts" });
  const openHelp = () =>
    fireEvent.click(screen.getByRole("button", { name: /^Help/ }), { detail: 1 });
  return { stores, dialog, openHelp, projectId: stores.documents.getState().doc.projectId };
}

describe("<HelpMenu />", () => {
  it("? opens the shortcuts when no field has focus, but not while typing", () => {
    const h = setup();
    const name = screen.getByRole("textbox", { name: "Project name" });
    name.focus();
    fireEvent.keyDown(name, { key: "?", shiftKey: true });
    expect(h.dialog()).toBeNull();
    name.blur();
    fireEvent.keyDown(document.body, { key: "?", shiftKey: true });
    expect(h.dialog()).not.toBeNull();
  });

  it("lists every shortcut from the table", () => {
    const h = setup();
    fireEvent.keyDown(document.body, { key: "?" });
    const dialog = within(h.dialog()!);
    for (const group of shortcutGroups(toolList())) {
      expect(dialog.getByRole("heading", { name: group.title })).toBeDefined();
      for (const shortcut of group.shortcuts)
        expect(dialog.getByText(shortcut.label, { selector: "dt" })).toBeDefined();
    }
  });

  it("traps focus, closes on Esc, and gives focus back to Help", async () => {
    const h = setup();
    const help = screen.getByRole("button", { name: /^Help/ });
    help.focus();
    // From the keyboard: Enter on Help opens the menu on its first item.
    fireEvent.click(help, { detail: 0 });
    const item = screen.getByRole("menuitem", { name: /Keyboard shortcuts/ });
    expect(document.activeElement).toBe(item);
    fireEvent.click(item, { detail: 0 });
    await waitFor(() => expect(h.dialog()).not.toBeNull());
    const close = within(h.dialog()!).getByRole("button", { name: "Close" });
    expect(document.activeElement).toBe(close);
    // The close button is all there is to focus: Tab stays on it.
    fireEvent.keyDown(close, { key: "Tab" });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: "Escape" });
    expect(h.dialog()).toBeNull();
    expect(document.activeElement).toBe(help);
  });

  it("links to the source and to a new issue, in new tabs", () => {
    const h = setup();
    h.openHelp();
    const source = screen.getByRole("menuitem", { name: "Source on GitHub" });
    const report = screen.getByRole("menuitem", { name: "Report a problem" });
    expect(source.getAttribute("href")).toBe(REPO_URL);
    for (const link of [source, report]) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toContain("noopener");
    }
    const url = new URL(report.getAttribute("href")!);
    expect(`${url.origin}${url.pathname}`).toBe(`${REPO_URL}/issues/new`);
    const body = url.searchParams.get("body")!;
    expect(body).toContain(`Primo ${APP_VERSION}`);
    expect(body).toContain(`Browser: ${navigator.userAgent}`);
    // Nothing about the project goes in the report.
    expect(body).not.toContain("Secret plans");
    fireEvent.click(source, { detail: 1 });
    expect(screen.queryByRole("menu", { name: "Help" })).toBeNull();
  });

  it("lists every example and opens one as a new project", async () => {
    const h = setup();
    h.openHelp();
    const group = screen.getByRole("group", { name: "Open an example" });
    expect(
      within(group)
        .getAllByRole("menuitem")
        .map((i) => i.textContent),
    ).toEqual(EXAMPLES.map((e) => e.title));
    fireEvent.click(within(group).getByRole("menuitem", { name: "Beach" }), { detail: 1 });
    expect(screen.queryByRole("menu", { name: "Help" })).toBeNull();
    const doc = () => h.stores.documents.getState().doc;
    await waitFor(() => expect(doc().name).toBe("Beach"));
    expect(doc().projectId).not.toBe(h.projectId);
  });

  it("reportProblemUrl fills in only the version and the browser", () => {
    const body = new URL(reportProblemUrl("9.9.9", "TestBrowser/1")).searchParams.get("body");
    expect(body).toContain("Primo 9.9.9");
    expect(body).toContain("Browser: TestBrowser/1");
  });

  it("About shows the version and licence", async () => {
    const h = setup();
    h.openHelp();
    fireEvent.click(screen.getByRole("menuitem", { name: "About Primo" }), { detail: 1 });
    const about = await screen.findByRole("dialog", { name: `Primo ${APP_VERSION}` });
    expect(about.textContent).toContain("MIT License");
    act(() => fireEvent.click(within(about).getByRole("button", { name: "Close" })));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("puts each layer action's shortcut in its tooltip", () => {
    setup();
    const actions = within(screen.getByRole("toolbar", { name: "Layer actions" }));
    expect(actions.getByRole("button", { name: "Group" }).getAttribute("title")).toBe(
      "Group (Ctrl+G)",
    );
    expect(actions.getByRole("button", { name: "Move up" }).getAttribute("title")).toBe(
      "Move up (])",
    );
    expect(actions.getByRole("button", { name: "Delete" }).getAttribute("title")).toBe(
      "Delete (Delete)",
    );
  });

  it("? closes a menu opened with the mouse, so its keys stay in the dialog", () => {
    const h = setup();
    fireEvent.click(screen.getByRole("button", { name: "More shapes" }), { detail: 1 });
    expect(screen.getByRole("menu", { name: "Shapes" })).toBeDefined();
    fireEvent.keyDown(document.body, { key: "?" });
    expect(h.dialog()).not.toBeNull();
    expect(screen.queryByRole("menu", { name: "Shapes" })).toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(h.dialog()!.contains(document.activeElement)).toBe(true);
  });

  it("closes the Help menu when ? opens the dialog over it", () => {
    const h = setup();
    h.openHelp();
    expect(screen.getByRole("menu", { name: "Help" })).toBeDefined();
    fireEvent.keyDown(document.body, { key: "?" });
    expect(h.dialog()).not.toBeNull();
    expect(screen.queryByRole("menu", { name: "Help" })).toBeNull();
  });
});
