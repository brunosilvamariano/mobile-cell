import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

// Exercise the server core with isolated clients; never load env or contact Supabase.
const source = fs.readFileSync('src/features/admin/create-member.server.ts', 'utf8');
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { handleCreateMember } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

const storeId = '00000000-0000-4000-8000-000000000001';
const otherStoreId = '00000000-0000-4000-8000-000000000002';
const callerId = 'caller-manager';
const freshId = 'new-auth-account';
const password = 'Senha-Forte-123!';
const input = { name: 'Pessoa da equipe', email: 'pessoa@loja.com.br', password, role: 'staff' };
const ok = data => ({ data, error: null });
const fail = error => ({ data: null, error });

function harness(options = {}) {
  const events = [];
  let member = options.existingMember ? { store_id: storeId, ...options.existingMember } : null;
  let foreignMember = null;
  let createdInput;
  let reads = 0;
  let ownReads = 0;
  let rpcAttempted = false;
  let currentManager = options.noMembership ? null : {
    store_id: options.managerStoreId ?? storeId, user_id: callerId, role: options.role ?? 'owner', active: options.active ?? true,
  };
  const record = (name, value) => events.push({ name, value });
  const query = (kind, result) => {
    let target; const filters = {};
    return {
      select(fields) { record(kind + '.select', fields); return this; },
      eq(field, value) { filters[field] = value; if (field === 'user_id') target = value; record(kind + '.eq', { field, value }); return this; },
      async maybeSingle() { record(kind + '.read', target); return result(target, filters); },
    };
  };
  const caller = {
    auth: {
      async getUser(token) {
        record('auth.verify', token);
        if (options.authError) return fail({ message: 'Untrusted token' });
        return ok({ user: options.noUser ? null : { id: callerId, user_metadata: { role: 'superadmin' } } });
      },
    },
    from(table) {
      record('caller.table', table);
      return query('caller.member', (target, filters) => {
        if (target === callerId) {
          record('caller.own.read');
          ownReads++;
          if (options.memberReadError || (options.recheckError && ownReads > 1))
            return fail({ message: 'Database unavailable' });
          if (options.recheckThrows && ownReads > 1) throw new Error('Caller membership unavailable');
          return ok(currentManager && filters.store_id === (currentManager.store_id ?? storeId) ? currentManager : null);
        }
        record('caller.fresh.read');
        reads++;
        if (options.beforeReadError && reads === 1) return fail({ message: 'Read unavailable' });
        if (options.verifyError && reads > 1) return fail({ message: 'Verification unavailable' });
        if (options.verifyThrows && reads > 1) throw new Error('Verification connection lost');
        const visible = !rpcAttempted || (currentManager?.active && ['owner', 'superadmin'].includes(currentManager.role));
        return ok(visible && (!member || filters.store_id === member.store_id) ? member : null);
      });
    },
    async rpc(name, args) {
      if (name === 'store_role') { record('store.role.read', args); if (options.storeRoleError) return fail({ message: 'Store unavailable' }); return ok(Object.hasOwn(options, 'effectiveRole') ? options.effectiveRole : currentManager?.active && args.p_store_id === (currentManager.store_id ?? storeId) ? currentManager.role : null); }
      record('membership.write', { name, args });
      rpcAttempted = true;
      if (options.linkOtherStoreDuringRpc) foreignMember = { store_id: 'another-store', user_id: freshId, email: input.email, role: 'owner', active: true };
      if (Object.hasOwn(options, 'managerAfterRpc')) currentManager = options.managerAfterRpc;
      if (options.rpcError) return fail({ message: options.rpcError });
      if (options.rpcThrowBefore) throw new Error('Permission revoked while request was running');
      if (!options.rpcWithoutMember) {
        member = options.resultMember ? { store_id: args.p_store_id, ...options.resultMember } : {
          store_id: args.p_store_id,
          user_id: freshId, email: args.p_email, display_name: args.p_display_name,
          role: args.p_role, active: args.p_active,
        };
      }
      if (options.rpcThrowAfter) throw new Error('Connection lost after commit');
      return ok(null);
    },
  };
  const admin = {
    auth: { admin: {
      async createUser(attributes) {
        createdInput = attributes;
        record('auth.create', attributes);
        if (options.createThrows) throw new Error(options.createThrows);
        if (options.createError) return fail(options.createError);
        return ok({ user: options.noCreatedUser ? null : { id: options.createdId ?? freshId } });
      },
      async getUserById(id) {
        record('auth.confirm', id);
        if (options.freshIdentityThrows) throw new Error('Auth temporarily unavailable');
        if (options.freshIdentityError) return fail({ message: 'Auth unavailable' });
        return ok({ user: { id, email: options.freshEmail ?? createdInput.email } });
      },
      async deleteUser(id) {
        record('auth.delete', id);
        if (options.deleteError) return fail({ message: 'Cleanup unavailable' });
        foreignMember = null;
        return ok({ user: null });
      },
    } },
    from(table) {
      record('admin.table', table);
      throw Object.assign(new Error('RAW_ERROR_MARKER permission denied for table ' + table), { code: '42501' });
    },
  };
  return {
    events,
    get member() { return member; },
    get foreignMember() { return foreignMember; },
    dependencies: {
      config: { url: 'https://test.supabase.invalid', publicKey: 'public-test-key', secretKey: 'secret-test-key', storeId, ...options.config },
      createUserClient(url, key, token) { record('client.caller', { url, key, token }); return caller; },
      createAdminClient(url, key) { record('client.admin', { url, key }); return admin; },
    },
  };
}

