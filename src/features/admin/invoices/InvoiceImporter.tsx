"use client";
import { useEffect, useRef, useState } from "react";
import { useStore } from "@/components/store/StoreProvider";
import AdminDialog from "../AdminDialog";
import AdminDrawerHeader from "../AdminDrawerHeader";
import AdminSelect from "../AdminSelect";
import ProductEditor from "../ProductEditor";
import type { AdminProduct } from "../types";
import { mutate } from "../service";
import { MAX_INVOICE_BYTES, parseInvoiceXml, suggestedStockQuantity, type InvoiceDocument } from "./invoice-xml";
import InvoiceSummary from "./InvoiceSummary";
import { checkInvoiceModel, invoiceBindingAllowed, invoiceReviewKey } from "./invoice-model-match";
import "./invoices.css";
type Binding = { line: number; product_id: string; quantity: string; reviewed?: string };
type Props = { products: AdminProduct[]; onClose: () => void; onCatalogSaved: () => Promise<void>; onCreated: (id: string) => Promise<void> };
export default function InvoiceImporter({ products, onClose, onCatalogSaved, onCreated }: Props) {
  const store = useStore(), alive = useRef(true), readRevision = useRef(0), saving = useRef(false);
  const [invoice,setInvoice] = useState<InvoiceDocument|null>(null), [xml,setXml] = useState(""), [filename,setFilename] = useState("");
  const [bindings,setBindings] = useState<Binding[]>([]), [note,setNote] = useState("Compra conferida a partir do XML do fornecedor."), [checked,setChecked] = useState(false);
  const [busy,setBusy] = useState(false), [reading,setReading] = useState(false), [error,setError] = useState(""), [newProduct,setNewProduct] = useState(false);
  const scope = useRef(store.id); scope.current = store.id;
  const ownProducts = products.filter(product => product.store_id === store.id);
  useEffect(() => { alive.current = true; return () => { alive.current = false; readRevision.current++; }; }, []);
  async function read(file?: File) {
    if (!file || saving.current) return;
    const revision = ++readRevision.current, storeId = store.id;
    setReading(true); setInvoice(null); setXml(""); setChecked(false); setBindings([]); setError(""); setFilename("");
    try {
      if (!/\.xml$/i.test(file.name) || file.size > MAX_INVOICE_BYTES) throw new Error("Selecione o XML original da NF-e, de até 1 MB. PDF, imagem e ZIP não são aceitos nesta opção.");
      const content = new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
      const document = parseInvoiceXml(content);
      if (!alive.current || scope.current !== storeId || revision !== readRevision.current) return;
      setInvoice(document); setXml(content); setFilename(file.name); setBindings(document.items.map(item => ({ line:item.line,product_id:"",quantity:suggestedStockQuantity(item) })));
    } catch(failure) { if(alive.current && revision === readRevision.current) setError(failure instanceof Error ? failure.message : "Não foi possível ler este XML."); }
    finally { if(alive.current && revision === readRevision.current) setReading(false); }
  }
  const modelChecks = bindings.map(binding => { const item = invoice?.items.find(item => item.line === binding.line), product = ownProducts.find(product => product.id === binding.product_id); return { binding,item,product,check:checkInvoiceModel(item?.name ?? "",product?.name) }; });
  const modelMismatch = modelChecks.some(row => row.check.status === "mismatch");
  const modelReviewPending = modelChecks.some(row => row.item && row.product && !invoiceBindingAllowed(row.item.name,row.product,row.binding.reviewed));
  const ready = invoice && checked && bindings.length === invoice.items.length && bindings.every(binding => /^\d+$/.test(binding.quantity) && Number(binding.quantity) >= 1 && Number(binding.quantity) <= 1000000 && ownProducts.some(product => product.id === binding.product_id)) && !modelReviewPending && note.trim().length >= 5;
  async function save() {
    if (!ready || !invoice || saving.current) return;
    saving.current = true; setBusy(true); setError(""); const storeId = store.id;
    try {
      const id = await mutate(storeId,"import_purchase_invoice", { p_document: invoice as unknown as Record<string,unknown>,p_xml:xml,p_mappings:bindings.map(binding => ({ line:binding.line,product_id:binding.product_id,stock_quantity:Number(binding.quantity) })),p_note:note.trim() });
      if (typeof id !== "string") throw new Error("Não foi possível confirmar a importação. Consulte os protocolos antes de tentar novamente.");
      if(alive.current && scope.current === storeId) await onCreated(id);
    } catch(failure) { if(alive.current && scope.current === storeId) setError(failure instanceof Error ? failure.message : "Não foi possível confirmar a compra. Consulte os protocolos antes de repetir."); }
    finally { saving.current = false; if(alive.current && scope.current === storeId) setBusy(false); }
  }
  return <AdminDialog labelledBy="invoice-import-title" onClose={() => { if(!busy && !reading) onClose(); }}><div className="admin-modal-inner invoice-importer">
    <AdminDrawerHeader titleId="invoice-import-title" title="Importar XML de compra" eyebrow="COMPRAS E ESTOQUE" description="Registre a compra a partir da nota do fornecedor. Confira os dados antes de confirmar." busy={busy || reading} onClose={onClose}/>
    <div className="invoice-import-body"><div className="invoice-upload"><label>Arquivo XML da NF-e<input type="file" accept=".xml,application/xml,text/xml" disabled={busy || reading} onChange={event => void read(event.target.files?.[0])}/></label><p>NF-e modelo 55, versão 4.00 · até 1 MB. Controle interno, sem consulta à SEFAZ. O XML original fica guardado com a compra.</p>{reading && <p role="status">Lendo o documento…</p>}</div>
      {invoice && <><p className="invoice-note">Arquivo: {filename}</p><InvoiceSummary invoice={invoice}/><section className="invoice-bindings"><header><div><h3>Vincular itens ao estoque</h3><p>Selecione o produto da loja e confira quantas unidades serão recebidas. Caixas, lotes e quantidades fracionadas exigem conversão manual.</p></div><button type="button" className="admin-quiet" disabled={busy} onClick={() => setNewProduct(true)}>+ Cadastrar produto</button></header>
        {invoice.items.map(item => {
          const binding = bindings.find(row => row.line === item.line)!, product = ownProducts.find(product => product.id === binding.product_id), check = checkInvoiceModel(item.name,product?.name), reviewKey = invoiceReviewKey(item.name,product);
          return <div key={item.line} className={"invoice-binding" + (check.status === "mismatch" ? " has-model-mismatch" : "")}><strong>{item.line}. {item.name}</strong><small>Na nota: {item.quantity.replace(".",",")} {item.unit} · código {item.code}</small><div className="admin-form-grid"><label>Produto da loja — item {item.line}<AdminSelect value={binding.product_id} disabled={busy} onChange={event => {setChecked(false);setBindings(previous => previous.map(row => row.line === item.line ? {...row,product_id:event.target.value,reviewed:""} : row));}}><option value="">Selecionar produto</option>{ownProducts.map(product => <option value={product.id} key={product.id}>{product.name} · {product.category}</option>)}</AdminSelect></label><label>Unidades para o estoque — item {item.line}<input type="number" min={1} max={1000000} step={1} disabled={busy} value={binding.quantity} placeholder="Conferir conversão" onChange={event => {setChecked(false);setBindings(previous => previous.map(row => row.line === item.line ? {...row,quantity:event.target.value,reviewed:""} : row));}}/></label></div>
            {product && <div className={"invoice-model-check is-" + check.status} role={check.status === "mismatch" ? "alert" : undefined}><strong>{check.status === "mismatch" ? "Produto diferente da nota" : check.status === "unknown" ? "Conferência manual necessária" : "Descrição correspondente"}</strong><p>{check.message}</p>{check.status !== "match" && <dl><div><dt>Na nota</dt><dd>{item.name}</dd></div><div><dt>Produto escolhido</dt><dd>{product.name} · {product.category}</dd></div></dl>}{check.status === "unknown" && <label className="admin-check"><input type="checkbox" disabled={busy} checked={!!reviewKey && binding.reviewed === reviewKey} onChange={event => {setChecked(false);setBindings(previous => previous.map(row => row.line === item.line ? {...row,reviewed:event.target.checked ? reviewKey : ""} : row));}}/>Conferi manualmente o modelo e a versão do item {item.line}.</label>}</div>}
          </div>;
        })}
      </section><label>Observações da compra<textarea rows={3} value={note} minLength={5} maxLength={1000} disabled={busy} onChange={event => {setNote(event.target.value);setChecked(false);}}/></label><label className="admin-check invoice-confirm"><input type="checkbox" checked={checked} disabled={busy} onChange={event => setChecked(event.target.checked)}/>Conferi que o destinatário corresponde à minha loja, os valores e os produtos vinculados estão corretos.</label><p className="invoice-note">A importação cria um protocolo de compra. A entrada no estoque e o pagamento ao fornecedor serão confirmados separadamente. O preço de venda e o custo do catálogo não são alterados. Reimportar a mesma nota abre o registro existente.</p></>}
      {invoice && <p className={"invoice-binding-status" + (modelMismatch ? " is-blocked" : "")} role={modelMismatch ? "alert" : "status"}>{modelMismatch ? "Há um produto diferente da nota. Corrija a seleção para liberar o registro da compra." : modelReviewPending ? "Conclua a conferência manual dos itens indicados antes de registrar." : bindings.some(row => !row.product_id) ? "Vincule todos os itens aos produtos da loja." : !checked ? "Marque a confirmação dos dados da compra para liberar o registro." : "Confira as quantidades e as observações antes de registrar."}</p>}
      {error && <p className="admin-error" role="alert">{error}</p>}
    </div><footer className="invoice-import-footer"><button type="button" className="admin-quiet" disabled={busy || reading} onClick={onClose}>Cancelar</button><button type="button" disabled={!ready || busy || reading} onClick={() => void save()}>{busy ? "Registrando…" : "Registrar compra do XML"}</button></footer>
    {newProduct && <ProductEditor product={null} catalog={ownProducts} onClose={() => setNewProduct(false)} onSaved={async() => {await onCatalogSaved();if(alive.current) setNewProduct(false);}}/>}
  </div></AdminDialog>;
}
