import assert from "node:assert/strict";
import http from "node:http";
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { once } from "node:events";

// Local-only Data API fixture. No production database, Auth account or customer is changed.
const require = createRequire(import.meta.url);
const port = Number(process.env.STORE_TEST_PORT || 3107);
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", E = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const defaults = { slug: "loja", logo_path: null, phone: "", instagram: "", directions: "", google_reviews: "", address: "", city: "", hours: "", email: "" };
const stores = [
  { ...defaults, id: A, name: "Loja Alfa · Teste local", domain: "loja-alfa.example", phone: "5547990001111" },
  { ...defaults, id: B, name: "Loja Beta · Teste local", domain: "127.0.0.2", phone: "5547990002222" },
  { ...defaults, id: E, name: "Loja Vazia · Teste local", domain: "127.0.0.3" },
];
const product = (id, store_id, price) => ({ id, store_id, name: "iPhone 13 · 128 GB", category: "Seminovo", photos: ["/products/iphone-13.webp"], description: "", price, installment: 20000, months: 12, warranty: "3 meses de garantia", colors: [], color_photos: {}, battery_health: 90 });
const products = [product("alfa-phone", A, 123400), product("beta-phone", B, 234500)];
let writes = 0, next, stopping = false, output = "";
const fixture = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://fixture");
  const send = (status, body) => { res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
  if (req.method === "OPTIONS") return send(200, {});
  let input = ""; for await (const chunk of req) input += chunk;
  let args = {}; try { args = input ? JSON.parse(input) : {}; } catch { return send(400, {}); }
  if (url.pathname === "/rest/v1/rpc/resolve_storefront") return send(200, stores.filter(store => store.domain === args.p_domain));
  if (url.pathname === "/rest/v1/rpc/storefront_config") return send(200, stores.filter(store => store.id === args.p_store_id));
  if (url.pathname === "/rest/v1/store_catalog") {
    const id = url.searchParams.get("store_id")?.replace(/^eq\./, "");
    return send(200, products.filter(p => p.store_id === id));
  }
  if (/^\/rest\/v1\/(rpc\/tenant_|tenant_|store_memberships)/.test(url.pathname)) {
    if (req.method !== "GET") writes++;
    return send(401, { message: "Fixture requires store authentication" });
  }
  return send(401, { message: "No authenticated fixture session" });
});
await new Promise((resolve, reject) => { fixture.once("error", reject); fixture.listen(0, "127.0.0.1", resolve); });
const dataUrl = `http://127.0.0.1:${fixture.address().port}`;

async function stop() {
  if (stopping) return; stopping = true;
  if (next && next.exitCode === null) {
    const exited = once(next, "exit");
    // Only the child created by this test and its own worker processes are stopped.
    if (process.platform === "win32") { try { execFileSync("taskkill.exe", ["/PID", String(next.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }); } catch { next.kill(); } }
    else next.kill();
    await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 4000))]);
  }
  fixture.closeAllConnections(); await new Promise(resolve => fixture.close(resolve));
}
process.on("SIGINT", () => { void stop().then(() => process.exit(0)); });
process.on("SIGTERM", () => { void stop().then(() => process.exit(0)); });