function request(body = input, options = {}) {
  const headers = new Headers({ authorization: 'Bearer test-access-token', 'content-type': 'application/json', host: 'store.example', origin: 'https://store.example' });
  for (const [key, value] of Object.entries(options.headers ?? {})) {
    if (value === null) headers.delete(key); else headers.set(key, value);
  }
  const method = options.method ?? 'POST';
  const raw = options.raw ?? JSON.stringify(body);
  return new Request(options.url ?? 'https://store.example/api/admin/members', {
    method, headers,
    ...(method === 'GET' ? {} : { body: raw }),
    ...(raw instanceof ReadableStream ? { duplex: 'half' } : {}),
  });
}

async function run(options = {}, body = input, requestOptions = {}) {
  const h = harness(options);
  const logs = [];
  const original = { log: console.log, warn: console.warn, error: console.error };
  let response;
  try {
    for (const method of Object.keys(original)) console[method] = (...values) => logs.push(values.map(String).join(' '));
    response = await handleCreateMember(request(body, requestOptions), h.dependencies);
  } finally { Object.assign(console, original); }
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const text = await response.text();
  const result = { ...h, status: response.status, body: JSON.parse(text), text, logs };
  assert.equal(result.events.some(event => event.name === 'admin.table'), false, 'secret client must never query database tables');
  for (const secret of [password, 'test-access-token', 'secret-test-key', 'RAW_ERROR_MARKER']) {
    assert.ok(!text.includes(secret) && !logs.join('\n').includes(secret), 'responses and logs must not expose secrets or raw errors');
  }
  return result;
}
const named = (r, name) => r.events.filter(event => event.name === name);
const noWrites = r => assert.equal(r.events.some(event => ['client.admin', 'auth.create', 'membership.write', 'auth.delete'].includes(event.name)), false);
const preserved = r => { assert.equal(named(r, 'auth.delete').length, 0); assert.equal(r.body.code, 'ACCESS_SETUP_PENDING'); };
let checked = 0;
async function test(name, callback) {
  try { await callback(); checked++; }
  catch (error) { error.message = name + ': ' + error.message; throw error; }
}

