/** Classes for the toolbar's icon buttons. `aria-pressed` marks the active tool. */
export const toolButton =
  "grid h-8 min-w-8 place-items-center rounded px-1.5 text-foreground hover:bg-background " +
  "disabled:opacity-40 disabled:hover:bg-transparent aria-pressed:bg-accent aria-pressed:text-on-accent";

/** A 24×24 outline icon in the toolbar's style. */
export function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinejoin="round" />
    </svg>
  );
}
