import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const source = fs.readFileSync("src/lib/product-standards.ts", "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { PRODUCT_TEXT_LIMITS, PRODUCT_IMAGE_LIMITS, productTextErrors, productImageFileError, productImageDimensionError, validateProductImage } = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
const fields = { name: "iPhone 13 · 128 GB", warranty: "3 meses de garantia", description: "Aparelho revisado." };

assert.deepEqual(productTextErrors(fields), {});
assert.deepEqual(productTextErrors({ name: "x".repeat(60) + " · " + "y".repeat(17), warranty: "g".repeat(80), description: "d".repeat(1200) }), {}, "exact text limits remain valid");
assert.ok(productTextErrors({ ...fields, name: "x".repeat(61) + " · 128 GB" }).name, "a model that is too long must be shortened even if the total fits");
const oldName = "Modelo " + "x".repeat(PRODUCT_TEXT_LIMITS.name);
const legacy = { ...fields, name: oldName };
assert.ok(productTextErrors(legacy).name);
assert.equal(legacy.name, oldName, "existing names are reported, never silently truncated");
assert.ok(productTextErrors({ ...fields, warranty: "g".repeat(81) }).warranty);
assert.ok(productTextErrors({ ...fields, description: "d".repeat(1201) }).description);
assert.ok(productTextErrors({ ...fields, name: "  " }).name);

for (const type of ["image/jpeg", "image/png", "image/webp"]) assert.equal(productImageFileError({ size: PRODUCT_IMAGE_LIMITS.bytes, type }), null);
for (const file of [{ size: 0, type: "image/jpeg" }, { size: -1, type: "image/jpeg" }, { size: 100, type: "image/svg+xml" }, { size: PRODUCT_IMAGE_LIMITS.bytes + 1, type: "image/webp" }]) assert.ok(productImageFileError(file));
for (const [width, height] of [[500, 500], [1000, 1000], [1200, 750], [600, 1000]]) assert.equal(productImageDimensionError(width, height), null, "valid rectangular images do not get cropped or rejected");
for (const [width, height] of [[499, 1000], [1000, 499], [0, 0], [NaN, 1000], [500.5, 1000]]) assert.ok(productImageDimensionError(width, height));

// Browser decoding must finish before upload can proceed and must release its
// temporary URL both on success and when a corrupt or undersized file is rejected.
const originalImage = globalThis.Image;
const originalCreate = URL.createObjectURL;
const originalRevoke = URL.revokeObjectURL;
let created = 0;
const revoked = [];
let decoded = { width: 1000, height: 1000, broken: false };
try {
  URL.createObjectURL = () => "blob:local-check-" + ++created;
  URL.revokeObjectURL = value => revoked.push(value);
  globalThis.Image = class {
    set src(_value) {
      this.naturalWidth = decoded.width;
      this.naturalHeight = decoded.height;
      queueMicrotask(() => decoded.broken ? this.onerror() : this.onload());
    }
  };
  const file = { size: 2000, type: "image/png" };
  assert.deepEqual(await validateProductImage(file), { width: 1000, height: 1000 });
  decoded = { width: 800, height: 499, broken: false };
  await assert.rejects(() => validateProductImage(file), /800 × 499/);
  decoded = { width: 0, height: 0, broken: true };
  await assert.rejects(() => validateProductImage(file), /Não foi possível abrir/);
  const beforeInvalid = created;
  await assert.rejects(() => validateProductImage({ size: 100, type: "text/plain" }), /JPG, PNG ou WebP/);
  assert.equal(created, beforeInvalid, "unsupported files never reach browser decoding");
  assert.deepEqual(revoked, ["blob:local-check-1", "blob:local-check-2", "blob:local-check-3"]);
} finally {
  URL.createObjectURL = originalCreate;
  URL.revokeObjectURL = originalRevoke;
  if (originalImage === undefined) delete globalThis.Image;
  else globalThis.Image = originalImage;
}

console.log("Product standards passed: text limits, untouched legacy values, image minimums, file size/type and decode URL cleanup.");