await test('wrong method and cross-origin requests stop before authentication', async () => {
  for (const [options, status] of [[{ method: 'GET' }, 405], [{ headers: { origin: 'https://attacker.example' } }, 403]]) {
    const r = await run({}, input, options);
    assert.equal(r.status, status); assert.equal(r.events.length, 0);
  }
});
await test('browser Origin follows the resolved Host rather than the internal Next URL', async () => {
  const url = 'http://localhost:3107/api/admin/members', host = 'lojadocliente.example:3107';
  const same = await run({}, input, {url,headers:{host,origin:'http://' + host,authorization:null}});
  assert.equal(same.status,401,'a matching browser Origin reaches the Bearer check'); assert.equal(same.events.length,0);
  for (const origin of ['http://outraloja.example:3107','http://lojadocliente.example.evil:3107','http://lojadocliente.example:3108','http://lojadocliente.example','https://' + host,'http://' + host + '/path','http://user@' + host,'null','']) {
    const r = await run({},input,{url,headers:{host,origin,authorization:null}});
    assert.equal(r.status,403,origin + ' must be rejected before Auth'); assert.equal(r.events.length,0);
  }
  const forwarded = await run({},input,{url,headers:{host,origin:'http://outraloja.example:3107','x-forwarded-host':'outraloja.example:3107',authorization:null}});
  assert.equal(forwarded.status,403); assert.equal(forwarded.events.length,0);
});
await test('malformed Host authorities cannot turn an Origin into an allowed source', async () => {
  for (const host of [null,'lojadocliente.example/path','user@lojadocliente.example','lojadocliente.example?query','lojadocliente.example#fragment','lojadocliente.example\\evil','lojadocliente.example,outraloja.example','lojadocliente.example:65536','lojadocliente.example:0']) {
    const r = await run({},input,{headers:{host,origin:'https://lojadocliente.example',authorization:null}});
    assert.equal(r.status,403); assert.equal(r.events.length,0);
  }
  const bearerOnly = await run({},input,{headers:{origin:null}});
  assert.equal(bearerOnly.status,201,'explicit Bearer clients may omit Origin while retaining fresh Auth and tenant authorization');
  assert.equal(named(bearerOnly,'auth.verify').length,1); assert.equal(named(bearerOnly,'membership.write')[0].value.args.p_store_id,storeId);
});
await test('missing, malformed, oversized and rejected bearer cannot create accounts', async () => {
  for (const authorization of [null, 'Basic credentials', 'Bearer a b', 'Bearer ' + 'x'.repeat(8193)]) {
    const r = await run({}, input, { headers: { authorization } });
    assert.equal(r.status, 401); noWrites(r);
  }
  for (const options of [{ authError: true }, { noUser: true }]) {
    const r = await run(options); assert.equal(r.status, 401); noWrites(r);
  }
});
await test('database membership overrides auth metadata and denies inactive or staff callers', async () => {
  for (const options of [{ active: false }, { role: 'staff' }, { noMembership: true }]) {
    const r = await run(options); assert.equal(r.status, 403); noWrites(r);
  }
  const r = await run({ memberReadError: true }); assert.equal(r.status, 503); noWrites(r);
});
await test('missing public configuration prevents client creation', async () => {
  const r = await run({ config: { publicKey: undefined } }); assert.equal(r.status, 503); assert.equal(r.events.length, 0);
});
await test('strict input validation rejects extra fields and invalid product-independent data', async () => {
  const invalid = [null, [], { ...input, user_id: freshId }, { ...input, active: true },
    { ...input, name: 'A' }, { ...input, name: 'A'.repeat(81) }, { ...input, name: 'Pessoa\nAdmin' },
    { ...input, email: 'invalid' }, { ...input, email: 'a'.repeat(250) + '@loja.com.br' },
    { ...input, password: 'short' }, { ...input, password: ' '.repeat(12) }, { ...input, password: 'x'.repeat(129) },
    { ...input, role: 'administrator' }, { ...input, email: 123 }];
  for (const body of invalid) {
    const r = await run({}, body); assert.equal(r.status, 400); noWrites(r);
  }
});
await test('malformed JSON and unsupported content type produce no writes', async () => {
  for (const options of [{ raw: '{broken' }, { headers: { 'content-type': 'text/plain' } }]) {
    const r = await run({}, input, options); assert.equal(r.status, 400); noWrites(r);
  }
});
await test('body size is bounded without trusting Content-Length', async () => {
  const oversized = JSON.stringify({ ...input, name: 'a'.repeat(5000) });
  for (const raw of [oversized, new ReadableStream({ start(controller) {
    const bytes = new TextEncoder().encode(oversized);
    controller.enqueue(bytes.subarray(0, 2500)); controller.enqueue(bytes.subarray(2500)); controller.close();
  } })]) {
    const r = await run({}, input, { raw }); assert.equal(r.status, 400); noWrites(r);
  }
});
await test('owner cannot escalate to owner or superadmin', async () => {
  for (const role of ['owner', 'superadmin']) {
    const r = await run({}, { ...input, role }); assert.equal(r.status, 403); noWrites(r);
  }
});
await test('missing server secret produces an actionable setup error without admin calls', async () => {
  const r = await run({ config: { secretKey: undefined } });
  assert.equal(r.status, 503); assert.equal(r.body.code, 'MEMBER_SETUP_REQUIRED'); noWrites(r);
});
await test('owner creates staff with normalized identity and unchanged password', async () => {
  const r = await run({}, { ...input, name: '  Pessoa da equipe  ', email: ' PESSOA@LOJA.COM.BR ', password: '  ' + password + '  ' });
  assert.equal(r.status, 201); assert.deepEqual(r.body, { ok: true });
  const created = named(r, 'auth.create')[0].value;
  assert.equal(created.email, input.email); assert.equal(created.password, '  ' + password + '  ');
  assert.equal(created.email_confirm, true); assert.deepEqual(created.user_metadata, { display_name: input.name });
  assert.deepEqual(named(r, 'membership.write')[0].value, { name: 'tenant_configure_member', args: {
    p_store_id: storeId,
    p_email: input.email, p_display_name: input.name, p_role: 'staff', p_active: true,
  } });
  assert.ok(r.events.findIndex(event => event.name === 'auth.verify') < r.events.findIndex(event => event.name === 'auth.create'));
  assert.equal(named(r, 'auth.delete').length, 0);
  assert.deepEqual(named(r, 'caller.member.eq').map(event => event.value.value), [storeId, callerId, storeId, freshId, storeId, freshId]);
});
await test('superadmin can create each permitted role', async () => {
  for (const role of ['staff', 'owner', 'superadmin']) {
    const r = await run({ role: 'superadmin' }, { ...input, role });
    assert.equal(r.status, 201); assert.equal(named(r, 'membership.write')[0].value.args.p_role, role);
  }
});
await test('duplicate emails never attach, overwrite or delete an existing account', async () => {
  for (const code of ['email_exists', 'user_already_exists']) {
    const r = await run({ createError: { code, message: 'RAW_ERROR_MARKER ' + password } });
    assert.equal(r.status, 409);
    for (const event of ['membership.write', 'caller.fresh.read', 'auth.confirm', 'auth.delete']) assert.equal(named(r, event).length, 0);
  }
});
await test('Auth weak-password and throttling errors are mapped without raw details', async () => {
  for (const [createError, status] of [[{ code: 'weak_password', message: 'RAW_ERROR_MARKER' }, 422], [{ status: 429, message: 'RAW_ERROR_MARKER' }, 429], [{ status: 500, message: 'RAW_ERROR_MARKER' }, 502]]) {
    const r = await run({ createError }); assert.equal(r.status, status); assert.equal(named(r, 'membership.write').length, 0); assert.equal(named(r, 'auth.delete').length, 0);
  }
  const r = await run({ createThrows: 'RAW_ERROR_MARKER ' + password }); assert.equal(r.status, 502); assert.equal(named(r, 'auth.delete').length, 0);
});
await test('failed caller RPC preserves the global Auth identity for explicit recovery', async () => {
  const r = await run({ rpcError: 'RAW_ERROR_MARKER database write rejected' });
  assert.equal(r.status, 502); assert.equal(named(r, 'membership.write').length, 1); preserved(r);
  assert.equal(named(r, 'caller.own.read').length, 1, 'a local membership recheck cannot justify deleting a global identity');
  assert.match(r.body.error, /central de gestão/);
  assert.ok(!r.body.error.includes('Nenhuma conta foi mantida'));
});
await test('suspension or demotion masking membership prevents cleanup before or after commit', async () => {
  for (const managerAfterRpc of [
    { user_id: callerId, role: 'owner', active: false },
    { user_id: callerId, role: 'staff', active: true },
    null,
  ]) {
    for (const failure of [{ rpcError: 'Permission revoked' }, { rpcThrowBefore: true }, { rpcThrowAfter: true }]) {
      const r = await run({ managerAfterRpc, ...failure });
      assert.equal(r.status, 502); assert.match(r.body.error, /antes de tentar novamente/);
      assert.equal(named(r, 'auth.delete').length, 0);
      assert.equal(named(r, 'caller.own.read').length, 1);
      if (failure.rpcThrowAfter) assert.equal(r.member.user_id, freshId, 'committed row survives even when RLS hides it');
      else assert.equal(r.member, null);
    }
  }
});
await test('superadmin demoted to owner cannot cleanup a requested privileged role', async () => {
  for (const role of ['owner', 'superadmin']) {
    const r = await run({
      role: 'superadmin', managerAfterRpc: { user_id: callerId, role: 'owner', active: true },
      rpcError: 'Permission changed',
    }, { ...input, role });
    assert.equal(r.status, 502); assert.equal(named(r, 'auth.delete').length, 0);
    assert.equal(named(r, 'caller.own.read').length, 1);
  }
});
await test('failed local assignment never depends on an unsafe cleanup recheck', async () => {
  for (const failure of [{ recheckError: true }, { recheckThrows: true }]) {
    const r = await run({ rpcError: 'Write rejected', ...failure });
    assert.equal(r.status, 502); assert.equal(named(r, 'auth.delete').length, 0);
    assert.match(r.body.error, /antes de tentar novamente/);
  }
});
await test('lost response after committed membership is recognized as success', async () => {
  const r = await run({ rpcThrowAfter: true }); assert.equal(r.status, 201); assert.equal(named(r, 'auth.delete').length, 0);
});
await test('failed postverification preserves the account and reports uncertainty', async () => {
  for (const options of [{ verifyError: true }, { verifyThrows: true }]) {
    const r = await run(options); assert.equal(r.status, 502); assert.equal(named(r, 'auth.delete').length, 0);
    assert.match(r.body.error, /antes de tentar novamente/);
  }
});
await test('a concurrent link in another store survives a failed legacy-store assignment', async () => {
  const r = await run({ rpcError: 'permission revoked', linkOtherStoreDuringRpc: true });
  assert.equal(r.status, 502); preserved(r); assert.match(r.body.error, /antes de tentar novamente/);
  assert.deepEqual(r.foreignMember, { store_id: 'another-store', user_id: freshId, email: input.email, role: 'owner', active: true });
  assert.equal(r.member, null, 'the legacy view still reports no membership in its own store');
  assert.ok(!r.body.error.includes('Nenhuma conta foi mantida'));
});
await test('preexisting membership is never overwritten or deleted by provisioning', async () => {
  const existing = { user_id: freshId, email: input.email, display_name: 'Já cadastrado', role: 'superadmin', active: true };
  const r = await run({ existingMember: existing }); assert.equal(r.status, 502);
  for (const event of ['membership.write', 'auth.confirm', 'auth.delete']) assert.equal(named(r, event).length, 0);
});
await test('uncertain preflight performs no assignment or compensation', async () => {
  const r = await run({ beforeReadError: true }); assert.equal(r.status, 502);
  for (const event of ['membership.write', 'auth.confirm', 'auth.delete']) assert.equal(named(r, event).length, 0);
});
await test('fresh Auth email mismatch preserves the account without assigning access', async () => {
  const r = await run({ freshEmail: 'another@loja.com.br' });
  assert.equal(r.status, 502); assert.equal(named(r, 'membership.write').length, 0); preserved(r);
});
await test('unavailable Auth identity cannot assign access', async () => {
  for (const options of [{ freshIdentityError: true }, { freshIdentityThrows: true }]) {
    const r = await run(options); assert.equal(r.status, 502); assert.equal(named(r, 'membership.write').length, 0); preserved(r);
  }
});
await test('unexpected created UUID never permits modifying caller account', async () => {
  for (const options of [{ createdId: callerId }, { noCreatedUser: true }]) {
    const r = await run(options); assert.equal(r.status, 502);
    for (const event of ['membership.write', 'caller.fresh.read', 'auth.delete']) assert.equal(named(r, event).length, 0);
  }
});
await test('mismatched stored membership is retained without claiming success', async () => {
  const resultMember = { user_id: freshId, email: input.email, display_name: input.name, role: 'owner', active: true };
  const r = await run({ resultMember }); assert.equal(r.status, 502); assert.equal(named(r, 'auth.delete').length, 0);
});
await test('successful RPC followed by missing membership is ambiguous and never deleted', async () => {
  const r = await run({ rpcWithoutMember: true }); assert.equal(r.status, 502); assert.equal(named(r, 'auth.delete').length, 0);
});

