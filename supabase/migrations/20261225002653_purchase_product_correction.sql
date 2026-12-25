BEGIN;
ALTER TABLE public.tenant_operation_tickets ADD COLUMN products_revision integer NOT NULL DEFAULT 0 CHECK(products_revision>=0);
-- Private retry journal; readable history remains on the scoped ticket events.
CREATE TABLE store_payments_private.purchase_product_corrections(
 store_id uuid NOT NULL,ticket_id uuid NOT NULL,request_id uuid NOT NULL,
 expected_revision integer NOT NULL,result_revision integer NOT NULL,
 created_by uuid NOT NULL REFERENCES auth.users(id),created_at timestamptz NOT NULL DEFAULT now(),
 note text NOT NULL,requested_items jsonb NOT NULL,before_items jsonb NOT NULL,after_items jsonb NOT NULL,
 PRIMARY KEY(store_id,request_id),FOREIGN KEY(store_id,ticket_id) REFERENCES public.tenant_operation_tickets(store_id,id)
);
ALTER TABLE store_payments_private.purchase_product_corrections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON store_payments_private.purchase_product_corrections FROM PUBLIC,anon,authenticated;
CREATE POLICY purchase_corrections_no_direct_access ON store_payments_private.purchase_product_corrections TO authenticated USING(false) WITH CHECK(false);
CREATE INDEX purchase_correction_ticket_idx ON store_payments_private.purchase_product_corrections(store_id,ticket_id);

