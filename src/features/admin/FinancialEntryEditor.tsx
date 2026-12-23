"use client";
import { useStore } from "@/components/store/StoreProvider";
import AdminSelect from "./AdminSelect";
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
          title="Lançamento financeiro"
          eyebrow="FINANCEIRO"
          description="Registre uma entrada ou saída da loja."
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
              await mutate(store.id, "add_financial_entry", {
                p_kind: String(data.get("kind")),
                p_amount: Math.round(Number(data.get("amount")) * 100),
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
              <option value="expense">Saída / despesa</option>
              <option value="income">Entrada</option>
            </AdminSelect>
          </label>
          <div className="admin-form-grid">
            <label>
              Valor (R$)
              <input
                name="amount"
                type="number"
                inputMode="decimal"
                min=".01"
                step=".01"
                placeholder="0,00"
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
              placeholder="Ex.: pagamento de fornecedor"
              disabled={busy}
            />
          </label>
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
