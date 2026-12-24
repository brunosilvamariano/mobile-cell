"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { money } from "@/lib/format";
import { getSupabase } from "@/lib/supabase/browser";
import { createMember, loadAdmin, mutate, type AdminMutation, type MutationArgs } from "./service";
import { useStore } from "@/components/store/StoreProvider";
import type { NewMemberInput } from "./member-input";
import type { AdminProduct, Order } from "./types";
import { observeAdminSession } from "./auth-session";
import Login from "./Login";
import BrandSettings from "./branding/BrandSettings";
import BrandIdentity from "./branding/BrandIdentity";
import Dashboard from "./Dashboard";
import AdminShell, {
  adminNavigation as navigation,
  type AdminTab as Tab,
} from "./AdminShell";
import ProductEditor from "./ProductEditor";
import ProductsPanel from "./ProductsPanel";
import StockMovementEditor from "./StockMovementEditor";
import ProductHistory from "./ProductHistory";
import FinancialEntryEditor from "./FinancialEntryEditor";
import OrderEditor from "./OrderEditor";
import OrderDetails from "./OrderDetails";
import OrdersPanel from "./OrdersPanel";
import SalesPanel from "./SalesPanel";
import PixSettings from "./pix/PixSettings";
import CustomersPanel from "./CustomersPanel";
import TeamPanel from "./TeamPanel";