await test('missing host scope and membership in a different store never create an account', async () => {
  let r = await run({ config: { storeId: undefined } }); assert.equal(r.status, 404); noWrites(r);
  r = await run({ managerStoreId: otherStoreId }); assert.equal(r.status, 403); noWrites(r);
  r = await run({ managerStoreId: otherStoreId, config: { storeId: otherStoreId } }); assert.equal(r.status, 201);
  assert.equal(named(r, 'membership.write')[0].value.args.p_store_id, otherStoreId);
  assert.ok(named(r, 'caller.member.eq').filter(event => event.value.field === 'store_id').every(event => event.value.value === otherStoreId));
});
await test('effective store suspension or inconsistent role denies provisioning', async () => {
  for (const effectiveRole of [null, 'staff', 'superadmin']) { const r = await run({ effectiveRole }); assert.equal(r.status, 403); noWrites(r); }
  const r = await run({ storeRoleError: true }); assert.equal(r.status, 503); noWrites(r);
});
await test('tenant claims in the body cannot override host-resolved scope', async () => {
  for (const field of ['store_id','storeId','p_store_id']) {
    const r = await run({}, { ...input, [field]: otherStoreId }); assert.equal(r.status, 400); noWrites(r);
  }
});
await test('employee route rejects unresolved hosts before Auth and uses only resolved scope', async () => {
  const data = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
  const handler = data('export async function handleCreateMember(request, dependencies) { return Response.json({storeId:dependencies.config.storeId}); }');
  const resolver = data('export async function resolveRequestStore(request) { return new URL(request.url).hostname === "unknown.example" ? null : {id:"' + otherStoreId + '"}; }');
  const sdk = data('export function createClient() { throw new Error("Auth must not run"); }');
  let code = ts.transpileModule(fs.readFileSync('src/app/api/admin/members/route.ts','utf8'), { compilerOptions: { module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022 } }).outputText;
  code = code.replace(/from (["'])@supabase\/supabase-js\1/, 'from '+JSON.stringify(sdk)).replace(/from (["'])@\/features\/admin\/create-member.server\1/,'from '+JSON.stringify(handler)).replace(/from (["'])@\/lib\/store\/server\1/,'from '+JSON.stringify(resolver));
  const route = await import(data(code));
  const unknown = await route.POST(new Request('https://unknown.example/api/admin/members',{method:'POST'})); assert.equal(unknown.status,404); assert.equal(unknown.headers.get('cache-control'),'no-store');
  const known = await route.POST(new Request('https://known.example/api/admin/members',{method:'POST',body:JSON.stringify({...input,store_id:storeId})})); assert.equal((await known.json()).storeId,otherStoreId);
});

