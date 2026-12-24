BEGIN;
CREATE TABLE public.tenant_purchase_invoices(
 store_id uuid NOT NULL REFERENCES public.stores(id),ticket_id uuid NOT NULL,
 access_key text NOT NULL CHECK(access_key ~ '^[0-9]{44}$'),
 document jsonb NOT NULL CHECK(jsonb_typeof(document)='object'),mappings jsonb NOT NULL CHECK(jsonb_typeof(mappings)='array'),
 xml_original text NOT NULL CHECK(octet_length(xml_original) BETWEEN 1 AND 1000000),
 created_at timestamptz NOT NULL DEFAULT now(),created_by uuid NOT NULL REFERENCES auth.users(id),
 PRIMARY KEY(store_id,ticket_id),UNIQUE(store_id,access_key),
 FOREIGN KEY(store_id,ticket_id) REFERENCES public.tenant_operation_tickets(store_id,id)
);
ALTER TABLE public.tenant_purchase_invoices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tenant_purchase_invoices FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.tenant_purchase_invoices TO authenticated;
CREATE POLICY purchase_invoices_managers ON public.tenant_purchase_invoices FOR SELECT TO authenticated USING(public.store_role(store_id) IN ('owner','superadmin'));

CREATE FUNCTION store_payments_private.import_purchase_invoice(p_store_id uuid,p_document jsonb,p_xml text,p_mappings jsonb,p_note text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid;v_existing public.tenant_purchase_invoices;v_key text;v_name text;v_total bigint;v_sum bigint:=0;v_item jsonb;v_map jsonb;v_product public.tenant_products;v_qty integer;v_line integer;v_amount bigint;v_field text;v_value jsonb;v_maps jsonb:='[]';v_seen integer[]:='{}';v_date date;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre com seu acesso individual.';END IF;
 PERFORM public.require_store_admin(p_store_id,true);
 IF jsonb_typeof(p_document) IS DISTINCT FROM 'object' OR octet_length(p_document::text)>200000 OR p_xml IS NULL OR octet_length(p_xml) NOT BETWEEN 1 AND 1000000 OR p_xml ~* '<!(DOCTYPE|ENTITY)' THEN RAISE EXCEPTION 'Documento XML inválido ou acima de 1 MB.';END IF;
 v_key:=p_document->>'key';
 IF v_key IS NULL OR v_key !~ '^[0-9]{44}$' OR position(v_key IN p_xml)=0 OR jsonb_typeof(p_document->'items') IS DISTINCT FROM 'array' OR jsonb_typeof(p_document->'totals') IS DISTINCT FROM 'object' OR jsonb_typeof(p_mappings) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Confira a chave, os itens e os totais da nota.';END IF;
 IF jsonb_array_length(p_document->'items') NOT BETWEEN 1 AND 100 OR jsonb_array_length(p_mappings)<>jsonb_array_length(p_document->'items') THEN RAISE EXCEPTION 'Vincule todos os itens da nota aos produtos da loja.';END IF;
 IF jsonb_typeof(p_document->'total') IS DISTINCT FROM 'number' OR coalesce(p_document->>'total','') !~ '^[0-9]{1,13}$' OR (p_document->>'total')::numeric NOT BETWEEN 1 AND 9000000000000 THEN RAISE EXCEPTION 'Total da nota inválido.';END IF;
 v_total:=(p_document->>'total')::bigint;
 FOR v_field,v_value IN SELECT key,value FROM jsonb_each(p_document->'totals') LOOP
  IF v_field !~ '^v[A-Za-z0-9]{1,30}$' OR jsonb_typeof(v_value) IS DISTINCT FROM 'number' OR v_value::text !~ '^[0-9]{1,13}$' OR v_value::text::numeric>9000000000000 THEN RAISE EXCEPTION 'Valor inválido no resumo da nota.';END IF;
 END LOOP;
 IF NOT(p_document->'totals' ? 'vNF') OR NOT(p_document->'totals' ? 'vProd') OR v_total IS DISTINCT FROM coalesce((p_document->'totals'->>'vNFTot')::bigint,(p_document->'totals'->>'vNF')::bigint) THEN RAISE EXCEPTION 'O valor da compra deve ser o total informado no XML.';END IF;
 IF jsonb_typeof(p_document->'supplier') IS DISTINCT FROM 'object' OR jsonb_typeof(p_document->'recipient') IS DISTINCT FROM 'object'
  OR length(trim(coalesce(p_document->'supplier'->>'name',''))) NOT BETWEEN 2 AND 160 OR coalesce(p_document->'supplier'->>'document','') !~ '^([0-9]{11}|[0-9]{14})$'
  OR length(trim(coalesce(p_document->'recipient'->>'name',''))) NOT BETWEEN 1 AND 160 OR coalesce(p_document->'recipient'->>'document','') !~ '^([0-9]{11}|[0-9]{14})$'
  OR length(coalesce(p_document->'supplier'->>'phone',''))>30
  OR coalesce(p_document->>'number','') !~ '^[0-9]{1,9}$' OR coalesce(p_document->>'series','') !~ '^[0-9]{1,3}$'
  OR substring(v_key,7,14)<>lpad(p_document->'supplier'->>'document',14,'0') OR substring(v_key,21,2)<>'55'
  OR substring(v_key,23,3)::integer<>(p_document->>'series')::integer OR substring(v_key,26,9)::bigint<>(p_document->>'number')::bigint THEN RAISE EXCEPTION 'Confira a identificação da nota, do fornecedor e do destinatário.';END IF;
 IF coalesce(p_document->>'issued_on','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR left(coalesce(p_document->>'issued_at',''),10)<>p_document->>'issued_on' THEN RAISE EXCEPTION 'Confira a data de emissão.';END IF;
 v_date:=(p_document->>'issued_on')::date;
 IF v_date>(now() AT TIME ZONE 'America/Sao_Paulo')::date OR length(trim(coalesce(p_note,''))) NOT BETWEEN 5 AND 1000 THEN RAISE EXCEPTION 'Confira a data e informe uma observação de 5 a 1.000 caracteres.';END IF;
 -- Serialize retries of this document inside this store. Never reopen or rewrite it.
 PERFORM pg_advisory_xact_lock(hashtextextended(p_store_id::text||':'||v_key,0));
 PERFORM public.require_store_admin(p_store_id,true);
 SELECT * INTO v_existing FROM public.tenant_purchase_invoices WHERE store_id=p_store_id AND access_key=v_key;
 IF FOUND THEN
  IF v_existing.document IS DISTINCT FROM p_document OR v_existing.xml_original IS DISTINCT FROM p_xml THEN RAISE EXCEPTION 'Esta chave já foi importada com outros dados. Consulte o protocolo existente.';END IF;
  RETURN v_existing.ticket_id;
 END IF;
 SELECT coalesce(display_name,split_part(email,'@',1)) INTO v_name FROM public.store_memberships WHERE store_id=p_store_id AND user_id=auth.uid() AND active;
 v_id:=gen_random_uuid();
 INSERT INTO public.tenant_operation_tickets(id,store_id,number,kind,status,party_name,contact,title,reason,amount,occurred_on,created_by,actor_name)
 VALUES(v_id,p_store_id,store_payments_private.operation_number(p_store_id,'purchase',v_date),'purchase','open',trim(p_document->'supplier'->>'name'),coalesce(p_document->'supplier'->>'phone',''),'NF-e '||(p_document->>'number')||' · Série '||(p_document->>'series'),trim(p_note),v_total,v_date,auth.uid(),v_name);
 FOR v_item IN SELECT value FROM jsonb_array_elements(p_document->'items') LOOP
  IF jsonb_typeof(v_item) IS DISTINCT FROM 'object' OR coalesce(v_item->>'line','') !~ '^[0-9]{1,4}$' THEN RAISE EXCEPTION 'Numeração de item inválida.';END IF;
  v_line:=(v_item->>'line')::integer;
  IF v_line<1 OR v_line=ANY(v_seen) THEN RAISE EXCEPTION 'A nota repete a numeração de um item.';END IF;
  v_seen:=array_append(v_seen,v_line);
  IF length(coalesce(v_item->>'name','')) NOT BETWEEN 1 AND 500 OR length(coalesce(v_item->>'code','')) NOT BETWEEN 1 AND 60 OR length(coalesce(v_item->>'unit','')) NOT BETWEEN 1 AND 10
   OR coalesce(v_item->>'quantity','') !~ '^[0-9]{1,11}(\.[0-9]{1,10})?$' OR (v_item->>'quantity')::numeric<=0 OR coalesce(v_item->>'unit_price','') !~ '^[0-9]{1,11}(\.[0-9]{1,10})?$'
   OR jsonb_typeof(v_item->'include_total') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Confira a descrição, unidade e quantidade do item.';END IF;
  FOREACH v_field IN ARRAY ARRAY['product_total','discount','freight','insurance','other'] LOOP
   IF jsonb_typeof(v_item->v_field) IS DISTINCT FROM 'number' OR coalesce(v_item->>v_field,'') !~ '^[0-9]{1,13}$' OR (v_item->>v_field)::numeric>9000000000000 THEN RAISE EXCEPTION 'Valor de item inválido.';END IF;
  END LOOP;
  v_amount:=(v_item->>'product_total')::bigint;
  IF (v_item->>'include_total')::boolean THEN v_sum:=v_sum+v_amount;END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(p_mappings) m WHERE m->>'line'=v_line::text)<>1 THEN RAISE EXCEPTION 'Vincule cada item da nota uma vez.';END IF;
  SELECT value INTO v_map FROM jsonb_array_elements(p_mappings) WHERE value->>'line'=v_line::text;
  IF coalesce(v_map->>'stock_quantity','') !~ '^[0-9]{1,7}$' OR jsonb_typeof(v_map->'stock_quantity') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Informe a quantidade de unidades para o estoque.';END IF;
  v_qty:=(v_map->>'stock_quantity')::integer;
  IF v_qty NOT BETWEEN 1 AND 1000000 THEN RAISE EXCEPTION 'Quantidade de estoque fora do limite.';END IF;
  SELECT * INTO v_product FROM public.tenant_products WHERE store_id=p_store_id AND id=v_map->>'product_id';
  IF v_product.id IS NULL THEN RAISE EXCEPTION 'Selecione um produto desta loja para cada item.';END IF;
  v_maps:=v_maps||jsonb_build_array(jsonb_build_object('line',v_line,'product_id',v_product.id,'stock_quantity',v_qty,'product_name',v_product.name));
  -- Stock is linked here, but the original unit precision and exact line totals
  -- are preserved in the document. Never reconstruct invoice totals from this approximation.
  INSERT INTO public.tenant_operation_ticket_items(store_id,ticket_id,product_id,name,quantity,unit_amount)
  VALUES(p_store_id,v_id,v_product.id,v_product.name,v_qty,round(v_amount::numeric/v_qty)::bigint);
 END LOOP;
 IF v_sum IS DISTINCT FROM (p_document->'totals'->>'vProd')::bigint THEN RAISE EXCEPTION 'A soma dos itens não confere com o total de produtos.';END IF;
 IF EXISTS(SELECT 1 FROM public.tenant_operation_ticket_items WHERE ticket_id=v_id GROUP BY product_id HAVING sum(quantity)>1000000) THEN RAISE EXCEPTION 'A quantidade total de um produto excede o limite.';END IF;
 INSERT INTO public.tenant_purchase_invoices(store_id,ticket_id,access_key,document,mappings,xml_original,created_by) VALUES(p_store_id,v_id,v_key,p_document,v_maps,p_xml,auth.uid());
 INSERT INTO public.tenant_operation_ticket_events(store_id,ticket_id,actor_id,actor_name,action,note) VALUES(p_store_id,v_id,auth.uid(),v_name,'created','Compra importada de XML para controle interno. Destinatário, vínculos e valores conferidos pelo gestor. Sem consulta ou validação fiscal. '||trim(p_note));
 RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION store_payments_private.import_purchase_invoice(uuid,jsonb,text,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION store_payments_private.import_purchase_invoice(uuid,jsonb,text,jsonb,text) TO authenticated;
CREATE FUNCTION public.tenant_import_purchase_invoice(p_store_id uuid,p_document jsonb,p_xml text,p_mappings jsonb,p_note text)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$SELECT store_payments_private.import_purchase_invoice(p_store_id,p_document,p_xml,p_mappings,p_note)$$;
REVOKE ALL ON FUNCTION public.tenant_import_purchase_invoice(uuid,jsonb,text,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tenant_import_purchase_invoice(uuid,jsonb,text,jsonb,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.tenant_operation_ticket_detail(p_store_id uuid,p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_ticket jsonb;v_invoice jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre com seu acesso individual.';END IF;
 PERFORM public.require_store_admin(p_store_id);
 SELECT to_jsonb(t) INTO v_ticket FROM public.tenant_operation_tickets t WHERE store_id=p_store_id AND id=p_id;
 IF v_ticket IS NULL THEN RAISE EXCEPTION 'Protocolo não encontrado para o seu acesso.';END IF;
 SELECT to_jsonb(i)-'xml_original' INTO v_invoice FROM public.tenant_purchase_invoices i WHERE store_id=p_store_id AND ticket_id=p_id;
 RETURN jsonb_build_object('ticket',v_ticket,'invoice',v_invoice,'items',coalesce((SELECT jsonb_agg(to_jsonb(i) ORDER BY name,id) FROM public.tenant_operation_ticket_items i WHERE store_id=p_store_id AND ticket_id=p_id),'[]'::jsonb),'events',coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY created_at,id) FROM public.tenant_operation_ticket_events e WHERE store_id=p_store_id AND ticket_id=p_id),'[]'::jsonb));
END $$;
NOTIFY pgrst,'reload schema';
COMMIT;
