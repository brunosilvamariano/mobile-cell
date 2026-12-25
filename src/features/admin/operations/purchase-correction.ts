import type { AdminProduct } from "../types";
import type { OperationTicketDetail } from "./types";
export type CorrectionRow = { item_id: string; from_product_id: string; product_id: string; quantity: number; invoice_line: number | null };

// Older invoice imports do not store a line on each ticket item. Pair equivalent
// rows deterministically using the same rounded unit amount as the import RPC.
export function purchaseCorrectionRows(detail: OperationTicketDetail): CorrectionRow[] {
  const unused = [...detail.items].sort((a,b) => a.id.localeCompare(b.id));
  const lines = new Map<string,number>();
  if (detail.invoice) {
    for (const mapping of [...detail.invoice.mappings].sort((a,b) => a.line-b.line)) {
      const source = detail.invoice.document.items.find(item => item.line === mapping.line);
      if (!source) throw new Error("Não foi possível conferir os itens do XML. Atualize o protocolo.");
      const amount = Number((BigInt(source.product_total)*2n+BigInt(mapping.stock_quantity))/(BigInt(mapping.stock_quantity)*2n));
      const index = unused.findIndex(item => item.product_id === mapping.product_id && item.quantity === mapping.stock_quantity && item.unit_amount === amount);
      if (index < 0) throw new Error("Os vínculos da compra não conferem com o XML. Atualize o protocolo antes de corrigir.");
      lines.set(unused[index].id,mapping.line); unused.splice(index,1);
    }
    if (unused.length) throw new Error("Há itens sem correspondência no XML. Confira o protocolo.");
  }
  return detail.items.map(item => {
    if (!item.product_id) throw new Error("Um produto de origem não está mais disponível para correção.");
    return { item_id:item.id,from_product_id:item.product_id,product_id:item.product_id,quantity:item.quantity,invoice_line:lines.get(item.id) ?? null };
  });
}
export function correctionStockPreview(rows: CorrectionRow[], products: AdminProduct[]) {
  const changes = new Map<string,number>();
  for (const row of rows) {
    if (row.product_id === row.from_product_id) continue;
    changes.set(row.from_product_id,(changes.get(row.from_product_id) ?? 0)-row.quantity);
    changes.set(row.product_id,(changes.get(row.product_id) ?? 0)+row.quantity);
  }
  return [...changes].filter(([,delta]) => delta !== 0).map(([id,delta]) => {
    const product = products.find(product => product.id === id);
    return { id,name:product?.name ?? id,delta,before:product?.stock ?? null,after:product ? product.stock+delta : null };
  });
}
