"use client";
import { useStore } from "@/components/store/StoreProvider";
import {useRef,useState,type MouseEvent} from "react";
import {money,normalize} from "@/lib/format";
import {formatMoneyInput,parseMoneyInputCents} from "@/lib/money-input";
import {calculateCatalogInstallment,formatCardFeeBps,type CatalogInstallment} from "./catalog-installment";
import {modelName,variantLabel,productColors,photosForColor,colorHex,colorDescription} from "@/lib/product-models";
import type {AdminProduct,Movement} from "./types";
import AdminSelect from "./AdminSelect";
import AdminIcon from "./AdminIcon";
import AdminDialog from "./AdminDialog";
import AdminMoneyInput from "./AdminMoneyInput";
import StockHistory from "./StockHistory";
import ListImporter from "./ListImporter";
import InvoiceImporter from "./invoices/InvoiceImporter";
import {mutate} from "./service";
type Props={products:AdminProduct[];movements:Movement[];search:string;onSearch:(value:string)=>void;connected:boolean;canManage:boolean;initialFocus?:string;onEdit:(product:AdminProduct)=>void;onMove:(product:AdminProduct|null)=>void;onHistory:(product:AdminProduct)=>void;onSaved:()=>Promise<void>;onOpenTicket?:(id:string)=>void};
function QuickEdit({product,onClose,onSaved,onFull}:{product:AdminProduct;onClose:()=>void;onSaved:()=>Promise<void>;onFull:()=>void}){
 const store=useStore();
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const [price,setPrice]=useState(()=>product.price==null?"":formatMoneyInput(String(product.price/100)));
 const submitting=useRef(false);
 const automatic=product.installment_mode==="automatic";
 let calculation:CatalogInstallment|null=null,calculationError="";
 if(automatic&&price.trim()){
  try{calculation=calculateCatalogInstallment(price,String(product.months),formatCardFeeBps(product.card_fee_bps??0),product.card_fee_payer??"store");}
  catch(error){calculationError=error instanceof Error?error.message:"Confira a condição parcelada.";}
 }
 return <AdminDialog onClose={()=>{if(!busy)onClose();}} labelledBy="quick-title"><div className="admin-modal-inner">
  <header><div><span className="premium-overline">EDIÇÃO RÁPIDA</span><h2 id="quick-title">{product.name}</h2></div><button type="button" className="admin-quiet" disabled={busy} onClick={onClose}>Fechar</button></header>
  <form onSubmit={async event=>{
   event.preventDefault();if(submitting.current)return;submitting.current=true;
   const data=new FormData(event.currentTarget);setBusy(true);setError("");
   try{
    const rawPrice=String(data.get("price")??"").trim();
    const amount=rawPrice?parseMoneyInputCents(rawPrice):null;
    if(amount!==null&&amount<1)throw new Error("Informe um preço maior que zero ou deixe em branco para sob consulta.");
    const installment=automatic?(amount===null?null:calculateCatalogInstallment(rawPrice,String(product.months),formatCardFeeBps(product.card_fee_bps??0),product.card_fee_payer??"store").amount):product.installment;
    await mutate(store.id,"save_product",{p_product:{...product,price:amount,installment,battery_health:product.category==="Seminovo"?(data.get("battery_health")===""?null:Number(data.get("battery_health"))):null,active:data.get("active")==="on"}});
    await onSaved();onClose();
   }catch(err){setError(err instanceof Error?err.message:"Não foi possível salvar.");}
   finally{submitting.current=false;setBusy(false);}
  }}>
   <label>Preço à vista (R$)<AdminMoneyInput name="price" value={price} onValueChange={value=>{setPrice(value);setError("");}} minCents={1} disabled={busy}/><small>Em branco: valor sob consulta.</small></label>
   {automatic&&<p className="admin-panel-copy" aria-live="polite">{calculation?<>Parcela automática: <strong>{calculation.count}× de {money(calculation.amount)}</strong>. Taxa salva: {formatCardFeeBps(calculation.feeBps)}% · {calculation.feePayer==="customer"?"repassada ao cliente":"absorvida pela loja"}. Líquido estimado: {money(calculation.net)}.</>:calculationError||"Informe o preço para recalcular as parcelas com a taxa salva. Para alterar essa condição, abra o cadastro completo."}</p>}
   {product.category==="Seminovo"&&<label>Saúde da bateria (%)<input name="battery_health" type="number" min="0" max="100" step="1" defaultValue={product.battery_health??""} disabled={busy}/><small>Preencha somente o percentual verificado no aparelho.</small></label>}
   <label className="admin-check"><input type="checkbox" name="active" defaultChecked={product.active} disabled={busy}/> Publicado no site</label>
   {error&&<p role="alert" className="admin-error">{error}</p>}
   <footer><button type="button" className="admin-quiet" disabled={busy} onClick={onFull}>Abrir cadastro completo</button><button disabled={busy}>{busy?"Salvando…":"Salvar alterações"}</button></footer>
  </form>
 </div></AdminDialog>;
}
export default function ProductsPanel({products,movements,search,onSearch,connected,canManage,initialFocus="all",onEdit,onMove,onHistory,onSaved,onOpenTicket}:Props){
 const [importing,setImporting]=useState(false),[importingInvoice,setImportingInvoice]=useState(false);
 const [view,setView]=useState("catalog"),[category,setCategory]=useState("all"),[attention,setAttention]=useState(initialFocus),[quick,setQuick]=useState<AdminProduct|null>(null);
 const filtered=products.filter(p=>normalize(p.name+" "+p.category).includes(normalize(search))&&(category==="all"||p.category===category)&&(attention==="all"||(attention==="empty"&&p.stock===0)||(attention==="low"&&p.stock<=2)||(attention==="battery"&&p.category==="Seminovo"&&p.battery_health==null)));
 const groups=Object.values(filtered.reduce<Record<string,{name:string;category:string;variants:AdminProduct[]}>>((all,p)=>{const key=modelName(p)+"::"+p.category;all[key]??={name:modelName(p),category:p.category,variants:[]};all[key].variants.push(p);return all;},{}));
 const [selected,setSelected]=useState("");
 const selectedGroup=groups.find(g=>g.name+"::"+g.category===selected)||groups[0];
 const [colorChoice,setColorChoice]=useState({group:"",color:""});
 const groupKey=selectedGroup?selectedGroup.name+"::"+selectedGroup.category:"";
 const base=selectedGroup?.variants[0];
 const colors=selectedGroup?[...new Set(selectedGroup.variants.flatMap(product=>productColors(product)))]:[];
 const color=colorChoice.group===groupKey&&colors.includes(colorChoice.color)?colorChoice.color:(colors[0]||"");
 const photoProduct=selectedGroup?.variants.find(product=>productColors(product).includes(color))||base;
 const photo=photoProduct?photosForColor(photoProduct,color)[0]:"";
 const prices=selectedGroup?.variants.map(product=>product.price).filter((price):price is number=>price!==null)||[];
 const startingPrice=prices.length?Math.min(...prices):null;
 const closeMenu=(event:MouseEvent<HTMLButtonElement>)=>event.currentTarget.closest("details")?.removeAttribute("open");
 return <div className="studio-products">
  <div className="studio-section-bar"><div className="studio-view-tabs" role="group" aria-label="Visualização de produtos"><button aria-pressed={view==="catalog"} onClick={()=>setView("catalog")}>Catálogo <span>{products.length}</span></button>{canManage&&<button aria-pressed={view==="history"} onClick={()=>setView("history")}>Movimentações</button>}</div><div>{canManage&&<button type="button" className="admin-quiet invoice-import-trigger" disabled={!connected} onClick={()=>setImportingInvoice(true)}>Importar XML de compra</button>}{canManage&&<button type="button" className="admin-quiet" disabled={!connected} onClick={()=>setImporting(true)}>Importar lista</button>}<span className="studio-caption">{connected?products.reduce((sum,product)=>sum+product.stock,0):"—"} unidades em estoque</span></div></div>
  {view==="history"?<StockHistory movements={movements} products={products}/>:<>
   <div className="studio-catalog-toolbar"><label className="studio-search-field"><AdminIcon name="search"/><input aria-label="Pesquisar produtos" value={search} placeholder="Buscar modelo…" onChange={event=>onSearch(event.target.value)}/></label><div className="reference-category-tabs" role="group" aria-label="Condição dos produtos">{[["all","Todos"],["Lacrado","Lacrados"],["Seminovo","Seminovos"],["Apple Watch","Apple Watch"]].map(([value,label])=><button key={value} aria-pressed={category===value} onClick={()=>setCategory(value)}>{label}</button>)}</div><AdminSelect aria-label="Pendências do catálogo" value={attention} onChange={event=>setAttention(event.target.value)}><option value="all">Disponibilidade</option><option value="empty">Sem estoque</option><option value="low">Estoque baixo</option><option value="battery">Bateria a informar</option></AdminSelect></div>
   {selectedGroup&&base?<div className="studio-catalog-split"><section className="studio-models" aria-label="Modelos"><header><span>MODELOS</span><small>{groups.length}</small></header><div>{groups.map(group=>{const prices=group.variants.map(product=>product.price).filter((price):price is number=>price!==null);return <button key={group.name+group.category} className="admin-quiet" aria-pressed={group===selectedGroup} onClick={()=>setSelected(group.name+"::"+group.category)}><img src={group.variants[0].photos[0]} alt="" width={76} height={82}/><span><strong>{group.name}</strong><small>{prices.length?"A partir de "+money(Math.min(...prices)):"Preço sob consulta"}</small><span className="reference-model-condition">{group.category}</span></span></button>;})}</div></section>
   <section className="studio-model-detail" aria-label={"Versões de "+selectedGroup.name}>
    <div className="reference-product-hero"><div className="reference-product-copy"><h2>{selectedGroup.name}</h2><div className="reference-product-tags"><span className="reference-condition">{selectedGroup.category}</span><span className={"admin-status "+(selectedGroup.variants.some(product=>product.active)?"is-paid":"")}>{selectedGroup.variants.some(product=>product.active)?"Publicado":"Oculto"}</span></div><div className="reference-start-price"><span>A partir de</span><strong>{startingPrice===null?"Sob consulta":money(startingPrice)}</strong></div>
    {colors.length>0&&<fieldset className="reference-colors"><legend>{base.category==="Apple Watch"?"Cores das pulseiras":"Cores disponíveis"}</legend><div>{colors.map(name=><button key={name} className="admin-quiet" aria-pressed={color===name} aria-label={"Visualizar cor "+name} title={colorDescription(photoProduct||base,name)||name} onClick={()=>setColorChoice({group:groupKey,color:name})}><i style={{backgroundColor:colorHex(name,base)}}/><span>{name}</span></button>)}</div></fieldset>}</div><div className="reference-product-photo"><img key={photo} src={photo||base.photos[0]} alt={selectedGroup.name+(color?" · "+color:"")} width={360} height={340}/>{colorDescription(photoProduct||base,color)&&<p>{colorDescription(photoProduct||base,color)}</p>}</div></div>
    <section className="reference-versions"><h3>Versões</h3><div className="admin-table-wrap"><table><thead><tr><th>{base.category==="Apple Watch"?"Tamanho / versão":"Armazenamento"}</th><th>Preço</th><th>Estoque</th><th>Bateria</th>{canManage&&<th><span className="admin-sr">Ações</span></th>}</tr></thead><tbody>{selectedGroup.variants.map(product=><tr key={product.id}><td><strong>{variantLabel(product)}</strong>{!product.active&&<small className="admin-code">Oculto</small>}</td><td>{product.price===null?"Sob consulta":money(product.price)}</td><td>{connected?product.stock+" un.":"—"}</td><td>{product.category==="Seminovo"?(product.battery_health==null?"Consultar":product.battery_health+"%"):"—"}</td>{canManage&&<td><div className="reference-variant-actions"><button className="admin-quiet" aria-label={"Edição rápida de "+product.name} onClick={()=>setQuick(product)}><AdminIcon name="edit"/></button><details className="studio-row-menu"><summary aria-label={"Ações de "+product.name}>•••</summary><div><button className="admin-quiet" onClick={event=>{closeMenu(event);onEdit(product);}}>Cadastro completo</button><button className="admin-quiet" onClick={event=>{closeMenu(event);onMove(product);}}>Movimentar estoque</button><button className="admin-quiet" onClick={event=>{closeMenu(event);onHistory(product);}}>Ver histórico</button></div></details></div></td>}</tr>)}</tbody></table></div></section>
    <div className="reference-product-footer">{canManage?<button className="admin-quiet" onClick={()=>onEdit(base)}>Gerenciar fotos e cores <AdminIcon name="external"/></button>:<span>Catálogo compartilhado com a equipe.</span>}<span>{base.warranty||"Garantia sob consulta"}</span></div>
   </section></div>:<div className="studio-empty"><h2>Nenhum produto encontrado</h2><p>Tente outro modelo ou ajuste os filtros.</p><button className="admin-quiet" onClick={()=>{onSearch("");setAttention("all");setCategory("all");}}>Limpar filtros</button></div>}
  </>}
  {importingInvoice&&canManage&&connected&&<InvoiceImporter products={products} onClose={()=>setImportingInvoice(false)} onCatalogSaved={onSaved} onCreated={async id=>{await onSaved();setImportingInvoice(false);onOpenTicket?.(id);}}/>}
  {quick&&<QuickEdit product={quick} onSaved={onSaved} onClose={()=>setQuick(null)} onFull={()=>{onEdit(quick);setQuick(null);}}/>}
  {importing&&canManage&&connected&&<ListImporter products={products} onClose={()=>setImporting(false)} onSaved={onSaved} onEdit={onEdit}/>}
 </div>;
}
