"use client";
import type { ReactNode } from "react";
import BrandIdentity from "./branding/BrandIdentity";
import { useBrand } from "./branding/BrandProvider";
import AdminIcon from "./AdminIcon";
import type { Member } from "./types";

export type AdminTab = "overview" | "products" | "orders" | "sales" | "operations" | "customers" | "finance" | "members" | "settings";
export const adminNavigation: { id: AdminTab; label: string }[] = [
  { id: "overview", label: "Início" }, { id: "products", label: "Produtos" },
  { id: "orders", label: "Pedidos" }, { id: "sales", label: "Vendas" }, { id: "operations", label: "Protocolos" }, { id: "customers", label: "Clientes" },
  { id: "finance", label: "Financeiro" }, { id: "members", label: "Equipe" },
  { id: "settings", label: "Configurações" },
];
type Props = { tab: AdminTab; member: Member | null; pending: number; onTab: (tab: AdminTab) => void; onLogout: () => void; children: ReactNode };

export default function AdminShell({ tab, member, pending, onTab, onLogout, children }: Props) {
  const { brand } = useBrand();
  const name = member?.display_name || member?.email.split("@")[0] || "Administração";
  const role = member?.role === "staff" ? "Vendedor" : member?.role === "owner" ? "Proprietário" : "Administrador";
  const navigation = adminNavigation.filter(item => member?.role !== "staff" || !["finance", "members", "settings"].includes(item.id));
  function select(next: AdminTab) {
    onTab(next);
  }
  return <div className="admin-shell studio-shell">
    <header className="studio-header">
      <div className="studio-header-inner">
        <a href="/admin" className="studio-brand" aria-label={brand.displayName + " Administração"}><BrandIdentity /></a>
        <div className="studio-nav-wrap"><nav className="studio-navigation" aria-label="Painel administrativo">
          {navigation.map(item => <button key={item.id} aria-current={tab === item.id ? "page" : undefined} onClick={() => select(item.id)}>
            <AdminIcon name={item.id} /><span>{item.label}</span>
            {item.id === "orders" && pending > 0 && <span className="studio-count">{pending}</span>}
          </button>)}
        </nav></div>
        <div className="studio-account" aria-label="Sua conta">
          <span className="studio-avatar" aria-hidden="true">{name.slice(0, 2).toUpperCase()}</span>
          <span className="studio-account-name"><strong title={name}>{name}</strong><small>{role}</small></span>
          {member && <button type="button" className="studio-logout" aria-label="Sair da conta" title="Sair da conta" onClick={onLogout}><AdminIcon name="logout" /></button>}
        </div>
      </div>
    </header>
    <main className="admin-main studio-main" key={tab}>{children}</main>
    <footer className="studio-footer"><span>{brand.displayName}</span><a href="/" target="_blank" rel="noreferrer">Visitar a loja <span aria-hidden="true">↗</span></a><span>Administração · {new Date().getFullYear()}</span></footer>
  </div>;
}