type Snapshot = Awaited<ReturnType<typeof loadAdmin>>;
const titles: Record<Tab, string> = {
  overview: "Sua loja, em perspectiva.",
  products: "Produtos",
  orders: "Pedidos",
  sales: "Vendas e recebimentos",
  customers: "Clientes",
  finance: "Financeiro",
  members: "Equipe",
  settings: "Configurações",
};
export default function AdminApp() {
  const store = useStore();
  const scope = useRef(store.id), revision = useRef(0), access = useRef<string | null>(null);
  scope.current = store.id;
  const client = getSupabase(store.id),
    configured = Boolean(client);
  const [phase, setPhase] = useState<"loading" | "login" | "ready" | "denied">(
    configured ? "loading" : "ready",
  );
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null),
    [tab, setTab] = useState<Tab>("overview"),
    [search, setSearch] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [editor, setEditor] = useState<AdminProduct | null | undefined>(undefined),
    [action, setAction] = useState<"finance" | "order" | null>(null);
  const [stockProduct, setStockProduct] = useState<
    AdminProduct | null | undefined
  >(undefined);
  const [historyProduct, setHistoryProduct] = useState<AdminProduct | null>(
    null,
  );
  const [productFocus,setProductFocus] = useState("all");
  const [productSearchRevision, setProductSearchRevision] = useState(0);
  const refresh = useCallback(async () => {
    const request = ++revision.current;
    try {
      const data = await loadAdmin(store.id);
      if (request !== revision.current || scope.current !== store.id) return;
      const nextAccess = data.member.user_id + ":" + data.member.role;
      if (access.current !== nextAccess) { setEditor(undefined); setStockProduct(undefined); setHistoryProduct(null); setAction(null); setSelectedOrder(null); }
      access.current = nextAccess;
      setSnapshot(data); setPhase("ready"); setMessage("");
    } catch (e) {
      if (request !== revision.current || scope.current !== store.id) return;
      access.current = null; setEditor(undefined); setStockProduct(undefined); setHistoryProduct(null); setAction(null); setSelectedOrder(null);
      setSnapshot(null); setMessage(e instanceof Error ? e.message : "Não foi possível carregar os dados."); setPhase("denied");
    }
  }, [store.id]);
  useEffect(() => {
    revision.current++; access.current = null; setSnapshot(null); setEditor(undefined); setStockProduct(undefined); setHistoryProduct(null); setAction(null); setSelectedOrder(null); setSearch(""); setMessage("");
    if (!client) { setPhase("ready"); return; }
    let active = true, authEvents = 0;
    setPhase("loading");
    const session = observeAdminSession({
      invalidate(userId) {
        revision.current++; access.current = null;
        setSnapshot(null); setEditor(undefined); setStockProduct(undefined); setHistoryProduct(null); setAction(null); setSelectedOrder(null); setTab("overview"); setProductFocus("all"); setProductSearchRevision(0); setSearch(""); setMessage(""); setBusy(false);
        setPhase(userId ? "loading" : "login");
      },
      load: refresh,
    });
    void client.auth.getSession().then(({ data }) => { if (active && authEvents === 0) session.update(data.session?.user.id ?? null); }).catch(() => {
      if (active && authEvents === 0) { session.update(null); setMessage("Não foi possível verificar sua sessão. Entre novamente."); }
    });
    const { data } = client.auth.onAuthStateChange((_event, nextSession) => { if (active) { authEvents++; session.update(nextSession?.user.id ?? null); } });
    return () => { active = false; session.dispose(); revision.current++; data.subscription.unsubscribe(); };
  }, [client, refresh]);
  async function run<N extends AdminMutation>(name: N, values: MutationArgs[N]) {
    setBusy(true);
    setMessage("");
    try {
      await mutate(store.id, name, values);
      await refresh();
      setMessage("Alteração salva.");
      return true;
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Não foi possível concluir.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  function setSelectedOrder(order: Order | null) { setSelectedOrderId(order?.id ?? null); }
  async function addMember(input: NewMemberInput) {
    setBusy(true);
    setMessage("");
    try {
      await createMember(store.id, input);
      await refresh();
      setMessage("Acesso criado. A pessoa já pode entrar com o próprio e-mail e senha.");
      return true;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível criar o acesso.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  const role = snapshot?.member.role;
  const canManage = Boolean(snapshot && role !== "staff"),
    canOperate = Boolean(snapshot);
  const rows = snapshot?.products || [];
  const orders = snapshot?.orders || [],
    entries = snapshot?.entries || [];
  const selectedOrder = orders.find(order => order.id === selectedOrderId) ?? null;
  const revenue = entries
    .filter((entry) => entry.kind === "income")
    .reduce((sum, entry) => sum + entry.amount, 0);
  const expenses = entries
    .filter((entry) => entry.kind === "expense")
    .reduce((sum, entry) => sum + entry.amount, 0);
  if (phase === "loading")
    return (
      <main className="auth-boot">
        <BrandIdentity />
        <div role="status">
          <span className="auth-spinner" aria-hidden="true" />
          Preparando seu painel…
        </div>
      </main>
    );
  if (phase === "login") return <Login onSuccess={refresh} />;
  if (phase === "denied")
    return (
      <main className="admin-login">
        <h1>Acesso administrativo</h1>
        <p role="alert">{message}</p>
        <button onClick={() => void refresh()}>Tentar novamente</button>
        <button
          className="admin-quiet"
          onClick={() => void client?.auth.signOut()}
        >
          Voltar ao login
        </button>
      </main>
    );
  return (
    <AdminShell
      tab={tab}
      member={snapshot?.member || null}
      pending={orders.filter((order) => order.status === "pending").length}
      onTab={(next) => {
        if(next==="products") setProductFocus("all");
        setTab(next);
        setSearch("");
      }}
      onLogout={() => void client?.auth.signOut()}
    >
      {!snapshot && (
        <div className="admin-setup">
          <div>
            <strong>Vamos conectar sua operação.</strong>
            <p>
              Configure o Supabase para ativar login, estoque, pedidos e
              financeiro. As alterações serão liberadas após a conexão.
            </p>
          </div>
          <button onClick={() => setTab("settings")}>Ver configuração</button>
        </div>
      )}
      <div
        className={
          "admin-page-heading" +
          (tab === "overview" ? " star-overview-heading" : "")
        }
      >
        <div>
          <span className="admin-eyebrow">
            {navigation.find((item) => item.id === tab)?.label}
          </span>
          <h1>{titles[tab]}</h1>
          <p>
            {tab === "overview"
              ? "Acompanhe os dados da operação e as próximas ações."
              : tab === "products"
                ? "Cada detalhe do seu catálogo, no lugar."
                : tab === "orders" ? "Acompanhe cada atendimento, do pedido ao pagamento." : tab === "sales" ? "Vendas confirmadas, pagamentos e valores a receber." : tab === "customers" ? "Contatos e histórico de atendimento." : tab === "members" ? "Pessoas e acessos da sua loja." : tab === "finance" ? "Vendas recebidas, outras entradas e despesas da loja." : "A identidade e as formas de recebimento da sua loja."}
          </p>
        </div>
        {tab === "products" && (
          <div className="admin-product-heading-actions">
            <button
              className="admin-quiet"
              disabled={!canManage}
              onClick={() => setStockProduct(null)}
            >
              Registrar movimentação
            </button>
            <button disabled={!canManage} onClick={() => setEditor(null)}>
              + Novo produto
            </button>
          </div>
        )}
        {tab === "finance" && canManage && (
          <button disabled={!canManage} onClick={() => setAction("finance")}>
            Novo lançamento
          </button>
        )}
        {tab === "orders" && (
          <button disabled={!canOperate} onClick={() => setAction("order")}>
            Criar pedido
          </button>
        )}
      </div>
      {message && (
        <p role="status" className="admin-message">
          {message}
        </p>
      )}
      {tab === "overview" && (
        <Dashboard
          products={rows}
          items={snapshot?.items || []}
          onOrder={setSelectedOrder}
          orders={orders}
          entries={entries}
          member={snapshot?.member || null}
          onOrders={() => setTab("orders")}
          onProducts={(focus="all") => {setProductFocus(focus);setProductSearchRevision(v=>v+1);setTab("products");}}
          onNewOrder={() => setAction("order")}
          onFinance={() => setTab("finance")}
        />
      )}{" "}
      {tab === "products" && (
        <ProductsPanel
          key={productSearchRevision}
          products={rows}
          movements={snapshot?.movements || []}
          search={search}
          onSearch={setSearch}
          connected={canOperate}
          canManage={canManage}
          initialFocus={productFocus}
          onSaved={refresh}
          onEdit={setEditor}
          onMove={setStockProduct}
          onHistory={setHistoryProduct}
        />
      )}
      {tab === "orders" && <OrdersPanel orders={orders} installments={snapshot?.installments || []} payments={snapshot?.payments || []} manager={canManage} busy={busy} onOpen={setSelectedOrder} onTransition={(id,status)=>void run("transition_order",{p_id:id,p_status:status})}/>}
      {tab === "sales" && <SalesPanel orders={orders} items={snapshot?.items || []} installments={snapshot?.installments || []} payments={snapshot?.payments || []} manager={canManage} onOpen={setSelectedOrder}/>}
      {tab === "customers" && <CustomersPanel orders={orders} manager={canManage} onOrder={setSelectedOrder}/>}
      {tab === "finance" && canManage && (
        <>
          <div className="admin-metrics">
            <article>
              <span>Entradas</span>
              <strong>{snapshot ? money(revenue) : "—"}</strong>
            </article>
            <article>
              <span>Saídas</span>
              <strong>{snapshot ? money(expenses) : "—"}</strong>
            </article>
            <article>
              <span>Saldo dos lançamentos</span>
              <strong>{snapshot ? money(revenue - expenses) : "—"}</strong>
              <small>Entradas menos saídas registradas</small>
            </article>
          </div>
          <section className="admin-panel">
            <header>
              <h2>Histórico financeiro</h2>
            </header>
            <div className="admin-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Descrição</th>
                    <th>Data</th>
                    <th>Tipo</th>
                    <th>Categoria</th>
                    <th>Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr key={entry.id}>
                      <td>{entry.description}</td>
                      <td>
                        {entry.occurred_on.split("-").reverse().join("/")}
                      </td>
                      <td>{entry.kind === "income" ? "Entrada" : "Saída"}</td>
                      <td>{entry.order_id ? entry.kind === "income" ? "Vendas" : "Estorno de venda" : entry.kind === "income" ? "Outras entradas" : "Compras e despesas"}</td>
                      <td>{money(entry.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!entries.length && (
              <div className="admin-empty">
                <h3>Seus lançamentos ficam aqui.</h3>
                <p>
                  Pagamentos confirmados geram uma entrada vinculada ao pedido.
                </p>
              </div>
            )}
          </section>
        </>
      )}
      {tab === "members" && canManage && <TeamPanel message={message} members={snapshot?.members||[]} current={snapshot?.member||null} busy={busy} onCreate={addMember} onSave={change=>run("configure_member",change)}/>}
      {tab === "settings" && role !== "staff" &&
        (snapshot ? (
          <><BrandSettings /><PixSettings /></>
        ) : (
          <section className="admin-panel admin-settings">
            <h2>Ativação do painel</h2>
            <ol>
              <li>
                Crie um projeto Supabase e desative o cadastro público em Auth.
              </li>
              <li>
                Execute a migração de banco em{" "}
                <code>supabase/migrations/001_admin.sql</code>.
              </li>
              <li>
                Execute <code>supabase/seed.sql</code> para importar o catálogo.
              </li>
              <li>
                Crie seu usuário no Supabase Auth e vincule-o como superadmin
                conforme o guia em <code>docs/admin.md</code>.
              </li>
              <li>
                Configure as variáveis do arquivo <code>.env.example</code> e
                reinicie o site.
              </li>
            </ol>
            <p>
              O painel identifica o usuário pelo login e o banco confere as
              permissões a cada leitura ou alteração.
            </p>
            <a
              href="https://supabase.com/dashboard"
              target="_blank"
              rel="noreferrer"
            >
              Abrir Supabase ↗
            </a>
          </section>
        ))}
      {selectedOrder && snapshot && (
        <OrderDetails
          order={selectedOrder}
          manager={canManage}
          onSaved={refresh}
          items={snapshot.items.filter(
            (item) => item.order_id === selectedOrder.id,
          )}
          onClose={() => setSelectedOrder(null)}
        />
      )}
      {editor !== undefined && canManage && (
        <ProductEditor
          product={editor}
          catalog={snapshot?.products ?? []}
          onClose={() => setEditor(undefined)}
          onSaved={refresh}
        />
      )}
      {action === "order" && canOperate && (
        <OrderEditor
          products={rows}
          member={snapshot?.member||null}
          onClose={() => setAction(null)}
          onSaved={async orderId => { await refresh(); setSelectedOrderId(orderId); }}
        />
      )}
      {stockProduct !== undefined && canManage && (
        <StockMovementEditor
          products={rows}
          product={stockProduct}
          onClose={() => setStockProduct(undefined)}
          onSaved={refresh}
        />
      )}
      {historyProduct && canManage && (
        <ProductHistory
          product={historyProduct}
          onClose={() => setHistoryProduct(null)}
        />
      )}
      {action === "finance" && canManage && (
        <FinancialEntryEditor
          onClose={() => setAction(null)}
          onSaved={refresh}
        />
      )}
    </AdminShell>
  );
}
