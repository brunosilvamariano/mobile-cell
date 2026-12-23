import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database";
import type { Member } from "./types";
import type { NewMemberInput } from "./member-input";

type Client = SupabaseClient<Database>;
type Dependencies = {
  config: { url?: string; publicKey?: string; secretKey?: string; storeId?: string };
  createUserClient: (url: string, key: string, token: string) => Client;
  createAdminClient: (url: string, key: string) => Client;
};
const unavailable = "Não foi possível concluir o cadastro agora. Tente novamente em instantes.";
const pending = "Não foi possível confirmar a liberação do acesso. Confira a equipe e fale com o responsável pelo sistema antes de tentar novamente. Se o login já existir, ele poderá ser vinculado pela central de gestão, preservando a senha.";
const reply = (status: number, error?: string, code?: string) => Response.json(
  error ? { error, code } : { ok: true },
  { status, headers: { "Cache-Control": "no-store" } },
);

function incomingOrigin(request: Request): string | null {
  // Store resolution validates this same Host. Next may expose an internal URL
  // behind its server, so its URL authority is not the browser's authority.
  const authority = request.headers.get("host");
  if (!authority || authority.length > 300 || !/^(?:\[[a-f0-9:]+\]|[a-z0-9.-]+)(?::[0-9]{1,5})?$/i.test(authority)) return null;
  try {
    const protocol = new URL(request.url).protocol;
    if (protocol !== "http:" && protocol !== "https:") return null;
    const url = new URL(protocol + "//" + authority);
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash || (url.port && Number(url.port) < 1)) return null;
    return url.origin;
  } catch { return null; }
}

async function readInput(request: Request): Promise<NewMemberInput | null> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return null;
  // Bound the actual body, including chunked requests without Content-Length.
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 4096) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const data: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    const values = data as Record<string, unknown>;
    if (Object.keys(values).some(key => !["name", "email", "password", "role"].includes(key))) return null;
    if (typeof values.name !== "string" || typeof values.email !== "string" || typeof values.password !== "string") return null;
    const name = values.name.trim(), email = values.email.trim().toLowerCase(), password = values.password;
    if (name.length < 2 || name.length > 80 || /[\u0000-\u001f\u007f]/u.test(name)) return null;
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) return null;
    if (password.length < 12 || password.length > 128 || !password.trim()) return null;
    if (values.role !== "staff" && values.role !== "owner" && values.role !== "superadmin") return null;
    return { name, email, password, role: values.role };
  } catch { return null; }
  finally { reader.releaseLock(); }
}

export async function handleCreateMember(request: Request, dependencies: Dependencies): Promise<Response> {
  if (request.method !== "POST") return reply(405, "Método não permitido.");
  const origin = request.headers.get("origin");
  if (origin !== null && origin !== incomingOrigin(request)) return reply(403, "Solicitação não permitida.");
  // Non-browser Bearer clients can omit Origin; Auth and store RLS still apply.
  const authorization = request.headers.get("authorization");
  const token = authorization?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token || token.length > 8192) return reply(401, "Entre novamente para continuar.");
  const { url, publicKey, secretKey, storeId } = dependencies.config;
  if (!storeId) return reply(404, "Loja não encontrada.");
  if (!url || !publicKey) return reply(503, unavailable);

  try {
    // Verify the bearer with Auth, then authorize from the database, never metadata/body.
    const caller = dependencies.createUserClient(url, publicKey, token);
    const identity = await caller.auth.getUser(token);
    if (identity.error || !identity.data.user) return reply(401, "Entre novamente para continuar.");
    const membership = await caller.from("store_memberships").select("user_id,role,active")
      .eq("store_id", storeId).eq("user_id", identity.data.user.id).maybeSingle();
    if (membership.error) return reply(503, unavailable);
    const manager = membership.data;
    const effective = await caller.rpc("store_role", { p_store_id: storeId });
    if (effective.error) return reply(503, unavailable);
    if (!manager?.active || effective.data !== manager.role || (manager.role !== "owner" && manager.role !== "superadmin"))
      return reply(403, "Somente a gestão pode criar acessos.");
    const input = await readInput(request);
    if (!input) return reply(400, "Confira nome, e-mail, perfil e senha de 12 a 128 caracteres.");
    if (manager.role === "owner" && input.role !== "staff")
      return reply(403, "O proprietário pode cadastrar somente vendedores.");
    if (!secretKey) return reply(503, "O cadastro de funcionários ainda precisa ser ativado pelo responsável pelo sistema.", "MEMBER_SETUP_REQUIRED");

    // This independent client is for Auth admin only; database reads retain caller RLS.
    const admin = dependencies.createAdminClient(url, secretKey);
    const created = await admin.auth.admin.createUser({
      email: input.email,
      password: input.password,
      email_confirm: true,
      user_metadata: { display_name: input.name },
    });
    if (created.error) {
      if (["email_exists", "user_already_exists"].includes(created.error.code || ""))
        return reply(409, "Este e-mail já possui uma conta. Peça ao responsável pelo sistema para conferir ou vincular o login existente pela central de gestão. A senha atual não será alterada.");
      if (created.error.code === "weak_password") return reply(422, "Escolha uma senha mais forte, com letras, números e símbolos.");
      if (created.error.status === 429) return reply(429, "Muitas tentativas. Aguarde um momento e tente novamente.");
      return reply(502, unavailable);
    }
    const newUser = created.data.user;
    // Never look up an existing Auth account by email, reset it or delete it on retry.
    if (!newUser?.id || newUser.id === identity.data.user.id) return reply(502, pending, "ACCESS_SETUP_PENDING");
    const findMember = () => caller.from("store_memberships").select("user_id,email,display_name,role,active")
      .eq("store_id", storeId).eq("user_id", newUser.id).maybeSingle();
    const matches = (member: Pick<Member, "user_id" | "email" | "display_name" | "role" | "active">) =>
      member.user_id === newUser.id && member.email.toLowerCase() === input.email &&
      member.display_name === input.name && member.role === input.role && member.active;
    const before = await findMember();
    if (before.error || before.data) return reply(502, pending, "ACCESS_SETUP_PENDING");

    try {
      const freshIdentity = await admin.auth.admin.getUserById(newUser.id);
      if (!freshIdentity.error && freshIdentity.data.user?.email?.toLowerCase() === input.email) {
        // Reuse database authorization at write time, including suspension/demotion.
        // Only this request's newly created account is eligible for this flow.
        await caller.rpc("tenant_configure_member", {
          p_store_id: storeId,
          p_email: input.email, p_display_name: input.name, p_role: input.role, p_active: true,
        });
      }
    } catch { /* A lost response can follow a committed membership; verify below. */ }

    const verified = await findMember();
    if (verified.error) return reply(502, pending, "ACCESS_SETUP_PENDING");
    if (verified.data) return matches(verified.data) ? reply(201) : reply(502, pending, "ACCESS_SETUP_PENDING");
    // A missing row in this store's members view cannot prove that a global Auth
    // identity has no access elsewhere. Never delete it to compensate for a failed
    // or uncertain local assignment, including concurrent links in another store.
    return reply(502, pending, "ACCESS_SETUP_PENDING");
  } catch {
    // Do not forward Auth errors, request payloads or secrets to the client/logs.
    return reply(502, pending, "ACCESS_SETUP_PENDING");
  }
}