const dataModule = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
const transpile = path => ts.transpileModule(fs.readFileSync(path, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;

const { observeAdminSession } = await import(dataModule(transpile('src/features/admin/auth-session.ts')));
await test('a different Auth UUID clears previous data and dialogs synchronously before deferred reload', async () => {
  const queued = [], calls = [];
  let state = {snapshot:'previous-user-data',dialogs:['order','stock','editor'],selectedOrder:'previous-order',phase:'ready'}, currentUser;
  const observer = observeAdminSession({
    invalidate(userId) { currentUser=userId; state={snapshot:null,dialogs:[],selectedOrder:null,phase:userId?'loading':'login'}; calls.push('clear:' + userId); },
    load() { calls.push('load:' + currentUser); assert.equal(state.snapshot,null); assert.deepEqual(state.dialogs,[]); assert.equal(state.selectedOrder,null); },
    schedule(task) { queued.push(task); },
  });
  observer.update('first-user'); queued.shift()();
  state={snapshot:'first-user-data',dialogs:['order'],selectedOrder:'first-order',phase:'ready'};
  observer.update('second-user');
  assert.deepEqual(state,{snapshot:null,dialogs:[],selectedOrder:null,phase:'loading'});
  assert.deepEqual(calls,['clear:first-user','load:first-user','clear:second-user']);
  queued.shift()(); assert.equal(calls.at(-1),'load:second-user');
  observer.update('second-user'); assert.equal(queued.length,0,'same-UUID token refresh does not retain work for another identity or reload unnecessarily');
  observer.update(null); assert.equal(state.phase,'login'); assert.equal(state.snapshot,null); assert.deepEqual(state.dialogs,[]);
});
await test('rapid identity changes cancel old queued work and disposing prevents any later reload', async () => {
  const queued=[], loads=[], identities=[];
  const observer=observeAdminSession({invalidate(id){identities.push(id);},load(){loads.push(identities.at(-1));},schedule(task){queued.push(task);}});
  observer.update('first-user'); observer.update('second-user'); queued.shift()();
  assert.deepEqual(loads,[],'the old UUID must never start a refresh after the new UUID clears it');
  queued.shift()(); assert.deepEqual(loads,['second-user']);
  observer.update('third-user'); observer.dispose(); queued.shift()(); observer.update('fourth-user');
  assert.deepEqual(loads,['second-user']); assert.deepEqual(identities,['first-user','second-user','third-user']);
});

await test('browser clients keep the legacy session and isolate every other store session', async () => {
  const sdkUrl = dataModule('export const calls=[]; export function createClient(url,key,options) { const client={index:calls.length}; calls.push({url,key,options,client}); return client; }');
  const sdk = await import(sdkUrl);
  const typesUrl = dataModule('export const LEGACY_STORE_ID=' + JSON.stringify(storeId) + ';');
  const browserCode = transpile('src/lib/supabase/browser.ts')
    .replace(/from (["'])@supabase\/supabase-js\1/, 'from ' + JSON.stringify(sdkUrl))
    .replace(/from (["'])@\/lib\/store\/types\1/, 'from ' + JSON.stringify(typesUrl));
  const browser = await import(dataModule(browserCode));
  const previous = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY };
  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://offline.supabase.invalid';
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'offline-public-key';
    const legacy = browser.getSupabase(storeId), other = browser.getSupabase(otherStoreId);
    assert.equal(browser.getSupabase(storeId), legacy); assert.equal(browser.getSupabase(otherStoreId.toUpperCase()), other);
    assert.notEqual(legacy, other); assert.equal(sdk.calls.length, 2);
    assert.equal(sdk.calls[0].options, undefined, 'the existing Supabase storage key must remain unchanged');
    assert.equal(sdk.calls[1].options.auth.storageKey, 'clarideias-store-' + otherStoreId + '-auth');
    for (const invalid of [undefined, '', 'another-store', storeId + '/other']) assert.throws(() => browser.getSupabase(invalid), /Loja não identificada/);
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    assert.equal(browser.getSupabase(storeId), null, 'missing public configuration must not return a cached client');
  } finally {
    for (const [field, value] of [['NEXT_PUBLIC_SUPABASE_URL', previous.url], ['NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', previous.key]]) {
      if (value === undefined) delete process.env[field]; else process.env[field] = value;
    }
  }
});

const serviceBrowserUrl = dataModule('let client; export const scopes=[]; export function setClient(value) { client=value; scopes.length=0; } export function getSupabase(storeId) { scopes.push(storeId); return client; }');
const serviceBrowser = await import(serviceBrowserUrl);
const imagesUrl = dataModule('export function withCurrentProductImages(product) { return product; }');
const serviceCode = transpile('src/features/admin/service.ts')
  .replace(/from (["'])@\/lib\/supabase\/browser\1/, 'from ' + JSON.stringify(serviceBrowserUrl))
  .replace(/from (["'])@\/lib\/product-images\1/, 'from ' + JSON.stringify(imagesUrl));
const service = await import(dataModule(serviceCode));
function adminHarness(options = {}) {
  const scope = options.storeId ?? storeId, role = options.role ?? 'owner', queries = [], calls = [];
  const row = { store_id: scope, user_id: callerId, role, active: true };
  const ownedOrder = { store_id:scope, id:'own-server-order', created_by:callerId, customer:'Own server-scoped customer', contact:'47999990000' };
  const installment = { store_id:scope, id:'own-installment', order_id:ownedOrder.id, number:1, amount:12345, due_date:'2027-01-31', created_at:'2026-12-23T12:00:00Z' };
  const payment = { store_id:scope, id:'own-payment', order_id:ownedOrder.id, installment_id:installment.id, amount:12345, paid_on:'2026-12-23', method:'pix', receiver_name:'Authorized receiver', receipt_number:'REC-LOCAL', created_at:'2026-12-23T12:00:00Z', voided_at:null, void_reason:null, received_by:'private-auth-id', request_id:'private-request-id', receipt:{order:{customer:'DO_NOT_FETCH_CUSTOMER_RECEIPT',contact:'DO_NOT_FETCH_PRIVATE_CONTACT'}} };
  let roleReads = 0, identityReads = 0;
  const client = {
    auth: { async getUser() { identityReads++; return options.identityError ? fail({ message:'Expired session' }) : ok({ user:{id:callerId} }); } },
    from(table) {
      const query = { table, fields:undefined, filters: [] }; queries.push(query);
      const result = () => {
        if (options.errorTable === table) return fail({message:'Scoped read unavailable'});
        const scoped = query.filters.some(([field, value]) => field === 'store_id' && value === scope);
        if (query.single) return ok(scoped ? row : null);
        // These are already-authorized server responses. The SQL suite validates
        // RLS/own-seller visibility; this unit mock only checks request scoping,
        // selected columns and what the service includes in its list snapshot.
        const rows = table === 'tenant_orders' ? [ownedOrder] : table === 'tenant_order_installments' ? [installment] : table === 'tenant_order_payments' ? [payment] : [{ store_id: scope, id:table, photos:[] }];
        return ok(scoped ? rows.map(value => query.fields && query.fields !== '*' ? Object.fromEntries(query.fields.split(',').map(field => [field,value[field]])) : {...value}) : []);
      };
      return {
        select(fields='*') { query.fields=fields; return this; }, eq(field,value) { query.filters.push([field,value]); return this; },
        order() { return this; }, limit() { return this; },
        async single() { query.single=true; return result(); },
        then(resolve,reject) { return Promise.resolve(result()).then(resolve,reject); },
      };
    },
    async rpc(name,args) {
      calls.push({name,args});
      if (name === 'store_role') { roleReads++; return ok(Object.hasOwn(options,'effectiveRole') ? options.effectiveRole : options.revokeAfterRead && roleReads > 1 ? null : role); }
      return ok(null);
    },
  };
  return { client, queries, calls, get identityReads() { return identityReads; } };
}
await test('admin reads revalidate identity and scope every manager query to the requested store', async () => {
  const h = adminHarness(); serviceBrowser.setClient(h.client);
  const snapshot = await service.loadAdmin(storeId);
  assert.equal(h.identityReads,1); assert.equal(snapshot.member.store_id,storeId);
  assert.equal(h.calls.filter(call => call.name === 'store_role').length,2, 'access is rechecked after collecting the snapshot');
  assert.deepEqual(h.queries.map(query => query.table), ['store_memberships','tenant_products','tenant_orders','tenant_financial_entries','tenant_stock_movements','store_memberships','tenant_order_items','tenant_order_installments','tenant_order_payments']);
  assert.ok(h.queries.every(query => query.filters.some(([field,value]) => field === 'store_id' && value === storeId)));
  assert.ok(h.queries[0].filters.some(([field,value]) => field === 'user_id' && value === callerId));
  assert.ok(h.queries[0].filters.some(([field,value]) => field === 'active' && value === true));
  assert.ok(h.calls.every(call => call.args.p_store_id === storeId));
});
await test('staff reads only safe views and never query another store or management data', async () => {
  const h = adminHarness({storeId:otherStoreId,role:'staff'}); serviceBrowser.setClient(h.client);
  const snapshot = await service.loadAdmin(otherStoreId);
  assert.deepEqual(h.queries.map(query => query.table), ['store_memberships','tenant_staff_products','tenant_orders','tenant_stock_movements','tenant_staff_order_items','tenant_order_installments','tenant_order_payments']);
  assert.deepEqual(snapshot.entries,[]); assert.deepEqual(snapshot.members,[]);
  assert.ok(h.queries.every(query => query.filters.some(([field,value]) => field === 'store_id' && value === otherStoreId)));
  assert.deepEqual(serviceBrowser.scopes,[otherStoreId]);
});
await test('payment list reads stay store-scoped and fetch metadata without full receipts or customer contacts', async () => {
  for (const role of ['owner','staff']) {
    const h=adminHarness({storeId:otherStoreId,role}); serviceBrowser.setClient(h.client);
    const snapshot=await service.loadAdmin(otherStoreId);
    for (const table of ['tenant_order_installments','tenant_order_payments']) {
      const reads=h.queries.filter(query=>query.table===table);
      assert.equal(reads.length,1,table+' is read once for the requested store');
      assert.ok(reads[0].filters.some(([field,value])=>field==='store_id'&&value===otherStoreId),table+' requires an explicit tenant filter');
      assert.equal(reads[0].filters.some(([field,value])=>field==='store_id'&&value===storeId),false,'a different store must never be queried');
    }
    const projection=h.queries.find(query=>query.table==='tenant_order_payments').fields.split(',');
    assert.equal(projection.includes('*'),false,'list snapshots must not fetch the full payment row');
    for (const field of ['id','store_id','order_id','installment_id','amount','paid_on','method','receiver_name','receipt_number','created_at','voided_at','void_reason']) assert.ok(projection.includes(field),'payment-list metadata includes '+field);
    for (const field of ['receipt','customer','contact','notes','received_by','request_id']) {
      assert.equal(projection.includes(field),false,field+' is not requested for the list');
      assert.equal(Object.hasOwn(snapshot.payments[0],field),false,field+' is absent from the returned snapshot');
    }
    assert.equal(snapshot.installments[0].store_id,otherStoreId);
    assert.equal(snapshot.payments[0].store_id,otherStoreId);
    assert.equal(snapshot.payments[0].order_id,snapshot.installments[0].order_id);
    if (role==='staff') {
      assert.equal(snapshot.orders[0].created_by,callerId,'the service preserves the own-seller order returned by RLS');
      assert.equal(snapshot.installments[0].order_id,snapshot.orders[0].id);
      assert.equal(snapshot.payments[0].order_id,snapshot.orders[0].id);
      assert.deepEqual(snapshot.entries,[]); assert.deepEqual(snapshot.members,[]);
    }
    assert.doesNotMatch(JSON.stringify(snapshot),/DO_NOT_FETCH_CUSTOMER_RECEIPT|DO_NOT_FETCH_PRIVATE_CONTACT|private-auth-id|private-request-id/);
  }
});
await test('expired identity, suspended stores, foreign membership, read failures and concurrent revocation never return an admin snapshot', async () => {
  for (const options of [{identityError:true},{effectiveRole:null},{storeId:otherStoreId},{errorTable:'tenant_orders'},{errorTable:'tenant_order_installments'},{errorTable:'tenant_order_payments'},{revokeAfterRead:true}]) {
    const h = adminHarness(options); serviceBrowser.setClient(h.client);
    await assert.rejects(service.loadAdmin(storeId));
    if (options.identityError || Object.hasOwn(options,'effectiveRole') || options.storeId) assert.ok(h.queries.every(query => query.table === 'store_memberships'));
  }
});
await test('admin mutations use canonical RPCs and a trusted tenant argument that payloads cannot replace', async () => {
  const h = adminHarness({storeId:otherStoreId}); serviceBrowser.setClient(h.client);
  const values = {store_id:storeId,p_store_id:storeId,p_product:{id:'product',store_id:storeId,p_store_id:storeId,name:'Aparelho'}};
  await service.mutate(otherStoreId,'save_product',values);
  assert.deepEqual(h.calls,[{name:'tenant_save_product',args:{p_store_id:otherStoreId,p_product:{id:'product',name:'Aparelho'}}}]);
  assert.equal(values.p_product.store_id,storeId,'caller input is not mutated');
  await service.mutate(otherStoreId,'save_storefront',{p_settings:{phone:'5547999999999'}});
  assert.deepEqual(h.calls[1],{name:'tenant_save_storefront',args:{p_store_id:otherStoreId,p_settings:{phone:'5547999999999'}}});
  assert.deepEqual(serviceBrowser.scopes,[otherStoreId,otherStoreId]);
});

console.log(`Admin access security checks passed (${checked} scenarios; isolated clients, no network).`);
