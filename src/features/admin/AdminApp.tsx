"use client";
import { useCallback, useEffect, useRef, useState } from "react";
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
import FinancePanel from "./operations/FinancePanel";
import OperationsPanel from "./operations/OperationsPanel";
import OperationTicketDetails from "./operations/OperationTicketDetails";
import OperationTicketEditor from "./operations/OperationTicketEditor";

type Snapshot = Awaited<ReturnType<typeof loadAdmin>>;
const titles: Record<Tab, string> = {
  overview: "Sua loja, em perspectiva.",
  products: "Produtos",
  orders: "Pedidos",
  sales: "Vendas e recebimentos",
  operations: "Protocolos",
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
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [returnOrderId, setReturnOrderId] = useState<string | null>(null);
  const [productSearchRevision, setProductSearchRevision] = useState(0);
  const refresh = useCallback(async () => {
    const request = ++revision.current;
    try {
      const data = await loadAdmin(store.id);
      if (request !== revision.current || scope.current !== store.id) return;
      const nextAccess = data.member.user_id + ":" + data.member.role;
      if (access.current !== nextAccess) { setEditor(undefined); setStockProduct(undefined); setHistoryProduct(null); setAction(null); setSelectedOrder(null); setSelectedTicketId(null); setReturnOrderId(null); }
      access.current = nextAccess;
      setSnapshot(data); setPhase("ready"); setMessage("");
    } catch (e) {
      if (request !== revision.current || scope.current !== store.id) return;
      access.current = null; setEditor(undefined); setStockProduct(undefined); setHistoryProduct(null); setAction(null); setSelectedOrder(null); setSelectedTicketId(null); setReturnOrderId(null);
      setSnapshot(null); setMessage(e instanceof Error ? e.message : "Não foi possível carregar os dados."); setPhase("denied");
    }
  }, [store.id]);
  useEffect(() => {
    revision.current++; access.current = null; setSnapshot(null); setEditor(undefined); setStockProduct(undefined); setHistoryProduct(null); setAction(null); setSelectedOrder(null); setSelectedTicketId(null); setReturnOrderId(null); setSearch(""); setMessage("");
    if (!client) { setPhase("ready"); return; }
    let active = true, authEvents = 0;
    setPhase("loading");
    const session = observeAdminSession({
      invalidate(userId) {
        revision.current++; access.current = null;
        setSnapshot(null); setEditor(undefined); setStockProduct(undefined); setHistoryProduct(null); setAction(null); setSelectedOrder(null); setSelectedTicketId(null); setReturnOrderId(null); setTab("overview"); setProductFocus("all"); setProductSearchRevision(0); setSearch(""); setMessage(""); setBusy(false);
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
  async function openOrderById(id: string) {
    const existing = snapshot?.orders.find(order => order.id === id);
    if (existing) { setSelectedOrder(existing); return; }
    const expectedAccess = access.current, expectedRevision = revision.current;
    if (!client || !snapshot || !expectedAccess) return;
    try {
      const [record, lines] = await Promise.all([
        client.from("tenant_orders").select("*").eq("store_id", store.id).eq("id", id).single(),
        (snapshot.member.role === "staff" ? client.from("tenant_staff_order_items") : client.from("tenant_order_items")).select("*").eq("store_id", store.id).eq("order_id", id),
      ]);
      if (expectedRevision !== revision.current || scope.current !== store.id || access.current !== expectedAccess) return;
      const verified = await client.rpc("store_role", { p_store_id: store.id });
      if (record.error || lines.error || !record.data || verified.error || verified.data !== snapshot.member.role) throw new Error("Este pedido não está disponível para seu acesso. Atualize o painel para conferir.");
      if (expectedRevision !== revision.current || scope.current !== store.id || access.current !== expectedAccess) return;
      const order = record.data;
      setSnapshot(previous => previous ? { ...previous, orders: [...previous.orders.filter(row => row.id !== id), order], items: [...previous.items.filter(row => row.order_id !== id), ...(lines.data ?? [])] } : previous);
      setSelectedOrder(order);
    } catch (failure) { if (access.current === expectedAccess && scope.current === store.id) setMessage(failure instanceof Error ? failure.message : "Não foi possível abrir o pedido."); }
  }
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
                : tab === "orders" ? "Acompanhe cada atendimento, do pedido ao pagamento." : tab === "sales" ? "Vendas confirmadas, pagamentos e valores a receber." : tab === "operations" ? "Compras, vendas e atendimentos com protocolo e histórico." : tab === "customers" ? "Contatos e histórico de atendimento." : tab === "members" ? "Pessoas e acessos da sua loja." : tab === "finance" ? "Vendas recebidas, outras entradas e despesas da loja." : "A identidade e as formas de recebimento da sua loja."}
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
          onOpenTicket={setSelectedTicketId}
        />
      )}
      {tab === "orders" && <OrdersPanel orders={orders} installments={snapshot?.installments || []} payments={snapshot?.payments || []} manager={canManage} busy={busy} onSaved={refresh} onOpen={setSelectedOrder} onTransition={(id,status)=>void run("transition_order",{p_id:id,p_status:status})}/>}
      {tab === "sales" && <SalesPanel orders={orders} items={snapshot?.items || []} installments={snapshot?.installments || []} payments={snapshot?.payments || []} manager={canManage} onOpen={setSelectedOrder}/>}
      {tab === "customers" && <CustomersPanel orders={orders} manager={canManage} onOrder={setSelectedOrder}/>}
      {tab === "finance" && canManage && <FinancePanel revision={snapshot} connected={canOperate} onOpenTicket={setSelectedTicketId}/>}
      {tab === "operations" && <OperationsPanel manager={canManage} connected={canOperate} products={rows} orders={orders} items={snapshot?.items ?? []} revision={snapshot} onSaved={refresh} onOpen={setSelectedTicketId}/>}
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
          onOpenTicket={id => { setSelectedOrder(null); setSelectedTicketId(id); }}
          onReturn={() => { setReturnOrderId(selectedOrder.id); setSelectedOrder(null); }}
        />
      )}
      {selectedTicketId && snapshot && <OperationTicketDetails key={store.id + selectedTicketId} id={selectedTicketId} manager={canManage} products={snapshot.products} onClose={() => setSelectedTicketId(null)} onSaved={refresh} onOpenOrder={id => void openOrderById(id)}/>}
      {returnOrderId && snapshot && <OperationTicketEditor kind="return" initialOrderId={returnOrderId} products={rows} orders={orders} items={snapshot.items} onClose={() => setReturnOrderId(null)} onCreated={async id => { await refresh(); setReturnOrderId(null); setSelectedTicketId(id); }}/>}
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
