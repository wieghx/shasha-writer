import { useRef, type RefObject } from "react";
import {
  ASSIST_DEFAULT,
  RAIL_MAX,
  RAIL_MIN,
  SHELF_DEFAULT,
  layoutAfterDrag,
  railColumn,
  railWidthDuringDrag,
  widthFromPointer,
  type RailLayout,
  type RailSide,
} from "./rails";

const STEP = 16;

export function RailEdge({
  side,
  layout,
  workspaceRef,
  onCommit,
  onToggle,
}: {
  side: RailSide;
  layout: RailLayout;
  workspaceRef: RefObject<HTMLDivElement | null>;
  onCommit: (next: RailLayout) => void;
  onToggle: () => void;
}) {
  const drag = useRef<{ bounds: { left: number; right: number }; x: number } | null>(null);
  const open = side === "shelf" ? layout.shelfOpen : layout.assistOpen;
  const width = side === "shelf" ? layout.shelf : layout.assist;
  const label = side === "shelf" ? "书栏宽度" : "写作栏宽度";
  const foldLabel = open
    ? side === "shelf"
      ? "收起书栏"
      : "收起写作栏"
    : side === "shelf"
      ? "展开书栏"
      : "展开写作栏";

  function apply(raw: number) {
    onCommit(layoutAfterDrag(layout, side, raw));
  }

  function preview(raw: number) {
    const workspace = workspaceRef.current;
    if (!workspace) return;
    const column = side === "shelf" ? "--shelf-w" : "--assist-w";
    workspace.style.setProperty(column, `${railWidthDuringDrag(raw)}px`);
    workspace.dataset.drag = side;
  }

  function restore() {
    const workspace = workspaceRef.current;
    if (!workspace) return;
    delete workspace.dataset.drag;
    const column = side === "shelf" ? "--shelf-w" : "--assist-w";
    const open = side === "shelf" ? layout.shelfOpen : layout.assistOpen;
    const value = side === "shelf" ? layout.shelf : layout.assist;
    workspace.style.setProperty(column, railColumn(open, value));
  }

  return (
    <>
      {open ? (
        <div
          className={`sash sash-${side}`}
          role="separator"
          aria-orientation="vertical"
          aria-label={label}
          aria-valuemin={RAIL_MIN}
          aria-valuemax={RAIL_MAX}
          aria-valuenow={width}
          tabIndex={0}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            const workspace = workspaceRef.current;
            if (!workspace) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            const rect = workspace.getBoundingClientRect();
            drag.current = { bounds: { left: rect.left, right: rect.right }, x: event.clientX };
          }}
          onPointerMove={(event) => {
            if (!drag.current) return;
            preview(widthFromPointer(side, event.clientX, drag.current.bounds));
          }}
          onPointerUp={(event) => {
            if (!drag.current) return;
            const moved = Math.abs(event.clientX - drag.current.x) >= 3;
            const raw = widthFromPointer(side, event.clientX, drag.current.bounds);
            drag.current = null;
            if (!moved) {
              restore();
              return;
            }
            delete workspaceRef.current?.dataset.drag;
            apply(raw);
          }}
          onPointerCancel={() => {
            drag.current = null;
            restore();
          }}
          onDoubleClick={() => {
            apply(side === "shelf" ? SHELF_DEFAULT : ASSIST_DEFAULT);
          }}
          onKeyDown={(event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            const toward = event.key === "ArrowRight" ? STEP : -STEP;
            const signed = side === "shelf" ? toward : -toward;
            apply(width + signed);
          }}
        />
      ) : null}
      <button
        type="button"
        className={`rail-fold rail-fold-${side}`}
        aria-expanded={open}
        aria-label={foldLabel}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={onToggle}
      >
        <svg viewBox="0 0 8 12" width="8" height="12" aria-hidden="true">
          <path
            d="M6 1 L2 6 L6 11"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    </>
  );
}
