"use client";
import { useRef, useState } from "react";
import { useStore } from "@/components/store/StoreProvider";
import { money } from "@/lib/format";
import { formatContactPhone } from "@/lib/br";
import AdminSelect from "./AdminSelect";
import AdminDialog from "./AdminDialog";
import AdminDrawerHeader from "./AdminDrawerHeader";
import AdminMoneyInput from "./AdminMoneyInput";
import { parseMoneyInputCents } from "@/lib/money-input";
import { whatsappNumber } from "./receipts/whatsapp";
import type { AdminProduct, Member, OrderPaymentPlan, PaymentMethod } from "./types";
import { mutate } from "./service";
import { buildInstallmentSchedule, calculateOrderTotals, dateWithOffset, installmentLabel, paymentMethodLabels, shortDate, todayLocal } from "./order-payments";
import "./order-editor-payments.css";

type Props = {
  member: Member | null;
  products: AdminProduct[];
  onClose: () => void;
  onSaved: (orderId: string) => Promise<void>;
};
type Line = { key: string; product_id: string; quantity: number };
type PaymentPreview = {
  plan: OrderPaymentPlan;
  cashTotal: number;
  installmentTotal: number;
  total: number;
  schedule: ReturnType<typeof buildInstallmentSchedule>;
};
const paymentMethods: PaymentMethod[] = ["pix", "cash", "debit", "credit", "store_credit"];

