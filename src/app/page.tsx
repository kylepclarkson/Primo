import { Suspense } from "react";
import { BrowserOnlyEditor } from "@/components/BrowserOnlyEditor";

export default function Page() {
  return (
    <Suspense
      fallback={
        <div className="grid h-full place-items-center text-sm text-muted">Loading editor…</div>
      }
    >
      <BrowserOnlyEditor />
    </Suspense>
  );
}
