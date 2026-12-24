"use client";
import { useStore } from "@/components/store/StoreProvider";
import AdminSelect from "./AdminSelect";
import AdminMoneyInput from "./AdminMoneyInput";
import { parseMoneyInputCents } from "@/lib/money-input";
import { useState } from "react";
import AdminDialog from "./AdminDialog";
import AdminDrawerHeader from "./AdminDrawerHeader";
import { mutate } from "./service";
export default function FinancialEntryEditor({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const store = useStore();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [amount, setAmount] = useState("");
  return (
    <AdminDialog
      onClose={() => {
        if (!busy) onClose();
      }}
      labelledBy="finance-entry-title"
    >
      <div className="admin-modal-inner">
        <AdminDrawerHeader
          titleId="finance-entry-title"
          title="Outras entradas e despesas"
          eyebrow="FINANCEIRO"
          description="Registre despesas avulsas da loja e outras entradas."
          busy={busy}
          onClose={onClose}
        />
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            setBusy(true);
            setError("");
            try {
              const cents = parseMoneyInputCents(String(data.get("amount") ?? ""));
              if (cents < 1) throw new Error("Informe um valor maior que zero.");
              await mutate(store.id, "add_financial_entry", {
                p_kind: String(data.get("kind")),
                p_amount: cents,
                p_description: String(data.get("description")).trim(),
                p_date: String(data.get("date")),
              });
              await onSaved();
              onClose();
            } catch (e) {
              setError(
                e instanceof Error
                  ? e.message
                  : "Não foi possível registrar o lançamento.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Tipo
            <AdminSelect name="kind" disabled={busy}>
              <option value="expense">Saída / despesa avulsa</option>
              <option value="income">Outra entrada</option>
            </AdminSelect>
          </label>
          <div className="admin-form-grid">
            <label>
              Valor (R$)
              <AdminMoneyInput
                name="amount"
                value={amount}
                onValueChange={value => { setAmount(value); setError(""); }}
                minCents={1}
                required
                disabled={busy}
              />
            </label>
            <label>
              Data
              <input
                name="date"
                type="date"
                defaultValue={new Date().toLocaleDateString("sv-SE")}
                required
                disabled={busy}
              />
            </label>
          </div>
          <label>
            Descrição
            <input
              name="description"
              minLength={3}
              required
              maxLength={250}
              placeholder="Ex.: aluguel, transporte ou conta da loja"
              disabled={busy}
            />
          </label>
          <p className="admin-panel-copy">As vendas entram automaticamente pelas baixas dos pedidos. Para compras de aparelhos com fornecedor, estoque e pagamento, use Protocolos → Registrar compra. Este lançamento avulso não altera o estoque.</p>
          {error && (
            <p role="alert" className="admin-error">
              {error}
            </p>
          )}
          <footer className="admin-drawer-actions">
            <button
              type="button"
              className="admin-quiet"
              disabled={busy}
              onClick={onClose}
            >
              Cancelar
            </button>
            <button type="submit" disabled={busy}>
              {busy ? "Salvando…" : "Salvar lançamento"}
            </button>
          </footer>
        </form>
      </div>
    </AdminDialog>
  );
}