function request(host, path = "/", extra = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: "127.0.0.1", port, path, method: extra.method || "GET", headers: { Host: host + ":" + port, ...extra.headers } }, res => {
      let text = ""; res.setEncoding("utf8"); res.on("data", chunk => { text += chunk; }); res.on("end", () => resolve({ status: res.statusCode, body: text, headers: res.headers }));
    });
    req.setTimeout(60000, () => req.destroy(Error("Local storefront timed out"))); req.on("error", reject); if (extra.body) req.write(extra.body); req.end();
  });
}
try {
  next = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "--webpack", "--port", String(port)], {
    cwd: process.cwd(), windowsHide: true,
    env: { ...process.env, STOREFRONT_BUILD_DIRECTORY: "isolated", NEXT_PUBLIC_SUPABASE_URL: dataUrl, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "publishable-local-fixture", SUPABASE_SECRET_KEY: "", STOREFRONT_STORE_ID: A, VERCEL_URL: "", VERCEL_BRANCH_URL: "", VERCEL_PROJECT_PRODUCTION_URL: "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const append = chunk => { output = (output + chunk).slice(-5000); };
  next.stdout.on("data", append); next.stderr.on("data", append);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { clearInterval(check); reject(Error("Local Next server did not start")); }, 60000);
    const check = setInterval(() => {
      if (/Ready in/.test(output)) { clearTimeout(timer); clearInterval(check); resolve(); }
      else if (next.exitCode !== null) { clearTimeout(timer); clearInterval(check); reject(Error("Local Next server exited")); }
    }, 100);
  });
  const rows = await Promise.all([request("loja-alfa.example"), request("127.0.0.2"), request("loja-alfa.example", "/?store_id=" + B)]);
  for (const [i, row] of rows.entries()) {
    assert.equal(row.status, 200, "store HTTP " + i);
    const expected = i === 1 ? stores[1] : stores[0], other = i === 1 ? stores[0] : stores[1];
    assert.ok(row.body.includes(expected.name), "own store identity"); assert.ok(!row.body.includes(other.name), "no other store identity");
    assert.ok(row.body.includes(expected.phone), "own WhatsApp"); assert.ok(!row.body.includes(other.phone), "no other WhatsApp");
    assert.ok(!row.body.includes("Áuria Mobile"), "no legacy identity in another shop");
    assert.ok(row.body.includes(i === 1 ? "beta-phone" : "alfa-phone"), "own product");
    assert.ok(!row.body.includes(i === 1 ? "alfa-phone" : "beta-phone"), "no other product");
  }
  const detail = await request("127.0.0.2", "/produtos/iphone-13-seminovo");
  assert.equal(detail.status, 200); assert.ok(detail.body.includes(stores[1].name)); assert.ok(!detail.body.includes(stores[0].name));
  const empty = await request("127.0.0.3"); assert.equal(empty.status, 200); assert.ok(empty.body.includes(stores[2].name)); assert.ok(!empty.body.includes("alfa-phone") && !empty.body.includes("beta-phone") && !empty.body.includes("Áuria Mobile"));
  const unknown = await request("unregistered.example", "/?store_id=" + A); assert.equal(unknown.status, 404); assert.ok(!unknown.body.includes(stores[0].name) && !unknown.body.includes("Áuria Mobile"));
  const admin = await request("127.0.0.2", "/admin"); assert.equal(admin.status, 200); assert.ok(admin.body.includes(stores[1].name)); assert.ok(!admin.body.includes("Áuria Mobile"));
  const denied = await request("127.0.0.2", "/api/admin/members", { method: "POST", headers: { Origin: "http://127.0.0.2:" + port, "Content-Type": "application/json" }, body: JSON.stringify({ name: "Teste", email: "teste@example.test", store_id: A }) }); assert.equal(denied.status, 401);
  const missing = await request("unregistered.example", "/api/admin/members", { method: "POST", headers: { Origin: "http://unregistered.example:" + port, "Content-Type": "application/json" }, body: "{}" }); assert.equal(missing.status, 404);
  const shipping = await request("127.0.0.2", "/api/frete", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }); assert.equal(shipping.status, 503); assert.equal(writes, 0);
  const asset = await request("127.0.0.2", "/_next/static/chunks/main-app.js", { headers: { Origin: "http://127.0.0.2:" + port } }); assert.equal(asset.status, 200);
  const foreignAsset = await request("127.0.0.2", "/_next/static/chunks/main-app.js", { headers: { Origin: "http://foreign.example" } }); assert.equal(foreignAsset.status, 403);
  console.log(JSON.stringify({ ok: true, tenantResponses: rows.length, productPage: 200, emptyCatalog: 200, unknownDomain: 404, adminPage: 200, anonymousMemberWrite: 401, unknownDomainWrite: 404, legacyShippingNotShared: 503, localClientAssets: 200, foreignDevelopmentOrigin: 403, businessWrites: writes }));
  if (process.argv.includes("--serve")) {
    console.log(`Local fixtures ready: http://localhost:${port}/ (Alfa), http://127.0.0.2:${port}/ (Beta), http://127.0.0.3:${port}/ (empty). Send q to stop.`);
    process.stdin.resume(); process.stdin.on("data", chunk => { if (String(chunk).includes("q")) void stop().then(() => process.exit(0)); });
    await new Promise(() => {});
  }
} catch (error) {
  console.error(error.message); console.error(output); process.exitCode = 1;
} finally { await stop(); }
