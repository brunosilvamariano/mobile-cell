-- Additive operational protocols. Existing order/receipt identifiers and ledger
-- rows remain untouched; protocol amounts are references, not extra cashflow.
BEGIN;
-- Future automatic cashflow uses the same civil day as the store reports.
-- This changes only the default expression, never historical dates.
ALTER TABLE public.tenant_financial_entries ALTER COLUMN occurred_on SET DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo')::date);
CREATE TABLE store_payments_private.operation_counters(
 store_id uuid NOT NULL REFERENCES public.stores(id),kind text NOT NULL,month text NOT NULL,
 value bigint NOT NULL CHECK(value>0),PRIMARY KEY(store_id,kind,month)
);
ALTER TABLE store_payments_private.operation_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON store_payments_private.operation_counters FROM PUBLIC,anon,authenticated;
CREATE TABLE public.tenant_operation_tickets(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),store_id uuid NOT NULL REFERENCES public.stores(id),
 number text NOT NULL,kind text NOT NULL CHECK(kind IN ('purchase','sale','cancellation','refund','return')),
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved','cancelled')),
 order_id uuid,payment_id uuid,party_name text NOT NULL,contact text NOT NULL DEFAULT '',
 title text NOT NULL,reason text NOT NULL DEFAULT '',resolution text NOT NULL DEFAULT '',
 amount bigint NOT NULL CHECK(amount BETWEEN 0 AND 9000000000000),occurred_on date NOT NULL,
 created_by uuid REFERENCES auth.users(id),actor_name text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 received_at timestamptz,received_by uuid REFERENCES auth.users(id),paid_on date,financial_entry_id uuid,
 legacy boolean NOT NULL DEFAULT false,request_id uuid,
 UNIQUE(store_id,id),UNIQUE(store_id,number),
 FOREIGN KEY(store_id,order_id) REFERENCES public.tenant_orders(store_id,id),
 FOREIGN KEY(store_id,payment_id) REFERENCES public.tenant_order_payments(store_id,id),
 FOREIGN KEY(store_id,financial_entry_id) REFERENCES public.tenant_financial_entries(store_id,id),
 CHECK((received_at IS NULL)=(received_by IS NULL)),
 CHECK((paid_on IS NULL)=(financial_entry_id IS NULL)),
 CHECK((kind='purchase' AND order_id IS NULL AND payment_id IS NULL) OR (kind<>'purchase' AND order_id IS NOT NULL)),
 CHECK((kind='refund' AND payment_id IS NOT NULL) OR (kind<>'refund' AND payment_id IS NULL))
);
CREATE UNIQUE INDEX operation_ticket_request_idx ON public.tenant_operation_tickets(store_id,created_by,request_id) WHERE request_id IS NOT NULL;
CREATE UNIQUE INDEX operation_ticket_order_source_idx ON public.tenant_operation_tickets(store_id,kind,order_id) WHERE kind IN ('sale','cancellation');
CREATE UNIQUE INDEX operation_ticket_payment_source_idx ON public.tenant_operation_tickets(store_id,kind,payment_id) WHERE kind='refund';
CREATE INDEX operation_ticket_period_idx ON public.tenant_operation_tickets(store_id,occurred_on DESC,id);
CREATE INDEX operation_ticket_order_idx ON public.tenant_operation_tickets(store_id,order_id);
DO $$BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid='public.tenant_order_items'::regclass AND c.contype IN ('u','p') AND NOT c.condeferrable AND cardinality(c.conkey)=2
  AND c.conkey @> ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=c.conrelid AND attname='store_id'),(SELECT attnum FROM pg_attribute WHERE attrelid=c.conrelid AND attname='id')]::smallint[]) THEN
  ALTER TABLE public.tenant_order_items ADD UNIQUE(store_id,id);
 END IF;
END $$;
CREATE TABLE public.tenant_operation_ticket_items(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),store_id uuid NOT NULL,ticket_id uuid NOT NULL,
 product_id text,order_item_id uuid,name text NOT NULL,
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 1000000),unit_amount bigint NOT NULL CHECK(unit_amount BETWEEN 0 AND 9000000000000),
 FOREIGN KEY(store_id,ticket_id) REFERENCES public.tenant_operation_tickets(store_id,id),
 FOREIGN KEY(store_id,product_id) REFERENCES public.tenant_products(store_id,id),
 FOREIGN KEY(store_id,order_item_id) REFERENCES public.tenant_order_items(store_id,id),UNIQUE(ticket_id,product_id,order_item_id)
);
CREATE TABLE public.tenant_operation_ticket_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),store_id uuid NOT NULL,ticket_id uuid NOT NULL,
 actor_id uuid REFERENCES auth.users(id),actor_name text NOT NULL,action text NOT NULL,note text NOT NULL DEFAULT '',created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(store_id,ticket_id) REFERENCES public.tenant_operation_tickets(store_id,id)
);
CREATE INDEX operation_ticket_items_idx ON public.tenant_operation_ticket_items(store_id,ticket_id);
CREATE INDEX operation_ticket_events_idx ON public.tenant_operation_ticket_events(store_id,ticket_id,created_at);
ALTER TABLE public.tenant_operation_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_operation_ticket_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_operation_ticket_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tenant_operation_tickets,public.tenant_operation_ticket_items,public.tenant_operation_ticket_events FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.tenant_operation_tickets,public.tenant_operation_ticket_items,public.tenant_operation_ticket_events TO authenticated;
CREATE POLICY operation_tickets_read ON public.tenant_operation_tickets FOR SELECT TO authenticated USING(
 public.store_role(store_id) IN ('owner','superadmin') OR
 (kind<>'purchase' AND public.store_role(store_id)='staff' AND EXISTS(SELECT 1 FROM public.tenant_orders o WHERE o.store_id=tenant_operation_tickets.store_id AND o.id=tenant_operation_tickets.order_id AND o.created_by=auth.uid()))
);
CREATE POLICY operation_ticket_items_read ON public.tenant_operation_ticket_items FOR SELECT TO authenticated USING(EXISTS(SELECT 1 FROM public.tenant_operation_tickets t WHERE t.store_id=tenant_operation_ticket_items.store_id AND t.id=tenant_operation_ticket_items.ticket_id));
CREATE POLICY operation_ticket_events_read ON public.tenant_operation_ticket_events FOR SELECT TO authenticated USING(EXISTS(SELECT 1 FROM public.tenant_operation_tickets t WHERE t.store_id=tenant_operation_ticket_events.store_id AND t.id=tenant_operation_ticket_events.ticket_id));

