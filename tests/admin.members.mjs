import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

// Exercise the server core with isolated clients; never load env or contact Supabase.
const source = fs.readFileSync('src/features/admin/create-member.server.ts', 'utf8');
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { handleCreateMember } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

const callerId = 'caller-manager';
const freshId = 'new-auth-account';
const password = 'Senha-Forte-123!';
const input = { name: 'Pessoa da equipe', email: 'pessoa@loja.com.br', password, role: 'staff' };
const ok = data => ({ data, error: null });
const fail = error => ({ data: null, error });

function harness(options = {}) {
  const events = [];
  let member = options.existingMember ?? null;
  let foreignMember = null;
  let createdInput;
  let reads = 0;
  let ownReads = 0;
  let rpcAttempted = false;
  let currentManager = options.noMembership ? null : {
    user_id: callerId, role: options.role ?? 'owner', active: options.active ?? true,
  };
  const record = (name, value) => events.push({ name, value });
  const query = (kind, result) => {
    let target;
    return {
      select(fields) { record(kind + '.select', fields); return this; },
      eq(field, value) { target = value; record(kind + '.eq', { field, value }); return this; },
      async maybeSingle() { record(kind + '.read', target); return result(target); },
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
      return query('caller.member', target => {
        if (target === callerId) {
          record('caller.own.read');
          ownReads++;
          if (options.memberReadError || (options.recheckError && ownReads > 1))
            return fail({ message: 'Database unavailable' });
          if (options.recheckThrows && ownReads > 1) throw new Error('Caller membership unavailable');
          return ok(currentManager);
        }
        record('caller.fresh.read');
        reads++;
        if (options.beforeReadError && reads === 1) return fail({ message: 'Read unavailable' });
        if (options.verifyError && reads > 1) return fail({ message: 'Verification unavailable' });
        if (options.verifyThrows && reads > 1) throw new Error('Verification connection lost');
        const visible = !rpcAttempted || (currentManager?.active && ['owner', 'superadmin'].includes(currentManager.role));
        return ok(visible ? member : null);
      });
    },
    async rpc(name, args) {
      record('membership.write', { name, args });
      rpcAttempted = true;
      if (options.linkOtherStoreDuringRpc) foreignMember = { store_id: 'another-store', user_id: freshId, email: input.email, role: 'owner', active: true };
      if (Object.hasOwn(options, 'managerAfterRpc')) currentManager = options.managerAfterRpc;
      if (options.rpcError) return fail({ message: options.rpcError });
      if (options.rpcThrowBefore) throw new Error('Permission revoked while request was running');
      if (!options.rpcWithoutMember) {
        member = options.resultMember ?? {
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
      config: { url: 'https://test.supabase.invalid', publicKey: 'public-test-key', secretKey: 'secret-test-key', ...options.config },
      createUserClient(url, key, token) { record('client.caller', { url, key, token }); return caller; },
      createAdminClient(url, key) { record('client.admin', { url, key }); return admin; },
    },
  };
}

function request(body = input, options = {}) {
  const headers = new Headers({ authorization: 'Bearer test-access-token', 'content-type': 'application/json', origin: 'https://store.example' });
  for (const [key, value] of Object.entries(options.headers ?? {})) {
    if (value === null) headers.delete(key); else headers.set(key, value);
  }
  const method = options.method ?? 'POST';
  const raw = options.raw ?? JSON.stringify(body);
  return new Request('https://store.example/api/admin/members', {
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
  assert.deepEqual(named(r, 'membership.write')[0].value, { name: 'configure_member', args: {
    p_email: input.email, p_display_name: input.name, p_role: 'staff', p_active: true,
  } });
  assert.ok(r.events.findIndex(event => event.name === 'auth.verify') < r.events.findIndex(event => event.name === 'auth.create'));
  assert.equal(named(r, 'auth.delete').length, 0);
  assert.deepEqual(named(r, 'caller.member.eq').map(event => event.value.value), [callerId, freshId, freshId]);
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

console.log(`Employee provisioning security checks passed (${checked} scenarios; isolated clients, no network).`);
