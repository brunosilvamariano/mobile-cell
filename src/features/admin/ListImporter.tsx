"use client";
import { useEffect, useRef, useState } from "react";
import { useStore } from "@/components/store/StoreProvider";
import { groupProducts } from "@/lib/product-models";
import AdminDialog from "./AdminDialog";
import AdminDrawerHeader from "./AdminDrawerHeader";
import AdminSelect from "./AdminSelect";
import AdminMoneyInput from "./AdminMoneyInput";
import ProductCardPreview from "./ProductCardPreview";
import { importDuplicate, importModelColors, importModels, importProduct, parseWhatsAppList, type ImportLine } from "./import-list";
import { mutate } from "./service";
import type { AdminProduct } from "./types";
import "./list-importer.css";

type Row = ImportLine & { id: string; selected: boolean; checked: boolean; saved: boolean; error: string };
type Props = { products: AdminProduct[]; onClose: () => void; onSaved: () => Promise<void>; onEdit: (product: AdminProduct) => void };
export default function ListImporter({ products, onClose, onSaved, onEdit }: Props) {
  const store = useStore();
  const [text, setText] = useState(""), [rows, setRows] = useState<Row[]>([]), [unmatched, setUnmatched] = useState<string[]>([]);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [focused, setFocused] = useState("");
  const alive = useRef(true), submitting = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const selected = rows.filter(row => row.selected && !row.saved);
  function draft(row: Row) { return importProduct(row, store.id, row.id); }
  function issue(row: Row) {
    try {
      const product = draft(row);
      if (importDuplicate(product, products.filter(p => p.id !== row.id)) || rows.some(other => other.id !== row.id && other.selected && !other.saved && (() => { try { return importDuplicate(product, [draft(other)]); } catch { return false; } })())) return "Esta versão já existe ou está repetida na lista. Edite o cadastro existente; a importação cria apenas novos produtos.";
      return "";
    } catch (failure) { return failure instanceof Error ? failure.message : "Confira este item."; }
  }
  function update(id: string, patch: Partial<Row>) { setRows(previous => previous.map(row => row.id === id ? { ...row, ...patch, checked: false, error: "" } : row)); setError(""); }
  const current = rows.find(row => row.id === focused) ?? rows[0];
  let preview: AdminProduct | null = null;
  try { if (current) preview = draft(current); } catch { /* Invalid rows have no invented preview. */ }
  async function save() {
    if (submitting.current || !selected.length || selected.some(row => !row.checked || issue(row))) return;
    submitting.current = true; setBusy(true); setError("");
    const completed: string[] = [];
    try {
      for (const row of selected) {
        if (!alive.current) break;
        try {
          await mutate(store.id, "save_product", { p_product: draft(row) });
          completed.push(row.id);
          if (alive.current) setRows(previous => previous.map(item => item.id === row.id ? { ...item, saved: true } : item));
        } catch (failure) {
          if (alive.current) { setRows(previous => previous.map(item => item.id === row.id ? { ...item, error: failure instanceof Error ? failure.message : "Não foi possível confirmar o cadastro." } : item)); setError("Importação interrompida neste item. Os anteriores confirmados foram mantidos. Se a conexão caiu, atualize o catálogo antes de tentar novamente."); }
          break;
        }
      }
      if (completed.length) await onSaved();
    } catch { if (alive.current) setError("Os cadastros confirmados foram salvos, mas não foi possível atualizar o catálogo. Recarregue o painel."); }
    finally { submitting.current = false; if (alive.current) setBusy(false); }
  }
  return <AdminDialog labelledBy="list-import-title" onClose={() => { if (!busy) onClose(); }}><div className="admin-modal-inner list-importer">
    <AdminDrawerHeader titleId="list-import-title" title="Importar lista" eyebrow="CATÁLOGO" description="Cole a lista do WhatsApp. Confira os itens e as fotos antes de cadastrar." busy={busy} onClose={onClose}/>
    <div className="list-import-content">
      {!rows.length ? <><p className="list-import-note">Reconhecimento interno, sem API de IA e sem cobrança por uso. O texto é interpretado neste navegador. Cole apenas informações dos produtos.</p><label>Lista de aparelhos<textarea value={text} maxLength={12000} rows={12} onChange={event => setText(event.target.value)} placeholder={"LACRADOS\niPhone 16 128 GB Rosa — R$ 4.499,00\nSEMINOVOS\niPhone 13 256 GB Meia-noite — R$ 2.699,00"}/></label><small>{text.length.toLocaleString("pt-BR")} / 12.000 caracteres · até 25 versões por análise</small><p className="list-import-note">Use uma linha por versão, com modelo, capacidade e preço à vista. Cabeçalhos como Lacrados e Seminovos são reconhecidos. Bateria, garantia, custos e estoque serão preenchidos depois, com informações conferidas.</p><button type="button" disabled={!text.trim()} onClick={() => { try { const result = parseWhatsAppList(text); setRows(result.items.map(item => ({ ...item, id: crypto.randomUUID(), selected: true, checked: false, saved: false, error: "" }))); setUnmatched(result.unmatched); setError(""); } catch (failure) { setError(failure instanceof Error ? failure.message : "Confira a lista."); } }}>Analisar lista</button></> : <>
        <div className="list-import-summary"><div><strong>{rows.length} {rows.length === 1 ? "versão identificada" : "versões identificadas"}</strong><p>{rows.filter(row => row.saved).length} cadastradas · {selected.length} para cadastrar</p></div><span>Revisão obrigatória</span></div>
        {!!unmatched.length && <details className="list-import-unmatched"><summary>{unmatched.length} {unmatched.length === 1 ? "linha não interpretada" : "linhas não interpretadas"} — conferir</summary>{unmatched.map((line, index) => <p key={index}>{line}</p>)}</details>}
        <div className="list-import-layout"><div className="list-import-rows">{rows.map((row, index) => { const problem = issue(row); return <section key={row.id} className={"list-import-row" + (focused === row.id ? " is-focused" : "")} aria-label={"Item " + (index + 1)}>
          <div className="list-import-row-heading"><label className="admin-check"><input type="checkbox" disabled={busy || row.saved} checked={row.selected} onChange={event => update(row.id, { selected: event.target.checked })}/><strong>Item {index + 1}</strong></label><button type="button" className="admin-quiet" disabled={busy} onClick={() => setFocused(row.id)}>Ver prévia</button>{row.saved && <span>Cadastrado · oculto</span>}</div>
          <blockquote>{row.source}</blockquote>
          <fieldset disabled={busy || row.saved || !row.selected}><div className="list-import-fields"><label>Modelo<AdminSelect value={row.model} onChange={event => update(row.id, { model: event.target.value, colors: [] })}>{!importModels.includes(row.model) && <option value={row.model}>{row.model} — conferir modelo</option>}{importModels.map(model => <option key={model}>{model}</option>)}</AdminSelect></label><label>Capacidade / tamanho<input value={row.capacity} maxLength={24} placeholder="128 GB ou 42 mm GPS" onChange={event => update(row.id, { capacity: event.target.value })}/></label><label>Condição<AdminSelect value={row.condition} onChange={event => update(row.id, { condition: event.target.value })}><option value="">Escolher</option><option>Lacrado</option><option>Seminovo</option><option>Apple Watch</option></AdminSelect></label><label>Preço à vista<AdminMoneyInput value={row.price} onValueChange={price => update(row.id, { price })} minCents={1}/></label></div>
          <label>Cores da lista<input value={row.colors.join(", ")} placeholder="Sem cor informada" onChange={event => update(row.id, { colors: event.target.value.split(",").map(color => color.trim()).filter(Boolean) })}/><small>Cores com foto conferida: {importModelColors(row.model).join(", ") || "nenhuma neste modelo"}. Deixe vazio se a lista não informar.</small></label>
          {row.warning && <p className="list-import-note">Na análise: {row.warning}</p>}{problem && <p className="admin-error">{problem}</p>}{row.error && <p className="admin-error" role="alert">{row.error}</p>}
          <label className="admin-check"><input type="checkbox" checked={row.checked} disabled={!!problem} onChange={event => setRows(previous => previous.map(item => item.id === row.id ? { ...item, checked: event.target.checked } : item))}/>Conferi modelo, capacidade, preço e cores deste item.</label></fieldset>
          {row.saved && <button type="button" className="admin-quiet" disabled={busy} onClick={() => { onClose(); onEdit(draft(row)); }}>Completar cadastro →</button>}
        </section>; })}</div><aside className="list-import-preview"><h3>Como aparece no catálogo</h3>{preview ? <ProductCardPreview group={groupProducts([preview])[0]} productId={preview.id}/> : <p>Corrija os campos deste item para visualizar a foto e o card.</p>}<p className="list-import-note">Fotos de referência da biblioteca por modelo e cor. Não são fotos do estado real de um seminovo. Sem foto conferida, o item precisa de cadastro manual.</p></aside></div>
        <p className="list-import-note">Os novos produtos serão cadastrados <strong>ocultos e com estoque zero</strong>. Complete garantia, bateria, custos e condições de parcelamento no cadastro antes de publicar. Produtos existentes não são substituídos.</p>
      </>}
      {error && <p role="alert" className="admin-error">{error}</p>}
    </div><footer className="list-import-footer"><button type="button" className="admin-quiet" disabled={busy} onClick={onClose}>{rows.some(row => row.saved) ? "Concluir" : "Cancelar"}</button>{!!rows.length && <button type="button" disabled={busy || !selected.length || selected.some(row => !row.checked || issue(row))} onClick={() => void save()}>{busy ? "Cadastrando…" : "Cadastrar " + selected.length + (selected.length === 1 ? " item conferido" : " itens conferidos")}</button>}</footer>
  </div></AdminDialog>;
}
