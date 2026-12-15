"use client";

import { useEffect, useRef, useState, type CSSProperties, type SyntheticEvent } from "react";
import { worldMatrix, textEditable } from "@/core/model/selectors";
import type { NodeId } from "@/core/model/types";
import { isGradient } from "@/core/model/paint";
import { shapes } from "@/core/shapes";
import { FONT_STACKS, type TextGeometry } from "@/core/shapes/text";
import { isBlankText, removeIfBlank, setShapeParam } from "@/editor/shape-edit";
import { useDocument, useEditorStores, useUi } from "@/store/react";

const ALIGN = { start: "left", middle: "center", end: "right" } as const;

/** Keep the press, click or double-click in the field away from the canvas's tools. */
const stop = (e: SyntheticEvent) => e.stopPropagation();

/**
 * Text being typed on the canvas (`ui.textEdit`): a text field laid exactly
 * over the shape's text, in its font, size, colour and transform, with the
 * text itself hidden while it shows. Each keystroke changes the document
 * (measured, keeping the anchored end still), and the whole edit is one
 * undo step. Enter, or clicking anywhere else, keeps it (deleting the text if
 * it was left blank); Escape takes it back.
 */
export function TextEditOverlay() {
  const id = useUi((s) => s.textEdit);
  const draft = useUi((s) => s.textDraft);
  if (id) return <TextEditor key={id} id={id} />;
  // Blanked in the Inspector: show it gone, as it will be when the field is left.
  if (draft && isBlankText(draft.text)) return <HideText id={draft.nodeId} />;
  return null;
}

/** Hides a shape's text on the canvas (the scene's own element, not its hit area). */
const HideText = ({ id }: { id: NodeId }) => (
  <style>{`.primo-canvas text[data-node-id="${id}"] { visibility: hidden; }`}</style>
);

function TextEditor({ id }: { id: NodeId }) {
  const stores = useEditorStores();
  const doc = useDocument((s) => s.doc);
  const input = useRef<HTMLInputElement>(null);
  /** Close the edit, keeping it or (`cancel`) taking it back. Set while the editor is open. */
  const finishRef = useRef<(cancel: boolean) => void>(() => {});
  const editable = textEditable(doc, id);
  const key = editable?.key ?? "";
  const [text, setText] = useState(() =>
    editable ? String((editable.node.geometry as Record<string, unknown>)[key]) : "",
  );
  /** What the field holds, for finishing (it may be blank, which the document can't hold). */
  const typed = useRef(text);

  useEffect(() => {
    const { documents, ui } = stores;
    let open = true;
    /** Close this edit's undo step, keeping or (`cancel`) taking back the typing. */
    const close = (cancel: boolean) => {
      if (!open) return false;
      open = false;
      if (cancel) documents.getState().cancelGesture();
      else documents.getState().endGesture();
      return true;
    };
    /**
     * Close the undo step and stop editing (Enter, Escape, a blur, or ended
     * from outside). Text left blank can't be kept (SVG would show nothing),
     * so it's deleted, in the same undo step.
     */
    const finish = (cancel: boolean) => {
      if (!open) return;
      if (!cancel && isBlankText(typed.current)) {
        open = false; // the deletion ends editing too: don't finish twice
        documents.getState().apply((d) => removeIfBlank(d, id, typed.current));
        open = true;
      }
      if (close(cancel) && ui.getState().textEdit === id) ui.getState().exitTextEdit();
    };
    documents.getState().beginGesture();
    // Ended from outside (a click elsewhere, another selection, a tool):
    // close the edit right away, before whatever ended it starts its own change.
    const unsubscribe = ui.subscribe((s) => {
      if (s.textEdit !== id) finish(false);
    });
    finishRef.current = finish;
    input.current?.focus();
    input.current?.select();
    // Unmounting closes the undo step but doesn't stop editing: in development
    // React unmounts and mounts every component once more on purpose (Strict
    // Mode), and the editor must come straight back.
    return () => {
      unsubscribe();
      close(false);
    };
  }, [stores, id]);

  if (!editable) return null;
  const g = editable.node.geometry as TextGeometry;
  const def = shapes.get(editable.node.shape);
  const box = def.bounds(g);
  const { a, b, c, d, e, f } = worldMatrix(doc, id);
  // Room for the caret past either end.
  const pad = g.fontSize / 2;
  const fill = editable.node.style.fill;
  const color = isGradient(fill) ? (fill.stops[0]?.color ?? "currentColor") : fill;
  const style: CSSProperties = {
    boxSizing: "border-box",
    width: "100%",
    height: "100%",
    margin: 0,
    padding: `0 ${pad}px`,
    border: "none",
    outline: "none",
    background: "transparent",
    font: `${g.fontWeight} ${g.fontSize}px ${FONT_STACKS[g.fontFamily]}`,
    lineHeight: `${box.height}px`,
    textAlign: ALIGN[g.anchor],
    color: color === "none" ? "transparent" : color,
    caretColor: color === "none" ? "currentColor" : color,
  };

  return (
    <g data-overlay="text-edit" transform={`matrix(${a} ${b} ${c} ${d} ${e} ${f})`}>
      {/* The field shows the text instead. */}
      <HideText id={id} />
      <foreignObject
        x={box.x - pad}
        y={box.y}
        width={box.width + 2 * pad}
        height={box.height}
        overflow="visible"
      >
        <input
          ref={input}
          type="text"
          aria-label="Edit text"
          spellCheck={false}
          style={style}
          value={text}
          onChange={(ev) => {
            const value = ev.target.value;
            setText(value);
            typed.current = value;
            // The Inspector shows what's typed, even what the document can't hold yet (blank).
            stores.ui.getState().setTextDraft({ nodeId: id, text: value });
            stores.documents.getState().apply((dd) => setShapeParam(dd, id, key, value));
          }}
          onKeyDown={(ev) => {
            if (ev.key === "Enter" || ev.key === "Escape") {
              ev.preventDefault();
              finishRef.current(ev.key === "Escape");
            }
          }}
          onBlur={() => finishRef.current(false)}
          onPointerDown={stop}
          onMouseDown={stop}
          onDoubleClick={stop}
        />
      </foreignObject>
    </g>
  );
}
