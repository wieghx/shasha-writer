import assert from "node:assert/strict";
import test from "node:test";
import {
  ASSIST_DEFAULT,
  RAIL_MAX,
  RAIL_MIN,
  RAIL_STRIP,
  SHELF_DEFAULT,
  clampRail,
  defaultRails,
  layoutAfterDrag,
  parseRails,
  railColumn,
  railWidthDuringDrag,
  widthFromPointer,
} from "./rails.ts";

test("a missing rail layout stays at the desk defaults", () => {
  assert.deepEqual(parseRails(null), defaultRails());
  assert.deepEqual(parseRails(""), defaultRails());
  assert.deepEqual(parseRails("{"), defaultRails());
  assert.equal(defaultRails().shelf, SHELF_DEFAULT);
  assert.equal(defaultRails().assist, ASSIST_DEFAULT);
});

test("saved rail widths stay inside the desk and a closed side stays closed", () => {
  const layout = parseRails('{"shelf":900,"assist":10,"shelfOpen":false,"assistOpen":true}');
  assert.equal(layout.shelf, RAIL_MAX);
  assert.equal(layout.assist, RAIL_MIN);
  assert.equal(layout.shelfOpen, false);
  assert.equal(layout.assistOpen, true);
  assert.equal(clampRail(Number.NaN), RAIL_MIN);
});

test("dragging the edge follows the pointer until it collapses", () => {
  assert.equal(widthFromPointer("shelf", 420, { left: 100, right: 900 }), 320);
  assert.equal(widthFromPointer("assist", 700, { left: 100, right: 900 }), 200);
  assert.equal(railWidthDuringDrag(80), RAIL_STRIP);
  assert.equal(railWidthDuringDrag(240), 240);
  assert.equal(railWidthDuringDrag(800), RAIL_MAX);
  assert.equal(railColumn(false, 280), `${RAIL_STRIP}px`);
  assert.equal(railColumn(true, 280), "280px");
});

test("letting go below the line closes that side and keeps the old width", () => {
  const current = defaultRails();
  const closed = layoutAfterDrag(current, "shelf", 40);
  assert.equal(closed.shelfOpen, false);
  assert.equal(closed.shelf, SHELF_DEFAULT);
  assert.equal(closed.assistOpen, true);
  const resized = layoutAfterDrag(current, "assist", 180);
  assert.equal(resized.assistOpen, true);
  assert.equal(resized.assist, RAIL_MIN);
});
