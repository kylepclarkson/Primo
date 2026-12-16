"use client";

import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
  type RefObject,
} from "react";
import { BOOLEAN_OPS, type BooleanOp } from "@/core/geometry/boolean";
import { BOOLEAN_LABELS, canCombine } from "@/core/model/combine";
import { isAncestorOf, placementOf } from "@/core/model/selectors";
import { moveNode, updateNode } from "@/core/model/tree";
import type { NodeId, SceneNode } from "@/core/model/types";
import { runAction } from "@/editor/commands";
import type { EditorAction } from "@/editor/keymap";
import { formatKeys, keysFor } from "@/editor/shortcuts";
import { dropPlacement, dropZone, layerRows, type DropZone, type LayerRow } from "@/editor/layers";
import { useDocument, useEditorStores, useUi } from "@/store/react";
import { keepFocus } from "../ui/focus";
import { menuItemClass, menuPopupClass, useDismiss } from "../ui/menu";
import { PanelToggle } from "../ui/PanelResizer";

/** Longest layer name accepted when renaming. */
const NAME_MAX = 100;
const INDENT_PX = 14;

const ICONS = {
  eye: "M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12zm10 3a3 3 0 100-6 3 3 0 000 6z",
  eyeOff:
    "M3 3l18 18M10.6 6.1A10 10 0 0112 6c6.5 0 10 6 10 6a17 17 0 01-3 3.6M6.6 6.6C3.8 8.3 2 12 2 12s3.5 6 10 6a10 10 0 004.4-1",
  lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3",
  unlock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 016.8-1.2",
  chevron: "M9 6l6 6-6 6",
  up: "M12 19V5M6 11l6-6 6 6",
  down: "M12 5v14M6 13l6 6 6-6",
  group: "M4 4h6v6H4zM14 14h6v6h-6zM3 3h18v18H3z",
  ungroup: "M4 4h6v6H4zM14 14h6v6h-6z",
  combine: "M4 4h10v6h6v10H10v-6H4z",
  duplicate: "M8 8h12v12H8zM4 16V4h12",
  delete: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
};

