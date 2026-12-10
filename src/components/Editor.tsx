import { APP_NAME } from "@/core/brand";

/**
 * Editor layout shell. Each region is a placeholder that later milestones fill
 * in (see docs/IMPLEMENTATION_PLAN.md §9).
 */
export function Editor() {
  return (
    <div className="grid h-full grid-cols-[14rem_1fr_16rem] grid-rows-[3rem_1fr_12rem] gap-px bg-border text-sm">
      <header aria-label="Toolbar" className="col-span-3 flex items-center gap-3 bg-panel px-4">
        <span className="font-semibold tracking-tight">{APP_NAME}</span>
        <span className="text-muted">Drawing tools arrive in M4</span>
      </header>

      <aside aria-label="Layers" className="bg-panel p-3">
        <h2 className="mb-2 font-medium">Layers</h2>
        <p className="text-muted">No shapes yet.</p>
      </aside>

      <main
        aria-label="Canvas"
        className="grid place-items-center overflow-hidden bg-background p-6"
      >
        <svg
          viewBox="0 0 400 300"
          className="aspect-[4/3] max-h-full w-full max-w-3xl bg-white shadow-sm"
          role="img"
          aria-label="Empty artboard"
        />
      </main>

      <aside aria-label="Inspector" className="bg-panel p-3">
        <h2 className="mb-2 font-medium">Inspector</h2>
        <p className="text-muted">Select a shape to edit it.</p>
      </aside>

      <section aria-label="Timeline" className="col-span-3 bg-panel p-3">
        <h2 className="mb-2 font-medium">Timeline</h2>
        <p className="text-muted">Keyframes arrive in M7.</p>
      </section>
    </div>
  );
}
