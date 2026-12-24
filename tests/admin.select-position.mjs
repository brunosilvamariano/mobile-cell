import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const code = ts.transpileModule(fs.readFileSync("src/features/admin/admin-select-position.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { selectMenuPosition, selectMenuWidth } = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
const viewport = { left: 0, top: 0, width: 1440, height: 900 };
const rect = (overrides = {}) => ({ left: 900, top: 400, bottom: 445, width: 300, ...overrides });
const below = selectMenuPosition(rect(), viewport, 212);
assert.equal(below.above, false); assert.equal(below.top, 451); assert.equal(below.maxHeight, 212); assert.equal(below.scrollBy, 0);

// A five-option payment selector near the drawer footer should be brought up
// enough to leave its options below, instead of flipping above the field.
const footerViewport = { ...viewport, bottomLimit: 780 };
const scrolling = selectMenuPosition(rect({ top: 650, bottom: 695 }), footerViewport, 212, 600);
assert.equal(scrolling.above, false); assert.equal(scrolling.scrollBy, 133); assert.equal(scrolling.top, 568); assert.equal(scrolling.maxHeight, 212);
assert.equal(scrolling.top + scrolling.maxHeight, footerViewport.bottomLimit);

// When content cannot scroll further, a useful short list below is retained.
const shortBelow = selectMenuPosition(rect({ top: 640, bottom: 685 }), footerViewport, 212);
assert.equal(shortBelow.above, false); assert.equal(shortBelow.maxHeight, 89); assert.equal(shortBelow.top, 691);

// The upward fallback is reserved for a truly unusable area below the field.
const fallback = selectMenuPosition(rect({ top: 720, bottom: 765 }), footerViewport, 212);
assert.equal(fallback.above, true); assert.equal(fallback.top, 502); assert.equal(fallback.maxHeight, 212);
const partialScroll = selectMenuPosition(rect({ top: 720, bottom: 765 }), footerViewport, 212, 100);
assert.equal(partialScroll.above, false); assert.equal(partialScroll.scrollBy, 100); assert.equal(partialScroll.maxHeight, 109);

// A mobile keyboard/panned viewport uses its visible rectangle, not innerHeight.
const mobile = { left: 20, top: 120, width: 340, height: 400, bottomLimit: 500 };
const narrow = selectMenuPosition(rect({ left: 320, top: 330, bottom: 375, width: 500 }), mobile, 500, 300);
assert.equal(narrow.width, 316); assert.equal(narrow.left, 32); assert.equal(narrow.above, false);
assert.ok(narrow.top >= mobile.top + 12); assert.ok(narrow.top + narrow.maxHeight <= 500);
assert.ok(narrow.scrollBy <= 198, "automatic scrolling must leave the trigger visible");
assert.equal(selectMenuWidth(1000, 100), 76);

const offscreen = selectMenuPosition(rect({ top: -90, bottom: -45 }), viewport, 212);
assert.equal(offscreen.visible, false, "scrolling the field out of view should close its popup");
const nearlyFull = selectMenuPosition(rect({ top: 24, bottom: 69 }), { left: 0, top: 0, width: 180, height: 100 }, 212, 900);
assert.ok(nearlyFull.scrollBy <= 12, "opening must not scroll the trigger above the visible top edge");
assert.ok(nearlyFull.width <= 156); assert.ok(nearlyFull.maxHeight >= 0);

console.log("Admin select placement checks passed: downward opening, drawer scroll, footer and mobile viewport bounds, narrow layouts and upward fallback.");