function Icon({ d, className = "h-4 w-4" }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const iconButton =
  "grid h-6 w-6 shrink-0 place-items-center rounded text-muted hover:bg-background hover:text-foreground " +
  "disabled:opacity-40 disabled:hover:bg-transparent";

/**
 * The scene tree, top layer first. Click selects (Shift, Ctrl or Cmd adds or
 * removes), double-click renames, the eye and lock toggle visibility and
 * locking, and rows can be dragged to reorder or to move in and out of groups.
 */
export function LayersPanel() {
  const stores = useEditorStores();
  const doc = useDocument((s) => s.doc);
  const selection = useUi((s) => s.selection);
  const [collapsed, setCollapsed] = useState<ReadonlySet<NodeId>>(new Set());
  const [renaming, setRenaming] = useState<NodeId | null>(null);
  const renameInput = useRef<HTMLInputElement>(null);
  const dragged = useRef<NodeId | null>(null);
  const [drop, setDrop] = useState<{ id: NodeId; zone: DropZone } | null>(null);
  const rows = useMemo(() => layerRows(doc, collapsed), [doc, collapsed]);

  const run = (action: EditorAction) => runAction(action, stores);
  const apply = stores.documents.getState().apply;
  const hasSelection = selection.length > 0;
  const hasGroup = selection.some((id) => doc.nodes[id]?.kind === "group");
  const combinable = useMemo(() => canCombine(doc, selection), [doc, selection]);

  const select = (e: MouseEvent, id: NodeId) => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const toggle = e.shiftKey || e.ctrlKey || e.metaKey;
    const next = !toggle
      ? [id]
      : selection.includes(id)
        ? selection.filter((s) => s !== id)
        : [...selection, id];
    stores.ui.getState().select(next);
  };

  const toggle = (id: NodeId, key: "visible" | "locked") =>
    apply((d) => updateNode(d, id, { [key]: !d.nodes[id][key] }));

  const rename = (id: NodeId, value: string) => {
    setRenaming(null);
    const name = value.trim().slice(0, NAME_MAX);
    if (name && name !== doc.nodes[id]?.name) apply((d) => updateNode(d, id, { name }));
  };

  const setOpen = (id: NodeId, open: boolean) => {
    // Collapsing removes the rows inside without a blur: commit a rename there first.
    if (!open && renaming && renaming in doc.nodes && isAncestorOf(doc, id, renaming)) {
      rename(renaming, renameInput.current?.value ?? doc.nodes[renaming].name);
    }
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (open) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Drag and drop. The dragged id is kept here rather than read from the
  // drag data, which browsers hide until the drop.
  const placementFor = (e: DragEvent<HTMLElement>, row: LayerRow) => {
    if (dragged.current === null) return null;
    const box = e.currentTarget.getBoundingClientRect();
    const y = (e.clientY - box.top) / box.height;
    const ratio = Number.isFinite(y) ? y : 0.5;
    const zone = dropZone(ratio, row);
    const placement = dropPlacement(doc, dragged.current, row.id, zone);
    return placement && { zone, placement };
  };
  const onDragStart = (e: DragEvent<HTMLElement>, id: NodeId) => {
    dragged.current = id;
    e.dataTransfer?.setData("text/plain", id);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
  };
  const onDragOver = (e: DragEvent<HTMLElement>, row: LayerRow) => {
    const target = placementFor(e, row);
    if (!target) {
      setDrop(null);
      return;
    }
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    if (drop?.id !== row.id || drop.zone !== target.zone)
      setDrop({ id: row.id, zone: target.zone });
  };
  const onDrop = (e: DragEvent<HTMLElement>, row: LayerRow) => {
    const target = placementFor(e, row);
    const id = dragged.current;
    dragged.current = null;
    setDrop(null);
    if (!target || id === null) return;
    e.preventDefault();
    const { parent, index } = target.placement;
    const current = placementOf(doc, id);
    if (current.parent === parent && current.index === index) return;
    apply((d) => moveNode(d, id, parent, index));
    if (target.zone === "inside") setOpen(row.id, true);
  };
  const onDragEnd = () => {
    dragged.current = null;
    setDrop(null);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* The title and collapse button on one row, as in the Inspector; the
          actions get a row of their own, so nothing wraps at narrow widths. */}
      <div className="-my-1 flex items-center">
        <h2 className="mr-auto text-title font-semibold">Layers</h2>
        <PanelToggle panel="layers" name="layers" side="left" />
      </div>
      <div
        role="toolbar"
        aria-label="Layer actions"
        className="my-2 flex flex-wrap items-center gap-0.5"
      >
        <HeaderButton
          label="Move up"
          icon={ICONS.up}
          disabled={!hasSelection}
          action={{ type: "layer", delta: 1 }}
          run={run}
        />
        <HeaderButton
          label="Move down"
          icon={ICONS.down}
          disabled={!hasSelection}
          action={{ type: "layer", delta: -1 }}
          run={run}
        />
        <HeaderButton
          label="Group"
          icon={ICONS.group}
          disabled={!hasSelection}
          action={{ type: "group" }}
          run={run}
        />
        <HeaderButton
          label="Ungroup"
          icon={ICONS.ungroup}
          disabled={!hasGroup}
          action={{ type: "ungroup" }}
          run={run}
        />
        <CombineMenu disabled={!combinable} onPick={(op) => run({ type: "combine", op })} />
        <HeaderButton
          label="Duplicate"
          icon={ICONS.duplicate}
          disabled={!hasSelection}
          action={{ type: "duplicate" }}
          run={run}
        />
        <HeaderButton
          label="Delete"
          icon={ICONS.delete}
          disabled={!hasSelection}
          action={{ type: "delete" }}
          run={run}
        />
      </div>

      {rows.length === 0 ? (
        <p className="text-muted">Draw a shape to add a layer.</p>
      ) : (
        <ul
          role="tree"
          aria-label="Layer list"
          aria-multiselectable
          className="-mx-1 min-h-0 flex-1 overflow-y-auto"
        >
          {rows.map((row) => (
            <LayerItem
              key={row.id}
              row={row}
              node={doc.nodes[row.id]}
              selected={selection.includes(row.id)}
              renaming={renaming === row.id}
              renameInput={renameInput}
              drop={drop?.id === row.id ? drop.zone : null}
              onSelect={(e) => select(e, row.id)}
              onStartRename={() => setRenaming(row.id)}
              onRename={(value) => rename(row.id, value)}
              onToggle={(key) => toggle(row.id, key)}
              onOpen={(open) => setOpen(row.id, open)}
              onDragStart={(e) => onDragStart(e, row.id)}
              onDragOver={(e) => onDragOver(e, row)}
              onDrop={(e) => onDrop(e, row)}
              onDragEnd={onDragEnd}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

/** A layer action, with its shortcut (from the shortcut table) in the tooltip. */
function HeaderButton(props: {
  label: string;
  icon: string;
  disabled: boolean;
  action: EditorAction;
  run: (action: EditorAction) => void;
}) {
  const keys = keysFor(props.action);
  return (
    <button
      type="button"
      className={iconButton}
      aria-label={props.label}
      title={keys ? `${props.label} (${formatKeys(keys)})` : props.label}
      disabled={props.disabled}
      onMouseDown={keepFocus}
      onClick={() => props.run(props.action)}
    >
      <Icon d={props.icon} />
    </button>
  );
}

/** What each operation does, shown under its name in the Combine menu. */
const COMBINE_HINTS: Record<BooleanOp, string> = {
  union: "Merge into one outline",
  subtract: "Cut the others out of the bottom shape",
  intersect: "Keep only where they all overlap",
  exclude: "Keep where an odd number overlap",
};

/** The Combine menu: replaces the selected shapes with one outline. */
function CombineMenu({ disabled, onPick }: { disabled: boolean; onPick: (op: BooleanOp) => void }) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  // Close for good once disabled, so it can't pop back when it's enabled again.
  if (disabled && open) setOpen(false);
  useDismiss(open, container, close);
  return (
    <div ref={container} className="relative">
      <button
        type="button"
        className={iconButton}
        aria-label="Combine"
        title="Combine shapes"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onMouseDown={keepFocus}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon d={ICONS.combine} />
      </button>
      {open && (
        <div role="menu" aria-label="Combine" className={`${menuPopupClass} top-full left-0 mt-1`}>
          {BOOLEAN_OPS.map((op) => (
            <button
              key={op}
              type="button"
              role="menuitem"
              className={menuItemClass}
              onMouseDown={keepFocus}
              onClick={() => {
                setOpen(false);
                onPick(op);
              }}
            >
              {BOOLEAN_LABELS[op]}
              <span className="block text-xs text-muted">{COMBINE_HINTS[op]}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const dropStyles: Record<DropZone, string> = {
  above: "shadow-[inset_0_2px_0_var(--accent)]",
  below: "shadow-[inset_0_-2px_0_var(--accent)]",
  inside: "outline-2 -outline-offset-2 outline-accent",
};

interface LayerItemProps {
  row: LayerRow;
  node: SceneNode;
  selected: boolean;
  renaming: boolean;
  renameInput: RefObject<HTMLInputElement | null>;
  drop: DropZone | null;
  onSelect(e: MouseEvent): void;
  onStartRename(): void;
  onRename(value: string): void;
  onToggle(key: "visible" | "locked"): void;
  onOpen(open: boolean): void;
  onDragStart(e: DragEvent<HTMLElement>): void;
  onDragOver(e: DragEvent<HTMLElement>): void;
  onDrop(e: DragEvent<HTMLElement>): void;
  onDragEnd(): void;
}

function LayerItem({ row, node, selected, renaming, renameInput, drop, ...on }: LayerItemProps) {
  const dimmed = !node.visible || row.hiddenByParent;
  return (
    <li
      role="treeitem"
      aria-selected={selected}
      aria-level={row.depth + 1}
      aria-expanded={row.hasChildren ? !row.collapsed : undefined}
      aria-label={node.name}
      data-layer-id={row.id}
      draggable={!renaming}
      className={`flex h-7 cursor-default items-center gap-1 rounded pr-1 select-none ${
        selected ? "bg-accent/15" : "hover:bg-background"
      } ${drop ? dropStyles[drop] : ""}`}
      style={{ paddingLeft: 4 + row.depth * INDENT_PX }}
      onClick={on.onSelect}
      onDragStart={on.onDragStart}
      onDragOver={on.onDragOver}
      onDrop={on.onDrop}
      onDragEnd={on.onDragEnd}
    >
      {row.hasChildren ? (
        <button
          type="button"
          className="grid h-4 w-4 shrink-0 place-items-center text-muted"
          aria-label={`${row.collapsed ? "Expand" : "Collapse"} ${node.name}`}
          onMouseDown={keepFocus}
          onClick={(e) => {
            e.stopPropagation();
            on.onOpen(row.collapsed);
          }}
        >
          <Icon
            d={ICONS.chevron}
            className={`h-3 w-3 transition-transform ${row.collapsed ? "" : "rotate-90"}`}
          />
        </button>
      ) : (
        <span className="w-4 shrink-0" />
      )}

      {renaming ? (
        <input
          ref={renameInput}
          aria-label="Layer name"
          defaultValue={node.name}
          maxLength={NAME_MAX}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          className="min-w-0 flex-1 rounded border border-border bg-background px-1 text-foreground focus:outline-2 focus:outline-accent"
          onClick={(e) => e.stopPropagation()}
          onBlur={(e) => on.onRename(e.currentTarget.value)}
          onKeyDown={(e) => {
            // Esc puts the old name back; either way, losing focus commits.
            if (e.key === "Escape") e.currentTarget.value = node.name;
            if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
          }}
        />
      ) : (
        <span
          className={`min-w-0 flex-1 truncate ${dimmed ? "text-muted" : ""} ${row.isGroup ? "font-medium" : ""}`}
          title={`${node.name} (double-click to rename)`}
          onDoubleClick={on.onStartRename}
        >
          {node.name}
        </span>
      )}

      <button
        type="button"
        className={iconButton}
        aria-label={node.visible ? `Hide ${node.name}` : `Show ${node.name}`}
        aria-pressed={!node.visible}
        title={node.visible ? "Hide" : "Show"}
        onMouseDown={keepFocus}
        onClick={(e) => {
          e.stopPropagation();
          on.onToggle("visible");
        }}
      >
        <Icon d={node.visible ? ICONS.eye : ICONS.eyeOff} />
      </button>
      <button
        type="button"
        className={`${iconButton} ${node.locked ? "text-foreground" : ""}`}
        aria-label={node.locked ? `Unlock ${node.name}` : `Lock ${node.name}`}
        aria-pressed={node.locked}
        title={node.locked ? "Unlock" : "Lock"}
        onMouseDown={keepFocus}
        onClick={(e) => {
          e.stopPropagation();
          on.onToggle("locked");
        }}
      >
        <Icon d={node.locked || row.lockedByParent ? ICONS.lock : ICONS.unlock} />
      </button>
    </li>
  );
}