export default function OrderEditor({ products, member, onClose, onSaved }: Props) {
  const store = useStore();
  const available = products.filter(product => product.price !== null);
  const [lines, setLines] = useState<Line[]>([{ key: crypto.randomUUID(), product_id: available[0]?.id || "", quantity: 1 }]);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [contact, setContact] = useState(""), [contactTouched, setContactTouched] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>("pix");
  const [pricing, setPricing] = useState<OrderPaymentPlan["pricing"]>("cash");
  const [count, setCount] = useState("1");
  const [hasEntry, setHasEntry] = useState(false), [entry, setEntry] = useState("");
  const [firstDue, setFirstDue] = useState(todayLocal), [entryDue, setEntryDue] = useState(todayLocal);
  const [createdOrderId, setCreatedOrderId] = useState<string | null>(null);
  const submitting = useRef(false);
  const creationRequest = useRef(crypto.randomUUID());
  const createdOrder = useRef<string | null>(null);
  const locked = busy || Boolean(createdOrderId);
  const installmentMethod = method === "credit" || method === "store_credit";
  const today = todayLocal(), minimumDate = dateWithOffset(today, -366), maximumDate = dateWithOffset(today, 3660);

  let payment: PaymentPreview | null = null;
  let previewError = "";
  let totals: ReturnType<typeof calculateOrderTotals> | null = null;
  try {
    totals = calculateOrderTotals(available, lines);
    const downPayment = installmentMethod && hasEntry ? parseMoneyInputCents(entry) : 0;
    if (installmentMethod && hasEntry && downPayment <= 0) throw new Error("Informe uma entrada maior que zero.");
    const plan: OrderPaymentPlan = {
      method,
      pricing: installmentMethod ? pricing : "cash",
      installment_count: installmentMethod ? Number(count) : 1,
      down_payment: downPayment,
      first_due_date: firstDue,
      request_id: creationRequest.current,
      ...(downPayment > 0 ? { down_payment_due_date: entryDue } : {}),
    };
    const total = plan.pricing === "catalog_installment" ? totals.installmentTotal : totals.cashTotal;
    payment = { ...totals, total, plan, schedule: buildInstallmentSchedule(total, plan) };
  } catch (e) {
    previewError = e instanceof Error ? e.message : "Confira as condições de pagamento.";
  }
  const chosenTotal = totals ? installmentMethod && pricing === "catalog_installment" ? totals.installmentTotal : totals.cashTotal : null;

  function changeLine(key: string, values: Partial<Line>) {
    setLines(previous => previous.map(line => line.key === key ? { ...line, ...values } : line));
    setError("");
  }

  return <AdminDialog onClose={() => { if (!busy) onClose(); }} labelledBy="order-title">
    <div className="admin-modal-inner admin-order-editor">
      <AdminDrawerHeader titleId="order-title" title="Novo pedido" eyebrow="ATENDIMENTO" description="Cliente, produtos e condições de pagamento no mesmo atendimento." busy={busy} onClose={onClose} />
      <form aria-busy={busy} onSubmit={async event => {
        event.preventDefault();
        if (submitting.current) return;
        submitting.current = true;
        setBusy(true);
        setError("");
        try {
          let orderId = createdOrder.current;
          if (!orderId) {
            if (!payment) throw new Error(previewError || "Confira as condições de pagamento.");
            const data = new FormData(event.currentTarget);
            const customer = String(data.get("customer") ?? "").trim();
            const contact = whatsappNumber(String(data.get("contact") ?? ""));
            if (customer.length < 2 || customer.length > 160) throw new Error("Informe o nome do cliente, com até 160 caracteres.");
            if (!contact) {
              setContactTouched(true);
              (event.currentTarget.elements.namedItem("contact") as HTMLInputElement | null)?.focus();
              throw new Error("Informe um telefone válido com DDD: (47) 99999-9999.");
            }
            const result = await mutate(store.id, "create_order_v2", {
              p_customer: customer, p_contact: contact,
              p_notes: String(data.get("notes") ?? "").trim(),
              p_items: lines.map(({ product_id, quantity }) => ({ product_id, quantity })),
              p_payment: payment.plan,
            });
            if (typeof result !== "string" || !result) throw new Error("Não foi possível confirmar o número do pedido. Confira a lista antes de tentar novamente.");
            orderId = result;
            createdOrder.current = result;
            setCreatedOrderId(result);
          }
          await onSaved(orderId);
          onClose();
        } catch (e) {
          setError(createdOrder.current ? "O pedido foi criado. Não foi possível atualizar a tela; clique em Abrir pedido para continuar." : e instanceof Error ? e.message : "Não foi possível criar o pedido.");
        } finally {
          submitting.current = false;
          setBusy(false);
        }
      }}>
        <div className="premium-order-owner">
          <span>Responsável por esta venda</span>
          <strong>{member?.display_name || member?.email.split("@")[0] || "Seu acesso individual"}</strong>
          <small>Seu acesso individual identifica esta venda e permanece no histórico.</small>
        </div>
        <div className="admin-form-grid">
          <label>Nome do cliente<input name="customer" placeholder="Nome completo" autoComplete="name" required minLength={2} maxLength={160} disabled={locked} /></label>
          <label>Telefone / WhatsApp<input name="contact" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="(47) 99999-9999" required maxLength={40} value={contact} disabled={locked} aria-invalid={contactTouched && !whatsappNumber(contact) || undefined} aria-describedby={contactTouched && !whatsappNumber(contact) ? "order-contact-error" : undefined} onChange={event => { setContact(formatContactPhone(event.target.value)); setError(""); }} onBlur={() => setContactTouched(true)}/>{contactTouched && !whatsappNumber(contact) && <small id="order-contact-error" className="admin-standard-error">Informe o telefone completo com DDD.</small>}</label>
        </div>
        <fieldset className="order-editor-items">
          <legend>Itens do pedido</legend>
          {lines.map((line, index) => <div className="admin-order-line" key={line.key}>
            <label>Produto {index + 1}<AdminSelect value={line.product_id} required disabled={locked || !available.length} onChange={event => changeLine(line.key, { product_id: event.target.value })}>
              {available.length ? available.map(product => <option value={product.id} key={product.id}>{product.name} · {product.category} · {money(product.price!)}</option>) : <option value="">Cadastre um produto com preço</option>}
            </AdminSelect></label>
            <label>Qtd.<input type="number" min={1} max={99} required inputMode="numeric" disabled={locked} value={line.quantity || ""} onChange={event => changeLine(line.key, { quantity: Number(event.target.value) })} /></label>
            <button type="button" aria-label={"Remover item " + (index + 1)} className="admin-quiet" disabled={locked || lines.length === 1} onClick={() => { setLines(previous => previous.filter(item => item.key !== line.key)); setError(""); }}>×</button>
          </div>)}
          <button type="button" className="admin-quiet" disabled={locked || !available.length || lines.length >= 100} onClick={() => { setLines(previous => [...previous, { key: crypto.randomUUID(), product_id: available[0].id, quantity: 1 }]); setError(""); }}>+ Adicionar produto</button>
        </fieldset>

        <section className="order-editor-payment" aria-labelledby="order-payment-heading">
          <header><span>CONDIÇÕES</span><h3 id="order-payment-heading">Como será o pagamento?</h3></header>
          <div className="admin-form-grid">
            <label>Forma de pagamento<AdminSelect name="payment_method" value={method} disabled={locked} onChange={event => { setMethod(event.target.value as PaymentMethod); setError(""); }}>{paymentMethods.map(value => <option key={value} value={value}>{paymentMethodLabels[value]}</option>)}</AdminSelect></label>
            {installmentMethod && <label>{method === "credit" ? "Parcelas no cartão" : "Número de parcelas"}<input name="installment_count" type="number" min={1} max={48} step={1} required disabled={locked} value={count} onChange={event => { setCount(event.target.value); setError(""); }} /><small>De 1 a 48 parcelas.</small></label>}
          </div>
          {method === "credit" && <p className="order-payment-context">Pagamento na maquininha da loja. As parcelas são pagas à operadora; o recebimento da loja fica em um lançamento.</p>}
          {method === "store_credit" && <p className="order-payment-context">Parcelamento direto com a loja. Cada parcela terá seu vencimento e será baixada quando o cliente pagar.</p>}
          {installmentMethod && <fieldset className="order-payment-pricing">
            <legend>Preço utilizado</legend>
            <div role="group" aria-label="Preço utilizado no pedido">
              <button type="button" aria-pressed={pricing === "cash"} disabled={locked} onClick={() => { setPricing("cash"); setError(""); }}><span>Preço à vista</span><strong>{totals ? money(totals.cashTotal) : "—"}</strong></button>
              <button type="button" aria-pressed={pricing === "catalog_installment"} disabled={locked} onClick={() => { setPricing("catalog_installment"); setError(""); }}><span>Condição parcelada do catálogo</span><strong>{totals ? money(totals.installmentTotal) : "—"}</strong></button>
            </div>
            <small>Os valores acompanham os produtos e quantidades do pedido.</small>
          </fieldset>}
          {installmentMethod && <label className="admin-check order-payment-entry-toggle"><input type="checkbox" checked={hasEntry} disabled={locked} onChange={event => { setHasEntry(event.target.checked); setError(""); }} />Cliente vai dar uma entrada</label>}
          {installmentMethod && hasEntry && <div className="admin-form-grid order-payment-entry-fields">
            <label>Valor da entrada (R$)<AdminMoneyInput name="down_payment" value={entry} required minCents={1} disabled={locked} onValueChange={value => { setEntry(value); setError(""); }}/></label>
            <label>Data prevista da entrada<input name="down_payment_due_date" type="date" required min={minimumDate} max={maximumDate} value={entryDue} disabled={locked} onChange={event => { setEntryDue(event.target.value); setError(""); }} /></label>
          </div>}
          <label>{method === "store_credit" ? "Primeiro vencimento" : method === "credit" ? "Recebimento previsto do cartão" : "Data prevista do pagamento"}<input name="first_due_date" type="date" required min={minimumDate} max={maximumDate} value={firstDue} disabled={locked} onChange={event => { setFirstDue(event.target.value); setError(""); }} /></label>
        </section>

        <div className="admin-order-total order-editor-total"><span>{installmentMethod ? "Total do pedido" : "Total à vista"}</span><strong>{chosenTotal == null ? "—" : money(chosenTotal)}</strong></div>
        <section className="order-payment-preview" aria-label="Previsão de pagamentos">
          <header><h3>Previsão de pagamentos</h3><span>{payment ? payment.schedule.length + (payment.schedule.length === 1 ? " pagamento" : " pagamentos") : "Confira os campos"}</span></header>
          {payment ? <ol className="order-payment-schedule">
            {payment.schedule.map(row => <li key={row.number}><span>{installmentLabel({ payment_method: payment.plan.method, installment_count: payment.plan.installment_count }, row.number)}</span><time dateTime={row.due_date}>{shortDate(row.due_date)}</time><strong>{money(row.amount)}</strong></li>)}
          </ol> : <p className="order-payment-incomplete">{previewError}</p>}
          {method === "store_credit" && payment && payment.plan.installment_count > 1 && <small>Vencimentos mensais. Nos meses mais curtos, a data se ajusta ao último dia do mês.</small>}
        </section>
        <label>Observações<textarea name="notes" rows={3} maxLength={2000} placeholder="Preferências do cliente ou detalhes do atendimento." disabled={locked} /></label>
        <p className="admin-panel-copy order-editor-next-step">Criar o pedido registra este plano de pagamento. O estoque é atualizado ao confirmar a venda; as baixas são registradas quando os pagamentos forem recebidos.</p>
        {error && <p role="alert" className="admin-error">{error}</p>}
        <footer className="admin-drawer-actions">
          <button type="button" className="admin-quiet" disabled={busy} onClick={onClose}>Cancelar</button>
          <button type="submit" disabled={busy || (!createdOrderId && !payment)}>{busy ? createdOrderId ? "Abrindo…" : "Criando…" : createdOrderId ? "Abrir pedido" : "Criar pedido"}</button>
        </footer>
      </form>
    </div>
  </AdminDialog>;
}
