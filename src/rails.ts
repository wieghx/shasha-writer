export const RAIL_KEY = "shasha-writer.rails";

export const SHELF_DEFAULT = 280;
export const ASSIST_DEFAULT = 300;
export const RAIL_MIN = 200;
export const RAIL_MAX = 520;
/** 拖过这条线就收起，松开后记住收起前的宽度。 */
export const RAIL_COLLAPSE_AT = 160;
export const RAIL_STRIP = 36;

export type RailSide = "shelf" | "assist";

export type RailLayout = {
  shelf: number;
  assist: number;
  shelfOpen: boolean;
  assistOpen: boolean;
};

export function defaultRails(): RailLayout {
  return {
    shelf: SHELF_DEFAULT,
    assist: ASSIST_DEFAULT,
    shelfOpen: true,
    assistOpen: true,
  };
}

export function clampRail(width: number): number {
  if (!Number.isFinite(width)) return RAIL_MIN;
  return Math.min(RAIL_MAX, Math.max(RAIL_MIN, Math.round(width)));
}

export function parseRails(raw: string | null): RailLayout {
  if (!raw) return defaultRails();
  try {
    const value = JSON.parse(raw) as Partial<RailLayout>;
    return {
      shelf: clampRail(typeof value.shelf === "number" ? value.shelf : SHELF_DEFAULT),
      assist: clampRail(typeof value.assist === "number" ? value.assist : ASSIST_DEFAULT),
      shelfOpen: value.shelfOpen !== false,
      assistOpen: value.assistOpen !== false,
    };
  } catch {
    return defaultRails();
  }
}

export function railColumn(open: boolean, width: number): string {
  return open ? `${clampRail(width)}px` : `${RAIL_STRIP}px`;
}

export function widthFromPointer(side: RailSide, clientX: number, bounds: { left: number; right: number }): number {
  return side === "shelf" ? clientX - bounds.left : bounds.right - clientX;
}

/** 拖动中的宽度。低于收起线时变成细条，其余限制在最大宽度内，最小宽度留到松手再吸回去。 */
export function railWidthDuringDrag(raw: number): number {
  if (!Number.isFinite(raw) || raw < RAIL_COLLAPSE_AT) return RAIL_STRIP;
  if (raw > RAIL_MAX) return RAIL_MAX;
  return Math.round(raw);
}

export function layoutAfterDrag(current: RailLayout, side: RailSide, raw: number): RailLayout {
  if (!Number.isFinite(raw) || raw < RAIL_COLLAPSE_AT) {
    return side === "shelf" ? { ...current, shelfOpen: false } : { ...current, assistOpen: false };
  }
  const width = clampRail(raw);
  return side === "shelf"
    ? { ...current, shelf: width, shelfOpen: true }
    : { ...current, assist: width, assistOpen: true };
}