CREATE FUNCTION store_payments_private.operation_number(p_store_id uuid,p_kind text,p_date date)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_prefix text;v_month text;v_number bigint;
BEGIN
 v_prefix:=CASE p_kind WHEN 'sale' THEN 'VEN' WHEN 'purchase' THEN 'CMP' WHEN 'cancellation' THEN 'CAN' WHEN 'refund' THEN 'REE' WHEN 'return' THEN 'DEV' END;
 IF v_prefix IS NULL OR p_date IS NULL THEN RAISE EXCEPTION 'Tipo ou data do protocolo inválidos.';END IF;
 v_month:=to_char(p_date,'YYYYMM');
 INSERT INTO store_payments_private.operation_counters(store_id,kind,month,value) VALUES(p_store_id,p_kind,v_month,1)
 ON CONFLICT(store_id,kind,month) DO UPDATE SET value=operation_counters.value+1 RETURNING value INTO v_number;
 RETURN v_prefix||'-'||v_month||'-'||CASE WHEN v_number<1000000 THEN lpad(v_number::text,6,'0') ELSE v_number::text END;
END $$;
REVOKE ALL ON FUNCTION store_payments_private.operation_number(uuid,text,date) FROM PUBLIC,anon,authenticated;

-- Internal capture is used only by triggers and the controlled migration below.
CREATE FUNCTION store_payments_private.capture_operation(p_store_id uuid,p_kind text,p_order_id uuid,p_payment_id uuid DEFAULT NULL,p_legacy boolean DEFAULT false,p_at timestamptz DEFAULT NULL,p_actor uuid DEFAULT NULL,p_actor_name text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_order public.tenant_orders;v_payment public.tenant_order_payments;v_id uuid;v_at timestamptz;v_name text;v_actor uuid;v_reason text;v_amount bigint;
BEGIN
 IF p_kind NOT IN ('sale','cancellation','refund') THEN RAISE EXCEPTION 'Tipo de captura inválido.';END IF;
 SELECT id INTO v_id FROM public.tenant_operation_tickets WHERE store_id=p_store_id AND kind=p_kind AND CASE WHEN p_kind='refund' THEN payment_id=p_payment_id ELSE order_id=p_order_id END;
 IF FOUND THEN RETURN v_id;END IF;
 SELECT * INTO STRICT v_order FROM public.tenant_orders WHERE store_id=p_store_id AND id=p_order_id;
 IF p_kind='refund' THEN
  SELECT * INTO STRICT v_payment FROM public.tenant_order_payments WHERE store_id=p_store_id AND order_id=p_order_id AND id=p_payment_id AND voided_at IS NOT NULL;
  v_at:=coalesce(p_at,v_payment.voided_at);v_actor:=coalesce(p_actor,v_payment.voided_by);v_reason:=v_payment.void_reason;v_amount:=v_payment.amount;
 ELSE
  v_at:=coalesce(p_at,now());v_actor:=CASE WHEN p_legacy THEN p_actor ELSE coalesce(p_actor,auth.uid()) END;v_amount:=v_order.total;
  v_reason:=CASE p_kind WHEN 'sale' THEN 'Venda confirmada no pedido.' ELSE 'Cancelamento registrado no pedido.' END;
 END IF;
 SELECT coalesce(display_name,split_part(email,'@',1)) INTO v_name FROM public.store_memberships WHERE store_id=p_store_id AND user_id=v_actor;
 v_name:=coalesce(p_actor_name,v_name,CASE WHEN p_kind='sale' THEN v_order.seller_name END,'Registro anterior');
 INSERT INTO public.tenant_operation_tickets(store_id,number,kind,status,order_id,payment_id,party_name,contact,title,reason,amount,occurred_on,created_by,actor_name,created_at,legacy)
 VALUES(p_store_id,store_payments_private.operation_number(p_store_id,p_kind,(v_at AT TIME ZONE 'America/Sao_Paulo')::date),p_kind,'resolved',p_order_id,p_payment_id,v_order.customer,v_order.contact,
 CASE p_kind WHEN 'sale' THEN 'Venda confirmada' WHEN 'cancellation' THEN 'Cancelamento de pedido' ELSE 'Estorno / reembolso registrado' END,
 v_reason,v_amount,(v_at AT TIME ZONE 'America/Sao_Paulo')::date,v_actor,v_name,CASE WHEN p_legacy THEN now() ELSE v_at END,p_legacy) RETURNING id INTO v_id;
 INSERT INTO public.tenant_operation_ticket_items(store_id,ticket_id,product_id,order_item_id,name,quantity,unit_amount)
 SELECT store_id,v_id,product_id,id,name,quantity,unit_price FROM public.tenant_order_items WHERE store_id=p_store_id AND order_id=p_order_id;
 INSERT INTO public.tenant_operation_ticket_events(store_id,ticket_id,actor_id,actor_name,action,note,created_at)
 VALUES(p_store_id,v_id,v_actor,v_name,'created',CASE WHEN p_legacy THEN 'Protocolo organizado a partir do histórico existente. ' ELSE '' END||v_reason,CASE WHEN p_legacy THEN now() ELSE v_at END);
 RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION store_payments_private.capture_operation(uuid,text,uuid,uuid,boolean,timestamptz,uuid,text) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION store_payments_private.capture_order_operation() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.status=OLD.status THEN RETURN NEW;END IF;
 IF NEW.status IN ('confirmed','paid') THEN PERFORM store_payments_private.capture_operation(NEW.store_id,'sale',NEW.id);
 ELSIF NEW.status='cancelled' THEN PERFORM store_payments_private.capture_operation(NEW.store_id,'cancellation',NEW.id);END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION store_payments_private.capture_payment_reversal() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF OLD.voided_at IS NULL AND NEW.voided_at IS NOT NULL THEN PERFORM store_payments_private.capture_operation(NEW.store_id,'refund',NEW.order_id,NEW.id);END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION store_payments_private.capture_order_operation(),store_payments_private.capture_payment_reversal() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER operation_order_capture AFTER UPDATE OF status ON public.tenant_orders FOR EACH ROW EXECUTE FUNCTION store_payments_private.capture_order_operation();
CREATE TRIGGER operation_payment_capture AFTER UPDATE OF voided_at ON public.tenant_order_payments FOR EACH ROW EXECUTE FUNCTION store_payments_private.capture_payment_reversal();

-- Preserve the established transition API and payment guards. On cancellation,
-- returned units already received through protocols must not enter stock twice.
-- All receipt/return/cancel actions lock the same order before the product rows.
CREATE OR REPLACE FUNCTION public.tenant_transition_order(p_store_id uuid,p_id uuid,p_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_order public.tenant_orders;v_item record;
BEGIN
 PERFORM public.require_store_admin(p_store_id);
 SELECT * INTO v_order FROM public.tenant_orders WHERE store_id=p_store_id AND id=p_id FOR UPDATE;
 PERFORM public.require_store_admin(p_store_id);
 IF v_order.id IS NULL THEN RAISE EXCEPTION 'Pedido não encontrado.';END IF;
 IF public.store_role(p_store_id)='staff' AND v_order.created_by IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Você só pode alterar seus próprios pedidos.';END IF;
 IF v_order.status=p_status THEN RETURN;END IF;
 IF v_order.payment_method IS NOT NULL THEN
  IF p_status='paid' THEN RAISE EXCEPTION 'Registre cada recebimento nas parcelas deste pedido.';END IF;
  IF p_status='cancelled' AND EXISTS(SELECT 1 FROM public.tenant_order_payments WHERE store_id=p_store_id AND order_id=p_id AND voided_at IS NULL) THEN RAISE EXCEPTION 'Estorne os recebimentos com o gestor antes de cancelar o pedido.';END IF;
 END IF;
 IF p_status='confirmed' AND v_order.status='pending' THEN
  FOR v_item IN SELECT product_id,sum(quantity)::integer AS quantity FROM public.tenant_order_items WHERE store_id=p_store_id AND order_id=p_id GROUP BY product_id ORDER BY product_id LOOP
   UPDATE public.tenant_products SET stock=stock-v_item.quantity WHERE store_id=p_store_id AND id=v_item.product_id AND stock>=v_item.quantity;
   IF NOT FOUND THEN RAISE EXCEPTION 'Estoque insuficiente. Confira os itens antes de confirmar.';END IF;
   INSERT INTO public.tenant_stock_movements(store_id,product_id,quantity,reason,order_id,created_by) VALUES(p_store_id,v_item.product_id,-v_item.quantity,'Venda confirmada',p_id,auth.uid());
  END LOOP;
 ELSIF p_status='paid' AND v_order.status='confirmed' THEN
  PERFORM public.require_store_admin(p_store_id,true);
  INSERT INTO public.tenant_financial_entries(store_id,kind,amount,description,order_id,created_by) VALUES(p_store_id,'income',v_order.total,'Recebimento do pedido '||left(p_id::text,8),p_id,auth.uid());
 ELSIF p_status='cancelled' AND v_order.status IN ('pending','confirmed','paid') THEN
  IF v_order.status='paid' THEN
   PERFORM public.require_store_admin(p_store_id,true);
   INSERT INTO public.tenant_financial_entries(store_id,kind,amount,description,order_id,created_by) VALUES(p_store_id,'expense',v_order.total,'Estorno do pedido '||left(p_id::text,8),p_id,auth.uid());
  END IF;
  IF v_order.status IN ('confirmed','paid') THEN
   FOR v_item IN
    SELECT i.product_id,sum(greatest(i.quantity-coalesce(r.quantity,0),0))::integer AS quantity
    FROM public.tenant_order_items i
    LEFT JOIN LATERAL(SELECT sum(ri.quantity) AS quantity FROM public.tenant_operation_ticket_items ri JOIN public.tenant_operation_tickets rt ON rt.store_id=ri.store_id AND rt.id=ri.ticket_id
      WHERE ri.store_id=i.store_id AND ri.order_item_id=i.id AND rt.order_id=i.order_id AND rt.kind='return' AND rt.received_at IS NOT NULL) r ON true
    WHERE i.store_id=p_store_id AND i.order_id=p_id
    GROUP BY i.product_id HAVING sum(greatest(i.quantity-coalesce(r.quantity,0),0))>0 ORDER BY i.product_id
   LOOP
    UPDATE public.tenant_products SET stock=stock+v_item.quantity WHERE store_id=p_store_id AND id=v_item.product_id;
    INSERT INTO public.tenant_stock_movements(store_id,product_id,quantity,reason,order_id,created_by) VALUES(p_store_id,v_item.product_id,v_item.quantity,'Cancelamento da venda',p_id,auth.uid());
   END LOOP;
  END IF;
 ELSE RAISE EXCEPTION 'Esta mudança de situação não é permitida.';
 END IF;
 UPDATE public.tenant_orders SET status=p_status WHERE store_id=p_store_id AND id=p_id;
END $$;
REVOKE ALL ON FUNCTION public.tenant_transition_order(uuid,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tenant_transition_order(uuid,uuid,text) TO authenticated;

-- Receipt reversals previously supplied current_date explicitly. Keep their
-- existing locks, authorization and ledger semantics, with the store's date.
CREATE OR REPLACE FUNCTION store_payments_private.void_order_payment(p_store_id uuid,p_payment_id uuid,p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_payment public.tenant_order_payments;v_order_id uuid;v_order public.tenant_orders;
BEGIN
 PERFORM public.require_store_admin(p_store_id,true);
 IF auth.uid() IS NULL OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'Informe o motivo do estorno, entre 5 e 500 caracteres.';END IF;
 SELECT order_id INTO v_order_id FROM public.tenant_order_payments WHERE store_id=p_store_id AND id=p_payment_id;
 IF v_order_id IS NULL THEN RAISE EXCEPTION 'Recebimento não encontrado nesta loja.';END IF;
 SELECT * INTO v_order FROM public.tenant_orders WHERE store_id=p_store_id AND id=v_order_id FOR UPDATE;
 PERFORM public.require_store_admin(p_store_id,true);
 SELECT * INTO v_payment FROM public.tenant_order_payments WHERE store_id=p_store_id AND id=p_payment_id FOR UPDATE;
 IF v_payment.voided_at IS NOT NULL THEN RETURN;END IF;
 UPDATE public.tenant_order_payments SET voided_at=now(),voided_by=auth.uid(),void_reason=trim(p_reason) WHERE store_id=p_store_id AND id=p_payment_id;
 INSERT INTO public.tenant_financial_entries(store_id,kind,amount,description,occurred_on,order_id,created_by,payment_id)
 VALUES(p_store_id,'expense',v_payment.amount,'Estorno '||v_payment.receipt_number,(now() AT TIME ZONE 'America/Sao_Paulo')::date,v_order.id,auth.uid(),v_payment.id);
 IF v_order.status='paid' THEN UPDATE public.tenant_orders SET status='confirmed' WHERE store_id=p_store_id AND id=v_order.id;END IF;
 PERFORM public.central_record_audit('void_payment','order_payment',v_payment.id,p_store_id,jsonb_build_object('order_id',v_order.id,'reason',trim(p_reason),'amount',v_payment.amount));
END $$;
REVOKE ALL ON FUNCTION store_payments_private.void_order_payment(uuid,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION store_payments_private.void_order_payment(uuid,uuid,text) TO authenticated;

CREATE FUNCTION store_payments_private.create_operation_ticket(p_store_id uuid,p_ticket jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_kind text;v_request uuid;v_id uuid;v_order public.tenant_orders;v_item jsonb;v_product public.tenant_products;v_order_item public.tenant_order_items;v_quantity integer;v_unit bigint;v_total bigint:=0;v_day date;v_name text;v_party text;v_contact text;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre com seu acesso individual.';END IF;
 PERFORM public.require_store_admin(p_store_id);
 IF jsonb_typeof(p_ticket) IS DISTINCT FROM 'object' OR (p_ticket ? 'store_id' AND p_ticket->>'store_id' IS DISTINCT FROM p_store_id::text) THEN RAISE EXCEPTION 'Dados do protocolo inválidos.';END IF;
 v_kind:=p_ticket->>'kind';
 IF v_kind IS NULL OR v_kind NOT IN ('purchase','return') THEN RAISE EXCEPTION 'Escolha compra de estoque ou devolução.';END IF;
 IF v_kind='purchase' THEN PERFORM public.require_store_admin(p_store_id,true);END IF;
 IF coalesce(p_ticket->>'request_id','') !~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' THEN RAISE EXCEPTION 'Atualize o formulário para registrar o protocolo.';END IF;
 v_request:=(p_ticket->>'request_id')::uuid;
 PERFORM pg_advisory_xact_lock(hashtextextended('operation:'||p_store_id::text||':'||auth.uid()::text||':'||v_request::text,0));
 PERFORM public.require_store_admin(p_store_id,v_kind='purchase');
 SELECT id INTO v_id FROM public.tenant_operation_tickets WHERE store_id=p_store_id AND created_by=auth.uid() AND request_id=v_request;
 IF FOUND THEN
  IF EXISTS(SELECT 1 FROM public.tenant_operation_tickets WHERE id=v_id AND kind<>v_kind) THEN RAISE EXCEPTION 'Esta confirmação já foi utilizada em outro tipo de protocolo.';END IF;
  RETURN v_id;
 END IF;
 IF coalesce(p_ticket->>'reason','') IS NULL OR length(trim(coalesce(p_ticket->>'reason',''))) NOT BETWEEN 5 AND 1000 THEN RAISE EXCEPTION 'Informe o motivo ou a descrição, de 5 a 1.000 caracteres.';END IF;
 IF coalesce(p_ticket->>'occurred_on','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'Informe uma data válida.';END IF;
 v_day:=(p_ticket->>'occurred_on')::date;
 IF v_day NOT BETWEEN (now() AT TIME ZONE 'America/Sao_Paulo')::date-3660 AND (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'Confira a data da operação.';END IF;
 IF jsonb_typeof(p_ticket->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(p_ticket->'items') NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Adicione de 1 a 100 itens.';END IF;
 IF v_kind='return' THEN
  SELECT * INTO v_order FROM public.tenant_orders WHERE store_id=p_store_id AND id=(p_ticket->>'order_id')::uuid FOR UPDATE;
  PERFORM public.require_store_admin(p_store_id);
  IF v_order.id IS NULL OR v_order.status NOT IN ('confirmed','paid') OR (public.store_role(p_store_id)='staff' AND v_order.created_by IS DISTINCT FROM auth.uid()) THEN RAISE EXCEPTION 'Selecione uma venda confirmada que você possa acessar.';END IF;
  v_party:=v_order.customer;v_contact:=v_order.contact;
 ELSE
  v_party:=trim(coalesce(p_ticket->>'party_name',''));v_contact:=trim(coalesce(p_ticket->>'contact',''));
  IF length(v_party) NOT BETWEEN 2 AND 160 OR length(v_contact)>60 THEN RAISE EXCEPTION 'Confira o fornecedor e o contato.';END IF;
 END IF;
 IF length(coalesce(p_ticket->>'title',''))>160 THEN RAISE EXCEPTION 'Use até 160 caracteres no título.';END IF;
 SELECT coalesce(display_name,split_part(email,'@',1)) INTO v_name FROM public.store_memberships WHERE store_id=p_store_id AND user_id=auth.uid() AND active;
 INSERT INTO public.tenant_operation_tickets(store_id,number,kind,order_id,party_name,contact,title,reason,amount,occurred_on,created_by,actor_name,request_id)
 VALUES(p_store_id,store_payments_private.operation_number(p_store_id,v_kind,v_day),v_kind,v_order.id,v_party,v_contact,coalesce(nullif(trim(p_ticket->>'title'),''),CASE WHEN v_kind='purchase' THEN 'Compra de estoque' ELSE 'Solicitação de devolução' END),trim(p_ticket->>'reason'),0,v_day,auth.uid(),v_name,v_request) RETURNING id INTO v_id;
 FOR v_item IN SELECT value FROM jsonb_array_elements(p_ticket->'items') LOOP
  IF jsonb_typeof(v_item) IS DISTINCT FROM 'object' OR coalesce(v_item->>'quantity','') !~ '^[0-9]{1,7}$' THEN RAISE EXCEPTION 'Confira os itens e as quantidades.';END IF;
  v_quantity:=(v_item->>'quantity')::integer;
  IF v_quantity NOT BETWEEN 1 AND 1000000 THEN RAISE EXCEPTION 'Informe de 1 a 1.000.000 unidades.';END IF;
  IF v_kind='purchase' THEN
   SELECT * INTO v_product FROM public.tenant_products WHERE store_id=p_store_id AND id=v_item->>'product_id';
   IF v_product.id IS NULL OR coalesce(v_item->>'unit_amount','') !~ '^[0-9]{1,13}$' THEN RAISE EXCEPTION 'Confira o produto e o custo unitário da compra.';END IF;
   v_unit:=(v_item->>'unit_amount')::bigint;
   IF v_unit NOT BETWEEN 1 AND 9000000000000 THEN RAISE EXCEPTION 'Informe um custo unitário maior que zero.';END IF;
   IF EXISTS(SELECT 1 FROM public.tenant_operation_ticket_items WHERE ticket_id=v_id AND product_id=v_product.id) THEN RAISE EXCEPTION 'Escolha cada produto uma vez na compra.';END IF;
   INSERT INTO public.tenant_operation_ticket_items(store_id,ticket_id,product_id,name,quantity,unit_amount) VALUES(p_store_id,v_id,v_product.id,v_product.name,v_quantity,v_unit);
  ELSE
   SELECT * INTO v_order_item FROM public.tenant_order_items WHERE store_id=p_store_id AND order_id=v_order.id AND id=(v_item->>'order_item_id')::uuid;
   IF v_order_item.id IS NULL OR v_quantity>v_order_item.quantity THEN RAISE EXCEPTION 'Confira os itens e as quantidades da venda.';END IF;
   IF EXISTS(SELECT 1 FROM public.tenant_operation_ticket_items WHERE ticket_id=v_id AND order_item_id=v_order_item.id) THEN RAISE EXCEPTION 'Escolha cada item uma vez na devolução.';END IF;
   v_unit:=v_order_item.unit_price;
   INSERT INTO public.tenant_operation_ticket_items(store_id,ticket_id,product_id,order_item_id,name,quantity,unit_amount) VALUES(p_store_id,v_id,v_order_item.product_id,v_order_item.id,v_order_item.name,v_quantity,v_unit);
  END IF;
  v_total:=v_total+v_quantity*v_unit;
  IF v_total>9000000000000 THEN RAISE EXCEPTION 'Confira o total da operação.';END IF;
 END LOOP;
 UPDATE public.tenant_operation_tickets SET amount=v_total WHERE id=v_id;
 INSERT INTO public.tenant_operation_ticket_events(store_id,ticket_id,actor_id,actor_name,action,note) VALUES(p_store_id,v_id,auth.uid(),v_name,'created',trim(p_ticket->>'reason'));
 RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION store_payments_private.create_operation_ticket(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION store_payments_private.create_operation_ticket(uuid,jsonb) TO authenticated;
CREATE FUNCTION public.tenant_create_operation_ticket(p_store_id uuid,p_ticket jsonb) RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$SELECT store_payments_private.create_operation_ticket(p_store_id,p_ticket)$$;
REVOKE ALL ON FUNCTION public.tenant_create_operation_ticket(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tenant_create_operation_ticket(uuid,jsonb) TO authenticated;

CREATE FUNCTION store_payments_private.process_operation_ticket(p_store_id uuid,p_id uuid,p_action text,p_note text DEFAULT '',p_date date DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo')::date))
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_ticket public.tenant_operation_tickets;v_order public.tenant_orders;v_item record;v_name text;v_entry uuid;v_returned bigint;v_sold integer;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre com seu acesso individual.';END IF;
 PERFORM public.require_store_admin(p_store_id,true);
 IF p_action IS NULL OR p_action NOT IN ('receive_stock','pay_purchase','close','cancel') OR length(coalesce(p_note,''))>1000 THEN RAISE EXCEPTION 'Ação ou observação inválida.';END IF;
 SELECT * INTO v_ticket FROM public.tenant_operation_tickets WHERE store_id=p_store_id AND id=p_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Protocolo não encontrado nesta loja.';END IF;
 IF v_ticket.order_id IS NOT NULL THEN
  SELECT * INTO v_order FROM public.tenant_orders WHERE store_id=p_store_id AND id=v_ticket.order_id FOR UPDATE;
 END IF;
 SELECT * INTO v_ticket FROM public.tenant_operation_tickets WHERE store_id=p_store_id AND id=p_id FOR UPDATE;
 PERFORM public.require_store_admin(p_store_id,true);
 IF v_ticket.kind NOT IN ('purchase','return') THEN RAISE EXCEPTION 'Este protocolo acompanha uma operação já registrada no pedido.';END IF;
 IF p_action='receive_stock' AND v_ticket.received_at IS NOT NULL THEN RETURN;END IF;
 IF p_action='pay_purchase' AND v_ticket.kind='purchase' AND v_ticket.paid_on IS NOT NULL THEN RETURN;END IF;
 IF p_action='close' AND v_ticket.kind='return' AND v_ticket.status='resolved' THEN RETURN;END IF;
 IF p_action='cancel' AND v_ticket.status='cancelled' THEN RETURN;END IF;
 IF v_ticket.status<>'open' THEN RAISE EXCEPTION 'Este protocolo já foi encerrado.';END IF;
 SELECT coalesce(display_name,split_part(email,'@',1)) INTO v_name FROM public.store_memberships WHERE store_id=p_store_id AND user_id=auth.uid() AND active;
 IF p_action='receive_stock' THEN
  IF v_ticket.kind='return' THEN
   IF v_order.status NOT IN ('confirmed','paid') THEN RAISE EXCEPTION 'O pedido foi cancelado ou não está confirmado. Não dê entrada novamente no estoque.';END IF;
   FOR v_item IN SELECT * FROM public.tenant_operation_ticket_items WHERE store_id=p_store_id AND ticket_id=p_id ORDER BY order_item_id LOOP
    SELECT quantity INTO v_sold FROM public.tenant_order_items WHERE store_id=p_store_id AND order_id=v_order.id AND id=v_item.order_item_id;
    SELECT coalesce(sum(i.quantity),0) INTO v_returned FROM public.tenant_operation_ticket_items i JOIN public.tenant_operation_tickets t ON t.id=i.ticket_id AND t.store_id=i.store_id
    WHERE i.store_id=p_store_id AND i.order_item_id=v_item.order_item_id AND t.kind='return' AND t.received_at IS NOT NULL;
    IF v_sold IS NULL OR v_returned+v_item.quantity>v_sold THEN RAISE EXCEPTION 'A quantidade devolvida ultrapassa a quantidade vendida. Confira os protocolos anteriores.';END IF;
   END LOOP;
  END IF;
  FOR v_item IN SELECT product_id,sum(quantity)::integer AS quantity FROM public.tenant_operation_ticket_items WHERE store_id=p_store_id AND ticket_id=p_id GROUP BY product_id ORDER BY product_id LOOP
   UPDATE public.tenant_products SET stock=stock+v_item.quantity WHERE store_id=p_store_id AND id=v_item.product_id;
   IF NOT FOUND THEN RAISE EXCEPTION 'Produto não encontrado nesta loja.';END IF;
   INSERT INTO public.tenant_stock_movements(store_id,product_id,quantity,reason,order_id,created_by)
   VALUES(p_store_id,v_item.product_id,v_item.quantity,CASE WHEN v_ticket.kind='purchase' THEN 'Recebimento da compra ' ELSE 'Devolução recebida ' END||v_ticket.number,v_ticket.order_id,auth.uid());
  END LOOP;
  UPDATE public.tenant_operation_tickets SET received_at=now(),received_by=auth.uid(),status=CASE WHEN kind='purchase' AND paid_on IS NOT NULL THEN 'resolved' ELSE status END WHERE store_id=p_store_id AND id=p_id;
 ELSIF p_action='pay_purchase' THEN
  IF v_ticket.kind<>'purchase' THEN RAISE EXCEPTION 'Registre estornos e reembolsos nos recebimentos da venda.';END IF;
  IF p_date IS NULL OR p_date NOT BETWEEN (now() AT TIME ZONE 'America/Sao_Paulo')::date-3660 AND (now() AT TIME ZONE 'America/Sao_Paulo')::date OR p_date<v_ticket.occurred_on THEN RAISE EXCEPTION 'Confira a data do pagamento da compra.';END IF;
  IF v_ticket.amount NOT BETWEEN 1 AND 9000000000000 THEN RAISE EXCEPTION 'Confira o valor da compra.';END IF;
  INSERT INTO public.tenant_financial_entries(store_id,kind,amount,description,occurred_on,created_by)
  VALUES(p_store_id,'expense',v_ticket.amount,'Compra '||v_ticket.number||' · '||v_ticket.party_name,p_date,auth.uid()) RETURNING id INTO v_entry;
  UPDATE public.tenant_operation_tickets SET paid_on=p_date,financial_entry_id=v_entry,status=CASE WHEN received_at IS NOT NULL THEN 'resolved' ELSE status END WHERE store_id=p_store_id AND id=p_id;
 ELSIF p_action='close' THEN
  IF v_ticket.kind<>'return' THEN RAISE EXCEPTION 'A compra é concluída após receber os itens e registrar o pagamento.';END IF;
  IF length(trim(coalesce(p_note,''))) NOT BETWEEN 5 AND 1000 THEN RAISE EXCEPTION 'Descreva a solução do atendimento, de 5 a 1.000 caracteres.';END IF;
  UPDATE public.tenant_operation_tickets SET status='resolved',resolution=trim(p_note) WHERE store_id=p_store_id AND id=p_id;
 ELSE
  IF v_ticket.received_at IS NOT NULL OR v_ticket.paid_on IS NOT NULL THEN RAISE EXCEPTION 'Este protocolo já movimentou estoque ou pagamento e deve manter seu histórico.';END IF;
  IF length(trim(coalesce(p_note,''))) NOT BETWEEN 5 AND 1000 THEN RAISE EXCEPTION 'Informe o motivo do cancelamento do protocolo.';END IF;
  UPDATE public.tenant_operation_tickets SET status='cancelled',resolution=trim(p_note) WHERE store_id=p_store_id AND id=p_id;
 END IF;
 INSERT INTO public.tenant_operation_ticket_events(store_id,ticket_id,actor_id,actor_name,action,note)
 VALUES(p_store_id,p_id,auth.uid(),v_name,p_action,trim(coalesce(p_note,'')));
END $$;
REVOKE ALL ON FUNCTION store_payments_private.process_operation_ticket(uuid,uuid,text,text,date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION store_payments_private.process_operation_ticket(uuid,uuid,text,text,date) TO authenticated;
CREATE FUNCTION public.tenant_process_operation_ticket(p_store_id uuid,p_id uuid,p_action text,p_note text DEFAULT '',p_date date DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo')::date))
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$SELECT store_payments_private.process_operation_ticket(p_store_id,p_id,p_action,p_note,p_date)$$;
REVOKE ALL ON FUNCTION public.tenant_process_operation_ticket(uuid,uuid,text,text,date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tenant_process_operation_ticket(uuid,uuid,text,text,date) TO authenticated;

CREATE FUNCTION store_payments_private.cancel_order(p_store_id uuid,p_id uuid,p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_order public.tenant_orders;v_ticket uuid;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre com seu acesso individual.';END IF;
 PERFORM public.require_store_admin(p_store_id);
 SELECT * INTO v_order FROM public.tenant_orders WHERE store_id=p_store_id AND id=p_id FOR UPDATE;
 PERFORM public.require_store_admin(p_store_id);
 IF v_order.id IS NULL OR (public.store_role(p_store_id)='staff' AND v_order.created_by IS DISTINCT FROM auth.uid()) THEN RAISE EXCEPTION 'Pedido não encontrado para o seu acesso.';END IF;
 IF v_order.status='cancelled' THEN RETURN;END IF;
 IF length(trim(coalesce(p_reason,''))) NOT BETWEEN 5 AND 1000 THEN RAISE EXCEPTION 'Informe o motivo do cancelamento, de 5 a 1.000 caracteres.';END IF;
 PERFORM public.tenant_transition_order(p_store_id,p_id,'cancelled');
 UPDATE public.tenant_operation_tickets SET reason=trim(p_reason) WHERE store_id=p_store_id AND order_id=p_id AND kind='cancellation' RETURNING id INTO v_ticket;
 UPDATE public.tenant_operation_ticket_events SET note=trim(p_reason) WHERE store_id=p_store_id AND ticket_id=v_ticket AND action='created';
END $$;
REVOKE ALL ON FUNCTION store_payments_private.cancel_order(uuid,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION store_payments_private.cancel_order(uuid,uuid,text) TO authenticated;
CREATE FUNCTION public.tenant_cancel_order(p_store_id uuid,p_id uuid,p_reason text) RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$SELECT store_payments_private.cancel_order(p_store_id,p_id,p_reason)$$;
REVOKE ALL ON FUNCTION public.tenant_cancel_order(uuid,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tenant_cancel_order(uuid,uuid,text) TO authenticated;

CREATE FUNCTION public.tenant_operation_report(p_store_id uuid,p_from date DEFAULT NULL,p_to date DEFAULT NULL,p_kind text DEFAULT NULL,p_status text DEFAULT NULL,p_search text DEFAULT '',p_offset integer DEFAULT 0,p_limit integer DEFAULT 50)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_result jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre com seu acesso individual.';END IF;
 PERFORM public.require_store_admin(p_store_id);
 IF (p_from IS NOT NULL AND p_to IS NOT NULL AND p_from>p_to) OR (p_kind IS NOT NULL AND p_kind NOT IN ('purchase','sale','cancellation','refund','return')) OR (p_status IS NOT NULL AND p_status NOT IN ('open','resolved','cancelled')) OR p_offset IS NULL OR p_offset<0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR length(coalesce(p_search,''))>200 THEN RAISE EXCEPTION 'Confira o período e os filtros do relatório.';END IF;
 WITH filtered AS MATERIALIZED(SELECT * FROM public.tenant_operation_tickets WHERE store_id=p_store_id AND (p_from IS NULL OR occurred_on>=p_from) AND (p_to IS NULL OR occurred_on<=p_to) AND (p_kind IS NULL OR kind=p_kind) AND (p_status IS NULL OR status=p_status) AND (coalesce(p_search,'')='' OR strpos(lower(number||' '||party_name||' '||contact||' '||title||' '||reason),lower(trim(p_search)))>0)),
 page AS(SELECT * FROM filtered ORDER BY occurred_on DESC,created_at DESC,id DESC OFFSET p_offset LIMIT p_limit)
 SELECT jsonb_build_object('count',(SELECT count(*) FROM filtered),'counts',(SELECT jsonb_build_object('purchase',count(*) FILTER(WHERE kind='purchase'),'sale',count(*) FILTER(WHERE kind='sale'),'cancellation',count(*) FILTER(WHERE kind='cancellation'),'refund',count(*) FILTER(WHERE kind='refund'),'return',count(*) FILTER(WHERE kind='return'),'open',count(*) FILTER(WHERE status='open')) FROM filtered),'tickets',coalesce((SELECT jsonb_agg(to_jsonb(page) ORDER BY occurred_on DESC,created_at DESC,id DESC) FROM page),'[]'::jsonb)) INTO v_result;
 RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.tenant_operation_report(uuid,date,date,text,text,text,integer,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tenant_operation_report(uuid,date,date,text,text,text,integer,integer) TO authenticated;

CREATE FUNCTION public.tenant_operation_ticket_detail(p_store_id uuid,p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_ticket jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre com seu acesso individual.';END IF;
 PERFORM public.require_store_admin(p_store_id);
 SELECT to_jsonb(t) INTO v_ticket FROM public.tenant_operation_tickets t WHERE store_id=p_store_id AND id=p_id;
 IF v_ticket IS NULL THEN RAISE EXCEPTION 'Protocolo não encontrado para o seu acesso.';END IF;
 RETURN jsonb_build_object('ticket',v_ticket,'items',coalesce((SELECT jsonb_agg(to_jsonb(i) ORDER BY name,id) FROM public.tenant_operation_ticket_items i WHERE store_id=p_store_id AND ticket_id=p_id),'[]'::jsonb),'events',coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY created_at,id) FROM public.tenant_operation_ticket_events e WHERE store_id=p_store_id AND ticket_id=p_id),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.tenant_operation_ticket_detail(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tenant_operation_ticket_detail(uuid,uuid) TO authenticated;

CREATE FUNCTION public.tenant_finance_report(p_store_id uuid,p_from date DEFAULT NULL,p_to date DEFAULT NULL,p_kind text DEFAULT NULL,p_search text DEFAULT '',p_offset integer DEFAULT 0,p_limit integer DEFAULT 50)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_result jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre com seu acesso individual.';END IF;
 PERFORM public.require_store_admin(p_store_id,true);
 IF (p_from IS NOT NULL AND p_to IS NOT NULL AND p_from>p_to) OR (p_kind IS NOT NULL AND p_kind NOT IN ('income','expense')) OR p_offset IS NULL OR p_offset<0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR length(coalesce(p_search,''))>200 THEN RAISE EXCEPTION 'Confira o período e os filtros do relatório.';END IF;
 WITH source AS MATERIALIZED(SELECT e.*,t.id AS ticket_id,t.number AS ticket_number,t.party_name AS ticket_party FROM public.tenant_financial_entries e LEFT JOIN LATERAL(SELECT k.id,k.number,k.party_name FROM public.tenant_operation_tickets k WHERE k.store_id=e.store_id AND (k.financial_entry_id=e.id OR (e.payment_id IS NOT NULL AND k.payment_id=e.payment_id AND k.kind='refund' AND e.kind='expense') OR (e.order_id IS NOT NULL AND k.order_id=e.order_id AND k.kind=CASE WHEN e.kind='expense' THEN 'cancellation' ELSE 'sale' END)) ORDER BY CASE WHEN k.financial_entry_id=e.id THEN 0 WHEN k.payment_id=e.payment_id THEN 1 ELSE 2 END,k.created_at,k.id LIMIT 1) t ON true WHERE e.store_id=p_store_id AND (p_from IS NULL OR e.occurred_on>=p_from) AND (p_to IS NULL OR e.occurred_on<=p_to) AND (p_kind IS NULL OR e.kind=p_kind)),
 filtered AS MATERIALIZED(SELECT * FROM source WHERE coalesce(p_search,'')='' OR strpos(lower(description||' '||coalesce(ticket_number,'')||' '||coalesce(ticket_party,'')),lower(trim(p_search)))>0),
 page AS(SELECT * FROM filtered ORDER BY occurred_on DESC,id DESC OFFSET p_offset LIMIT p_limit)
 SELECT jsonb_build_object('count',(SELECT count(*) FROM filtered),'income',coalesce((SELECT sum(amount) FROM filtered WHERE kind='income'),0),'expense',coalesce((SELECT sum(amount) FROM filtered WHERE kind='expense'),0),'entries',coalesce((SELECT jsonb_agg(to_jsonb(page) ORDER BY occurred_on DESC,id DESC) FROM page),'[]'::jsonb)) INTO v_result;
 RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.tenant_finance_report(uuid,date,date,text,text,integer,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tenant_finance_report(uuid,date,date,text,text,integer,integer) TO authenticated;

-- Backfill only creates derived protocols; old operational rows are untouched.
DO $$
DECLARE v_order public.tenant_orders;v_payment public.tenant_order_payments;v_event record;
BEGIN
 FOR v_order IN SELECT * FROM public.tenant_orders ORDER BY created_at,id LOOP
  SELECT created_at,actor_id,actor_name INTO v_event FROM public.tenant_order_events WHERE store_id=v_order.store_id AND order_id=v_order.id AND status IN ('confirmed','paid') ORDER BY created_at,id LIMIT 1;
  IF v_order.status IN ('confirmed','paid') OR FOUND THEN
   PERFORM store_payments_private.capture_operation(v_order.store_id,'sale',v_order.id,NULL,true,coalesce(v_event.created_at,v_order.created_at),coalesce(v_event.actor_id,v_order.created_by),coalesce(v_event.actor_name,v_order.seller_name));
   IF v_event.created_at IS NULL THEN
    UPDATE public.tenant_operation_tickets SET reason=reason||' Data de referência: criação do pedido; data original da operação não disponível.' WHERE store_id=v_order.store_id AND order_id=v_order.id AND kind='sale';
    UPDATE public.tenant_operation_ticket_events SET note=note||' Data de referência: criação do pedido; data original da operação não disponível.' WHERE store_id=v_order.store_id AND ticket_id IN(SELECT id FROM public.tenant_operation_tickets WHERE store_id=v_order.store_id AND order_id=v_order.id AND kind='sale') AND action='created';
   END IF;
  END IF;
  IF v_order.status='cancelled' THEN
   SELECT created_at,actor_id,actor_name INTO v_event FROM public.tenant_order_events WHERE store_id=v_order.store_id AND order_id=v_order.id AND status='cancelled' ORDER BY created_at DESC,id DESC LIMIT 1;
   PERFORM store_payments_private.capture_operation(v_order.store_id,'cancellation',v_order.id,NULL,true,coalesce(v_event.created_at,v_order.created_at),v_event.actor_id,coalesce(v_event.actor_name,'Registro anterior'));
   UPDATE public.tenant_operation_tickets SET reason='Registro anterior; motivo não informado.' WHERE store_id=v_order.store_id AND order_id=v_order.id AND kind='cancellation';
   IF v_event.created_at IS NULL THEN
    UPDATE public.tenant_operation_tickets SET reason=reason||' Data de referência: criação do pedido; data original da operação não disponível.' WHERE store_id=v_order.store_id AND order_id=v_order.id AND kind='cancellation';
    UPDATE public.tenant_operation_ticket_events SET note=note||' Data de referência: criação do pedido; data original da operação não disponível.' WHERE store_id=v_order.store_id AND ticket_id IN(SELECT id FROM public.tenant_operation_tickets WHERE store_id=v_order.store_id AND order_id=v_order.id AND kind='cancellation') AND action='created';
   END IF;
  END IF;
 END LOOP;
 FOR v_payment IN SELECT * FROM public.tenant_order_payments WHERE voided_at IS NOT NULL ORDER BY voided_at,id LOOP
  PERFORM store_payments_private.capture_operation(v_payment.store_id,'refund',v_payment.order_id,v_payment.id,true,v_payment.voided_at,v_payment.voided_by);
 END LOOP;
END $$;
NOTIFY pgrst,'reload schema';
COMMIT;
