"use client";
import { useId, useRef, useState } from "react";
import type { Member } from "./types";
import type { NewMemberInput } from "./member-input";
import AdminSelect from "./AdminSelect";
import AdminDialog from "./AdminDialog";
import AdminDrawerHeader from "./AdminDrawerHeader";
import AdminIcon from "./AdminIcon";

type Change = { p_email: string; p_display_name: string; p_role: string; p_active: boolean };
type Props = {
  members: Member[];
  current: Member | null;
  busy: boolean;
  message?: string;
  onSave: (change: Change) => Promise<boolean>;
  onCreate: (input: NewMemberInput) => Promise<boolean>;
};

export default function TeamPanel({ members, current, busy, onSave, onCreate, message }: Props) {
  const [editing, setEditing] = useState<Member | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [localError, setLocalError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const submitLock = useRef(false);
  const passwordId = useId();
  const working = busy || submitting;
  const roles = { superadmin: "Administrador", owner: "Proprietário", staff: "Vendedor" };
  const activeCount = members.filter(member => member.active).length;
  const adding = editing === null;

  function open(person: Member | null) {
    if (working || submitLock.current) return;
    setFailed(false);
    setLocalError("");
    setShowPassword(false);
    setEditing(person);
  }
  function close() {
    if (working) return;
    setEditing(undefined);
    setShowPassword(false);
  }

  return <section className="studio-team">
    <div className="studio-section-bar">
      <span className="studio-caption">{activeCount} {activeCount === 1 ? "acesso ativo" : "acessos ativos"}</span>
      <button disabled={working || !current} onClick={() => open(null)}>Adicionar pessoa <span aria-hidden="true">+</span></button>
    </div>
    <div className="admin-table-wrap"><table>
      <thead><tr><th>Pessoa</th><th>Perfil</th><th>Situação</th><th /></tr></thead>
      <tbody>{members.map(member => {
        const self = member.user_id === current?.user_id;
        const allowed = current?.role === "superadmin" || member.role === "staff";
        return <tr key={member.user_id}>
          <td><div className="studio-person"><span className="studio-avatar">{(member.display_name || member.email).slice(0, 2).toUpperCase()}</span><span><strong>{member.display_name || member.email.split("@")[0]} {self && <small>Você</small>}</strong><small>{member.email}</small></span></div></td>
          <td>{roles[member.role]}</td>
          <td><span className={"admin-status " + (member.active ? "is-paid" : "")}>{member.active ? "Ativo" : "Suspenso"}</span></td>
          <td>{allowed && <div className="admin-row-actions"><button className="admin-quiet" disabled={working} onClick={() => open(member)}>Editar</button>{!self && <button className="admin-quiet" disabled={working} onClick={() => void onSave({ p_email: member.email, p_display_name: member.display_name || member.email.split("@")[0], p_role: member.role, p_active: !member.active })}>{member.active ? "Suspender" : "Ativar"}</button>}</div>}</td>
        </tr>;
      })}</tbody>
    </table></div>
    <details className="studio-permission-guide"><summary>Como funcionam os perfis de acesso? <span>+</span></summary><div>
      <p><strong>Vendedor</strong> · Consulta o catálogo e atende seus próprios pedidos e clientes.</p>
      <p><strong>Proprietário</strong> · Gerencia a operação, o financeiro e os vendedores.</p>
      <p><strong>Administrador</strong> · Gerencia toda a loja e os perfis da equipe.</p>
      <p>Cada pessoa usa seu próprio login. Suspender um acesso preserva o histórico das vendas.</p>
    </div></details>
    {editing !== undefined && <AdminDialog onClose={close} labelledBy="team-editor-title"><div className="admin-modal-inner">
      <AdminDrawerHeader titleId="team-editor-title" title={adding ? "Adicionar pessoa" : "Editar pessoa"} eyebrow="EQUIPE" description={adding ? "Crie um acesso individual para a sua equipe." : "Defina como esta pessoa participa da loja."} busy={working} onClose={close} />
      <form className="admin-drawer-form" onSubmit={async event => {
        event.preventDefault();
        if (working || submitLock.current) return;
        const data = new FormData(event.currentTarget);
        const selectedRole = data.get("role");
        const role = selectedRole === "owner" || selectedRole === "superadmin" ? selectedRole : "staff";
        submitLock.current = true;
        setSubmitting(true);
        setFailed(false);
        setLocalError("");
        try {
          const saved = adding
            ? await onCreate({ name: String(data.get("name")).trim(), email: String(data.get("email")).trim(), password: String(data.get("password")), role })
            : await onSave({ p_email: String(data.get("email")), p_display_name: String(data.get("name")).trim(), p_role: role, p_active: editing?.active ?? true });
          setFailed(!saved);
          if (saved) {
            setEditing(undefined);
            setShowPassword(false);
          }
        } catch {
          setFailed(true);
          setLocalError("Não foi possível concluir. Tente novamente.");
        } finally {
          submitLock.current = false;
          setSubmitting(false);
        }
      }}>
        <label>Nome<input name="name" disabled={working} required minLength={2} maxLength={80} defaultValue={editing?.display_name || editing?.email.split("@")[0] || ""} placeholder="Nome do colaborador" autoComplete="name" /></label>
        <label>E-mail de acesso<input name="email" disabled={working} required type="email" defaultValue={editing?.email || ""} readOnly={!adding} placeholder="pessoa@loja.com.br" autoComplete="username" /></label>
        {adding && <div className="admin-password-group">
          <label htmlFor={passwordId}>Senha de acesso</label>
          <div className="admin-password-field"><input id={passwordId} name="password" type={showPassword ? "text" : "password"} required minLength={12} maxLength={128} disabled={working} autoComplete="new-password" placeholder="Crie uma senha para este acesso" aria-describedby={passwordId + "-hint"} /><button className="admin-password-toggle" type="button" disabled={working} aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"} title={showPassword ? "Ocultar senha" : "Mostrar senha"} aria-controls={passwordId} aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}><AdminIcon name={showPassword ? "eye-off" : "eye"} /></button></div>
          <small id={passwordId + "-hint"}>Use pelo menos 12 caracteres.</small>
        </div>}
        <label>Perfil<AdminSelect name="role" defaultValue={editing?.role || "staff"} disabled={working || editing?.user_id === current?.user_id}><option value="staff">Vendedor</option>{current?.role === "superadmin" && <option value="owner">Proprietário</option>}{current?.role === "superadmin" && <option value="superadmin">Administrador</option>}</AdminSelect>{editing?.user_id === current?.user_id && <input type="hidden" name="role" value={editing?.role} />}</label>
        <p className="studio-detail-note">{adding ? "A pessoa entrará no painel com seu próprio e-mail e senha." : "A senha atual não é exibida nem alterada neste formulário."}</p>
        {failed && <p className="admin-error" role="alert">{localError || message || "Não foi possível salvar. Confira os dados e tente novamente."}</p>}
        <footer className="admin-drawer-actions"><button type="button" className="admin-quiet" disabled={working} onClick={close}>Cancelar</button><button type="submit" disabled={working || !current}>{working ? (adding ? "Criando…" : "Salvando…") : (adding ? "Criar acesso" : "Salvar acesso")}</button></footer>
      </form>
    </div></AdminDialog>}
  </section>;
}
