import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const compile = source => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const moduleUrl = source => "data:text/javascript;base64," + Buffer.from(compile(source)).toString("base64");
const typesUrl = moduleUrl(fs.readFileSync("src/lib/store/types.ts", "utf8"));
const code = compile(fs.readFileSync("src/lib/store/resolve.ts", "utf8")).replace('from "./types"', "from " + JSON.stringify(typesUrl));
const { normalizeStoreHost, publicStoreConfig, resolveStoreForHost } = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const legacy = "00000000-0000-4000-8000-000000000001";
const base = { slug: "loja", logo_path: null, phone: "", instagram: "", directions: "", google_reviews: "", address: "", city: "", hours: "", email: "" };
const a = { ...base, id: A, name: "Loja A", domain: "loja-a.example", phone: "5547999999999" };
const b = { ...base, id: B, name: "Loja B", domain: "loja-b.example" };
const storageUrl = path => "https://storage.example/brand-assets/" + path;
const lookup = (overrides = {}) => ({ byDomain: async host => [a, b].find(row => row.domain === host) || null, byId: async id => [a, b].find(row => row.id === id) || null, storageUrl, ...overrides });
let groups = 0;
async function test(name, run) { await run(); groups++; }

await test("strict Host normalization rejects URLs, proxy lists and executable input", async () => {
  assert.equal(normalizeStoreHost("LOJA-A.EXAMPLE:443"), "loja-a.example");
  assert.equal(normalizeStoreHost("loja-a.example."), "loja-a.example");
  assert.equal(normalizeStoreHost("localhost:3000"), "localhost");
  assert.equal(normalizeStoreHost("[::1]:3000"), "[::1]");
  for (const host of [null, "", " loja-a.example", "https://loja-a.example", "user@loja-a.example", "loja-a.example/path", "loja-a.example?store=" + A, "loja-a.example,loja-b.example", "loja-a.example#x", "loja-a.example%00", "loja-a.example:99999", "loja-a.example:0", "a..example", "-a.example", "a-.example", "[::2]:3000"])
    assert.equal(normalizeStoreHost(host), null, String(host));
});
await test("interleaved requests select their own domain and public contact", async () => {
  const rows = await Promise.all([resolveStoreForHost(a.domain, lookup()), resolveStoreForHost(b.domain, lookup()), resolveStoreForHost(a.domain, lookup())]);
  assert.deepEqual(rows.map(row => row.id), [A, B, A]);
  assert.deepEqual(rows.map(row => row.phone), [a.phone, "", a.phone]);
  assert.ok(rows.every(row => !row.isLegacy));
});
await test("unknown domains never inherit the configured preview store", async () => {
  let fallbackReads = 0;
  const resolver = lookup({ previewStoreId: A, previewHosts: ["own-deployment.vercel.app"], byId: async () => { fallbackReads++; return a; } });
  for (const host of ["unknown.example", "another.vercel.app", "own-deployment.vercel.app.attacker.example", "localhost:3000"])
    assert.equal(await resolveStoreForHost(host, resolver), null);
  assert.equal(fallbackReads, 0);
});
await test("registered domain wins over a different deployment preview ID", async () => {
  let fallbackReads = 0;
  const row = await resolveStoreForHost(a.domain, lookup({ previewStoreId: B, previewHosts: [a.domain], byId: async () => { fallbackReads++; return b; } }));
  assert.equal(row.id, A); assert.equal(fallbackReads, 0);
});
await test("explicit previews work only for the exact host or development localhost", async () => {
  const resolver = lookup({ previewStoreId: A, previewHosts: ["own-deployment.vercel.app"] });
  assert.equal((await resolveStoreForHost("own-deployment.vercel.app", resolver)).id, A);
  assert.equal((await resolveStoreForHost("127.0.0.1:3000", { ...resolver, localPreview: true })).id, A);
  assert.equal(await resolveStoreForHost("localhost.attacker.example", { ...resolver, localPreview: true }), null);
  assert.equal(await resolveStoreForHost("localhost:3000", { ...resolver, localPreview: true, previewStoreId: "invalid" }), null);
  assert.equal(await resolveStoreForHost("own-deployment.vercel.app", { ...resolver, byId: async () => b }), null);
});
await test("database failures and inconsistent mappings cannot become another storefront", async () => {
  await assert.rejects(resolveStoreForHost(a.domain, lookup({ byDomain: async () => { throw Error("unavailable"); }, previewStoreId: B, previewHosts: [a.domain] })));
  await assert.rejects(resolveStoreForHost(a.domain, lookup({ byDomain: async () => b })));
});
await test("new shops use neutral identity and no Auria contact or assets", async () => {
  const result = publicStoreConfig(b, storageUrl);
  assert.equal(result.name, "Loja B"); assert.equal(result.logoUrl, "/store-placeholder.svg"); assert.equal(result.iconUrl, "/store-placeholder.svg");
  for (const key of ["phone", "instagram", "directions", "googleReviews", "address", "city", "hours", "email"]) assert.equal(result[key], "");
  assert.ok(!JSON.stringify(result).includes("auria"));
  const ownLogo = `${B}/logos/cccccccc-cccc-4ccc-8ccc-cccccccccccc.webp`;
  assert.equal(publicStoreConfig({ ...b, logo_path: ownLogo }, storageUrl).logoUrl, storageUrl(ownLogo));
  assert.equal(publicStoreConfig({ ...a, logo_path: ownLogo }, storageUrl).logoPath, null);
  assert.equal(publicStoreConfig({ ...b, logo_path: "logos/cccccccc-cccc-4ccc-8ccc-cccccccccccc.webp" }, storageUrl).logoPath, null);
});
await test("Auria identity compatibility is restricted to its existing UUID", async () => {
  const result = publicStoreConfig({ ...a, id: legacy, name: "Áuria Mobile" }, storageUrl);
  assert.equal(result.isLegacy, true); assert.equal(result.logoUrl, "/auria-mobile/logo.svg"); assert.equal(result.iconUrl, "/auria-mobile/icon.svg");
  assert.equal(publicStoreConfig({ ...a, name: "Áuria Mobile" }, storageUrl).isLegacy, false);
});
await test("malformed public contacts never create executable or credential-bearing links", async () => {
  const result = publicStoreConfig({ ...b, phone: "javascript:bad", instagram: "javascript:alert(1)", directions: "https://user:password@evil.example", google_reviews: "http://evil.example", email: "user@example.com\nheader" }, storageUrl);
  for (const key of ["phone", "instagram", "directions", "googleReviews", "email"]) assert.equal(result[key], "");
  assert.throws(() => publicStoreConfig({ ...b, id: "invalid" }, storageUrl));
});