CREATE FUNCTION store_payments_private.correct_purchase_products(p_store_id uuid,p_id uuid,p_request_id uuid,p_expected_revision integer,p_items jsonb,p_note text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 v_ticket public.tenant_operation_tickets;v_previous store_payments_private.purchase_product_corrections;
 v_invoice public.tenant_purchase_invoices;v_item public.tenant_operation_ticket_items;v_product public.tenant_products;
 v_row jsonb;v_map jsonb;v_source jsonb;v_before jsonb;v_after jsonb;v_mappings jsonb:='[]';
 v_ids uuid[]:='{}';v_lines integer[]:='{}';v_line integer;v_name text;v_history text:='';
 v_delta record;v_count integer;v_changed integer:=0;v_result integer;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre com seu acesso individual.';END IF;
 PERFORM public.require_store_admin(p_store_id,true);
 IF p_request_id IS NULL OR p_expected_revision IS NULL OR p_expected_revision<0 OR jsonb_typeof(p_items) IS DISTINCT FROM 'array'
  OR octet_length(p_items::text)>100000 OR length(trim(coalesce(p_note,''))) NOT BETWEEN 5 AND 1000 THEN RAISE EXCEPTION 'Informe os produtos e um motivo de 5 a 1.000 caracteres.';END IF;
 IF jsonb_array_length(p_items) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Confira todos os itens desta compra.';END IF;
 -- Same lock as receipt/payment; corrections also work on completed purchases.
 SELECT * INTO v_ticket FROM public.tenant_operation_tickets WHERE store_id=p_store_id AND id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Compra não encontrada nesta loja.';END IF;
 PERFORM public.require_store_admin(p_store_id,true);
 SELECT * INTO v_previous FROM store_payments_private.purchase_product_corrections WHERE store_id=p_store_id AND request_id=p_request_id;
 IF FOUND THEN
  IF v_previous.ticket_id<>p_id OR v_previous.created_by<>auth.uid() OR v_previous.expected_revision<>p_expected_revision OR v_previous.requested_items IS DISTINCT FROM p_items OR v_previous.note<>trim(p_note) THEN RAISE EXCEPTION 'Esta confirmação já foi usada com outros dados. Atualize o protocolo.';END IF;
  RETURN v_previous.result_revision;
 END IF;
 IF v_ticket.kind<>'purchase' OR v_ticket.received_at IS NULL OR v_ticket.status NOT IN ('open','resolved') THEN RAISE EXCEPTION 'A correção está disponível somente para compras com entrada de estoque registrada.';END IF;
 IF v_ticket.products_revision<>p_expected_revision THEN RAISE EXCEPTION 'Os produtos desta compra já foram corrigidos. Atualize o protocolo antes de continuar.';END IF;
 SELECT count(*),jsonb_agg(to_jsonb(i) ORDER BY id) INTO v_count,v_before FROM public.tenant_operation_ticket_items i WHERE store_id=p_store_id AND ticket_id=p_id;
 IF v_count<>jsonb_array_length(p_items) THEN RAISE EXCEPTION 'Confira todos os itens da compra, sem omitir nem repetir produtos.';END IF;
 SELECT * INTO v_invoice FROM public.tenant_purchase_invoices WHERE store_id=p_store_id AND ticket_id=p_id FOR UPDATE;
 FOR v_row IN SELECT value FROM jsonb_array_elements(p_items) LOOP
  IF jsonb_typeof(v_row) IS DISTINCT FROM 'object' OR jsonb_typeof(v_row->'quantity') IS DISTINCT FROM 'number' OR coalesce(v_row->>'quantity','') !~ '^[0-9]{1,7}$'
   OR length(coalesce(v_row->>'product_id','')) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Vínculo de produto inválido.';END IF;
  SELECT * INTO v_item FROM public.tenant_operation_ticket_items WHERE store_id=p_store_id AND ticket_id=p_id AND id=(v_row->>'item_id')::uuid;
  IF NOT FOUND OR v_item.id=ANY(v_ids) OR v_item.product_id IS NULL OR v_item.product_id IS DISTINCT FROM v_row->>'from_product_id' OR v_item.quantity IS DISTINCT FROM (v_row->>'quantity')::integer THEN RAISE EXCEPTION 'Os itens mudaram ou foram repetidos. Atualize o protocolo.';END IF;
  v_ids:=array_append(v_ids,v_item.id);
  SELECT * INTO v_product FROM public.tenant_products WHERE store_id=p_store_id AND id=v_row->>'product_id';
  IF NOT FOUND THEN RAISE EXCEPTION 'Selecione somente produtos cadastrados nesta loja.';END IF;
  IF v_invoice.ticket_id IS NOT NULL THEN
   IF jsonb_typeof(v_row->'invoice_line') IS DISTINCT FROM 'number' OR coalesce(v_row->>'invoice_line','') !~ '^[0-9]{1,4}$' THEN RAISE EXCEPTION 'Confira a correspondência com os itens do XML.';END IF;
   v_line:=(v_row->>'invoice_line')::integer;
   IF v_line=ANY(v_lines) THEN RAISE EXCEPTION 'Um item do XML foi vinculado mais de uma vez.';END IF;
   v_lines:=array_append(v_lines,v_line);
   SELECT value INTO v_map FROM jsonb_array_elements(v_invoice.mappings) WHERE value->>'line'=v_line::text;
   SELECT value INTO v_source FROM jsonb_array_elements(v_invoice.document->'items') WHERE value->>'line'=v_line::text;
   IF v_map IS NULL OR v_source IS NULL OR v_map->>'product_id' IS DISTINCT FROM v_item.product_id OR (v_map->>'stock_quantity')::integer IS DISTINCT FROM v_item.quantity
    OR round((v_source->>'product_total')::numeric/v_item.quantity)::bigint IS DISTINCT FROM v_item.unit_amount THEN RAISE EXCEPTION 'O vínculo não corresponde ao item original da nota. Atualize o protocolo.';END IF;
   v_mappings:=v_mappings||jsonb_build_array(v_map||jsonb_build_object('product_id',v_product.id,'product_name',v_product.name));
  ELSIF v_row->>'invoice_line' IS NOT NULL THEN RAISE EXCEPTION 'Esta compra não possui item de XML.';
  END IF;
  IF v_item.product_id<>v_product.id THEN v_changed:=v_changed+1;END IF;
 END LOOP;
 IF v_changed=0 THEN RAISE EXCEPTION 'Escolha ao menos um produto diferente para corrigir.';END IF;
 IF v_invoice.ticket_id IS NOT NULL AND jsonb_array_length(v_mappings)<>jsonb_array_length(v_invoice.mappings) THEN RAISE EXCEPTION 'Confira todos os vínculos da nota.';END IF;
 -- Deterministic product locks prevent lost updates across sales/stock actions.
 PERFORM id FROM public.tenant_products WHERE store_id=p_store_id AND id IN (
  SELECT value->>'from_product_id' FROM jsonb_array_elements(p_items)
  UNION SELECT value->>'product_id' FROM jsonb_array_elements(p_items)
 ) ORDER BY id FOR UPDATE;
 PERFORM public.require_store_admin(p_store_id,true);
 FOR v_delta IN
  SELECT product_id,sum(delta)::bigint AS delta FROM (
   SELECT value->>'from_product_id' AS product_id,-(value->>'quantity')::bigint AS delta FROM jsonb_array_elements(p_items)
   UNION ALL SELECT value->>'product_id',(value->>'quantity')::bigint FROM jsonb_array_elements(p_items)
  ) d GROUP BY product_id HAVING sum(delta)<>0 ORDER BY product_id
 LOOP
  SELECT * INTO v_product FROM public.tenant_products WHERE store_id=p_store_id AND id=v_delta.product_id;
  IF v_product.id IS NULL OR v_product.stock::bigint+v_delta.delta<0 THEN RAISE EXCEPTION 'Estoque insuficiente em %. A correção não foi aplicada. Confira vendas ou ajustes feitos após a entrada.',coalesce(v_product.name,v_delta.product_id);END IF;
  IF v_product.stock::bigint+v_delta.delta>2147483647 THEN RAISE EXCEPTION 'A transferência ultrapassa o limite de estoque.';END IF;
  UPDATE public.tenant_products SET stock=(stock::bigint+v_delta.delta)::integer WHERE store_id=p_store_id AND id=v_delta.product_id;
  INSERT INTO public.tenant_stock_movements(store_id,product_id,quantity,reason,created_by)
  VALUES(p_store_id,v_delta.product_id,v_delta.delta::integer,'Correção dos produtos da compra '||v_ticket.number||' · Revisão '||(p_expected_revision+1),auth.uid());
 END LOOP;
 FOR v_row IN SELECT value FROM jsonb_array_elements(p_items) LOOP
  SELECT * INTO v_item FROM public.tenant_operation_ticket_items WHERE store_id=p_store_id AND ticket_id=p_id AND id=(v_row->>'item_id')::uuid;
  IF v_item.product_id=v_row->>'product_id' THEN CONTINUE;END IF;
  SELECT * INTO v_product FROM public.tenant_products WHERE store_id=p_store_id AND id=v_row->>'product_id';
  v_history:=v_history||CASE WHEN v_history='' THEN '' ELSE E'\n' END||v_item.quantity||' un.: '||v_item.name||' -> '||v_product.name;
  UPDATE public.tenant_operation_ticket_items SET product_id=v_product.id,name=v_product.name WHERE store_id=p_store_id AND ticket_id=p_id AND id=v_item.id;
 END LOOP;
 IF v_invoice.ticket_id IS NOT NULL THEN
  SELECT jsonb_agg(value ORDER BY (value->>'line')::integer) INTO v_mappings FROM jsonb_array_elements(v_mappings);
  UPDATE public.tenant_purchase_invoices SET mappings=v_mappings WHERE store_id=p_store_id AND ticket_id=p_id;
 END IF;
 v_result:=p_expected_revision+1;
 UPDATE public.tenant_operation_tickets SET products_revision=v_result WHERE store_id=p_store_id AND id=p_id;
 SELECT jsonb_agg(to_jsonb(i) ORDER BY id) INTO v_after FROM public.tenant_operation_ticket_items i WHERE store_id=p_store_id AND ticket_id=p_id;
 SELECT coalesce(display_name,split_part(email,'@',1)) INTO v_name FROM public.store_memberships WHERE store_id=p_store_id AND user_id=auth.uid() AND active;
 INSERT INTO store_payments_private.purchase_product_corrections(store_id,ticket_id,request_id,expected_revision,result_revision,created_by,note,requested_items,before_items,after_items)
 VALUES(p_store_id,p_id,p_request_id,p_expected_revision,v_result,auth.uid(),trim(p_note),p_items,v_before,v_after);
 INSERT INTO public.tenant_operation_ticket_events(store_id,ticket_id,actor_id,actor_name,action,note)
 VALUES(p_store_id,p_id,auth.uid(),v_name,'correct_products',trim(p_note)||E'\n'||v_history||E'\nEstoque transferido; quantidades, valores e pagamento da compra preservados.');
 RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION store_payments_private.correct_purchase_products(uuid,uuid,uuid,integer,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION store_payments_private.correct_purchase_products(uuid,uuid,uuid,integer,jsonb,text) TO authenticated;
CREATE FUNCTION public.tenant_correct_purchase_products(p_store_id uuid,p_id uuid,p_request_id uuid,p_expected_revision integer,p_items jsonb,p_note text)
RETURNS integer LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$SELECT store_payments_private.correct_purchase_products(p_store_id,p_id,p_request_id,p_expected_revision,p_items,p_note)$$;
REVOKE ALL ON FUNCTION public.tenant_correct_purchase_products(uuid,uuid,uuid,integer,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tenant_correct_purchase_products(uuid,uuid,uuid,integer,jsonb,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