// Execute the actual catalog query against a tiny in-memory Data API substitute.
await test("catalog reads apply store_id and never use legacy mock products on failure", async () => {
  const originalEnv = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY };
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.example"; process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "publishable-test";
  let failure = false;
  const data = [{ id: "phone-a", store_id: A, name: "Phone A", photos: [] }, { id: "phone-b", store_id: B, name: "Phone B", photos: [] }];
  globalThis.__storeCatalogTest = {
    createClient: () => ({ from: table => {
      assert.equal(table, "store_catalog"); let filters = [];
      const query = { select: () => query, eq: (key, value) => { filters.push([key, value]); return query; }, order: async () => ({ data: data.filter(row => filters.every(([key, value]) => row[key] === value)), error: failure ? { message: "test failure" } : null }) };
      return query;
    } }),
    getRequestStore: async () => publicStoreConfig(a, storageUrl),
  };
  try {
    const source = fs.readFileSync("src/lib/supabase/catalog.ts", "utf8")
      .replace('import { createClient } from "@supabase/supabase-js";', "const { createClient } = globalThis.__storeCatalogTest;")
      .replace('import { getRequestStore } from "@/lib/store/server";', "const { getRequestStore } = globalThis.__storeCatalogTest;")
      .replace('import { withCurrentProductImages } from "@/lib/product-images";', "const withCurrentProductImages = value => value;");
    const { getPublicCatalog } = await import(moduleUrl(source));
    assert.deepEqual((await getPublicCatalog(publicStoreConfig(a, storageUrl))).map(row => row.id), ["phone-a"]);
    assert.deepEqual((await getPublicCatalog(publicStoreConfig(b, storageUrl))).map(row => row.id), ["phone-b"]);
    failure = true; await assert.rejects(getPublicCatalog(publicStoreConfig(b, storageUrl)));
    delete process.env.NEXT_PUBLIC_SUPABASE_URL; await assert.rejects(getPublicCatalog(publicStoreConfig(b, storageUrl)));
  } finally {
    delete globalThis.__storeCatalogTest;
    for (const [key, value] of [["NEXT_PUBLIC_SUPABASE_URL", originalEnv.url], ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", originalEnv.key]]) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});

console.log(`Store domain and catalog isolation passed (${groups} scenario groups).`);
