-- Additive payment plans. Legacy orders remain on their existing settlement path.
BEGIN;

ALTER TABLE public.tenant_orders
 ADD COLUMN payment_method text CHECK(payment_method IN ('cash','pix','debit','credit','store_credit')),
 ADD COLUMN payment_pricing text CHECK(payment_pricing IN ('cash','catalog_installment')),
 ADD COLUMN installment_count integer CHECK(installment_count BETWEEN 1 AND 48),
 ADD COLUMN down_payment bigint CHECK(down_payment>=0),
 ADD COLUMN cash_total bigint CHECK(cash_total>0),
 ADD COLUMN creation_request_id uuid;
CREATE UNIQUE INDEX order_creation_request_idx ON public.tenant_orders(store_id,created_by,creation_request_id) WHERE creation_request_id IS NOT NULL;

CREATE TABLE public.tenant_order_installments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 store_id uuid NOT NULL REFERENCES public.stores(id),
 order_id uuid NOT NULL,
 number integer NOT NULL CHECK(number BETWEEN 0 AND 48),
 amount bigint NOT NULL CHECK(amount>0 AND amount<=9000000000000),
 due_date date NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(store_id,id), UNIQUE(store_id,order_id,id), UNIQUE(store_id,order_id,number),
 FOREIGN KEY(store_id,order_id) REFERENCES public.tenant_orders(store_id,id)
);
CREATE INDEX order_installments_due_idx ON public.tenant_order_installments(store_id,due_date,order_id);

CREATE TABLE public.tenant_order_payments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 store_id uuid NOT NULL REFERENCES public.stores(id),
 order_id uuid NOT NULL,
 installment_id uuid NOT NULL,
 request_id uuid NOT NULL,
 amount bigint NOT NULL CHECK(amount>0),
 paid_on date NOT NULL,
 method text NOT NULL CHECK(method IN ('cash','pix','debit','credit')),
 received_by uuid NOT NULL REFERENCES auth.users(id),
 receiver_name text NOT NULL,
 receipt_number text NOT NULL UNIQUE,
 receipt jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 voided_at timestamptz,
 voided_by uuid REFERENCES auth.users(id),
 void_reason text,
 UNIQUE(store_id,id), UNIQUE(store_id,request_id),
 FOREIGN KEY(store_id,order_id) REFERENCES public.tenant_orders(store_id,id),
 FOREIGN KEY(store_id,order_id,installment_id) REFERENCES public.tenant_order_installments(store_id,order_id,id),
 CHECK((voided_at IS NULL AND voided_by IS NULL AND void_reason IS NULL) OR
       (voided_at IS NOT NULL AND voided_by IS NOT NULL AND length(trim(void_reason)) BETWEEN 5 AND 500))
);
CREATE UNIQUE INDEX order_installment_active_payment_idx ON public.tenant_order_payments(store_id,installment_id) WHERE voided_at IS NULL;
CREATE INDEX order_payments_order_idx ON public.tenant_order_payments(store_id,order_id,created_at);

ALTER TABLE public.tenant_financial_entries ADD COLUMN payment_id uuid;
ALTER TABLE public.tenant_financial_entries ADD FOREIGN KEY(store_id,payment_id) REFERENCES public.tenant_order_payments(store_id,id);
-- A payment and its reversal each produce one entry. The legacy unique rule is
-- retained for entries that are not linked to an individual payment.
ALTER TABLE public.tenant_financial_entries DROP CONSTRAINT financial_entries_order_id_kind_key;
CREATE UNIQUE INDEX financial_legacy_order_kind_idx ON public.tenant_financial_entries(order_id,kind) WHERE payment_id IS NULL;
CREATE UNIQUE INDEX financial_payment_kind_idx ON public.tenant_financial_entries(payment_id,kind) WHERE payment_id IS NOT NULL;

ALTER TABLE public.tenant_order_installments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_order_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tenant_order_installments,public.tenant_order_payments FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.tenant_order_installments,public.tenant_order_payments TO authenticated;
CREATE POLICY installments_order_read ON public.tenant_order_installments FOR SELECT TO authenticated
 USING(EXISTS(SELECT 1 FROM public.tenant_orders o WHERE o.store_id=tenant_order_installments.store_id AND o.id=tenant_order_installments.order_id));
CREATE POLICY payments_order_read ON public.tenant_order_payments FOR SELECT TO authenticated
 USING(EXISTS(SELECT 1 FROM public.tenant_orders o WHERE o.store_id=tenant_order_payments.store_id AND o.id=tenant_order_payments.order_id));

CREATE SCHEMA IF NOT EXISTS store_payments_private;
REVOKE ALL ON SCHEMA store_payments_private FROM PUBLIC,anon;
GRANT USAGE ON SCHEMA store_payments_private TO authenticated;

CREATE FUNCTION store_payments_private.create_order_v2(p_store_id uuid,p_customer text,p_contact text,p_notes text,p_items jsonb,p_payment jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 v_id uuid; v_method text; v_pricing text; v_count integer; v_down bigint;
 v_cash bigint; v_total bigint; v_balance bigint; v_first date; v_down_date date;
 v_n integer; v_amount bigint; v_due date; v_request uuid;
BEGIN
 PERFORM public.require_store_admin(p_store_id);
 IF auth.uid() IS NULL OR jsonb_typeof(p_payment) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Confira as condições de pagamento.'; END IF;
 IF p_payment ? 'request_id' THEN
  IF coalesce(p_payment->>'request_id','') !~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' THEN RAISE EXCEPTION 'Atualize o formulário para criar este pedido.'; END IF;
  v_request:=(p_payment->>'request_id')::uuid;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_store_id::text||':'||auth.uid()::text||':'||v_request::text,0));
  PERFORM public.require_store_admin(p_store_id);
  SELECT id INTO v_id FROM public.tenant_orders WHERE store_id=p_store_id AND created_by=auth.uid() AND creation_request_id=v_request;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
 END IF;
 IF p_customer IS NULL OR length(trim(p_customer)) NOT BETWEEN 2 AND 160 OR p_contact IS NULL OR length(trim(p_contact)) NOT BETWEEN 5 AND 60 OR length(coalesce(p_notes,''))>2000 THEN RAISE EXCEPTION 'Confira os dados do cliente e as observações.'; END IF;
 v_method:=p_payment->>'method'; v_pricing:=coalesce(p_payment->>'pricing','cash');
 IF v_method IS NULL OR v_method NOT IN ('cash','pix','debit','credit','store_credit') OR v_pricing NOT IN ('cash','catalog_installment') THEN RAISE EXCEPTION 'Forma de pagamento inválida.'; END IF;
 IF coalesce(p_payment->>'installment_count','1') !~ '^[0-9]{1,2}$' OR coalesce(p_payment->>'down_payment','0') !~ '^[0-9]{1,13}$' THEN RAISE EXCEPTION 'Confira a entrada e a quantidade de parcelas.'; END IF;
 v_count:=coalesce(p_payment->>'installment_count','1')::integer;
 v_down:=coalesce(p_payment->>'down_payment','0')::bigint;
 IF v_count NOT BETWEEN 1 AND 48 OR (v_method IN ('cash','pix','debit') AND (v_count<>1 OR v_down>0)) OR (v_pricing='catalog_installment' AND v_method NOT IN ('credit','store_credit')) THEN RAISE EXCEPTION 'Parcelamento incompatível com a forma de pagamento.'; END IF;
 IF coalesce(p_payment->>'first_due_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'Informe o primeiro vencimento.'; END IF;
 v_first:=(p_payment->>'first_due_date')::date;
 IF v_first NOT BETWEEN current_date-366 AND current_date+3660 THEN RAISE EXCEPTION 'Confira o primeiro vencimento.'; END IF;
 IF p_payment ? 'down_payment_due_date' THEN
  IF coalesce(p_payment->>'down_payment_due_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'Confira o vencimento da entrada.'; END IF;
  v_down_date:=(p_payment->>'down_payment_due_date')::date;
 ELSE v_down_date:=current_date;
 END IF;
 IF v_down_date NOT BETWEEN current_date-366 AND current_date+3660 THEN RAISE EXCEPTION 'Confira o vencimento da entrada.'; END IF;
 -- The existing function validates all products, quantities and store ownership.
 v_id:=public.tenant_create_order(p_store_id,p_customer,p_contact,p_notes,p_items);
 SELECT sum(unit_price*quantity) INTO v_cash FROM public.tenant_order_items WHERE store_id=p_store_id AND order_id=v_id;
 IF v_pricing='catalog_installment' THEN
  UPDATE public.tenant_order_items i SET unit_price=coalesce(p.installment*p.months,p.price)
  FROM public.tenant_products p WHERE i.store_id=p_store_id AND i.order_id=v_id AND p.store_id=i.store_id AND p.id=i.product_id;
 END IF;
 SELECT sum(unit_price*quantity) INTO v_total FROM public.tenant_order_items WHERE store_id=p_store_id AND order_id=v_id;
 IF v_total IS NULL OR v_total NOT BETWEEN 1 AND 9000000000000 OR v_down>=v_total THEN RAISE EXCEPTION 'A entrada deve ser menor que o total do pedido.'; END IF;
 v_balance:=v_total-v_down;
 IF v_method='store_credit' AND v_balance>0 AND v_balance<v_count THEN RAISE EXCEPTION 'Valor insuficiente para a quantidade de parcelas.'; END IF;
 IF v_balance=0 AND v_count<>1 THEN RAISE EXCEPTION 'Uma entrada integral não tem parcelas restantes.'; END IF;
 UPDATE public.tenant_orders SET total=v_total,cash_total=v_cash,payment_method=v_method,payment_pricing=v_pricing,installment_count=v_count,down_payment=v_down,creation_request_id=v_request WHERE store_id=p_store_id AND id=v_id;
 IF v_down>0 THEN INSERT INTO public.tenant_order_installments(store_id,order_id,number,amount,due_date) VALUES(p_store_id,v_id,0,v_down,v_down_date); END IF;
 IF v_balance>0 THEN
  IF v_method='store_credit' THEN
   FOR v_n IN 1..v_count LOOP
    -- Spread remainder cents over the first installments, matching the UI.
    v_amount:=v_balance/v_count+CASE WHEN v_n<=v_balance%v_count THEN 1 ELSE 0 END;
    v_due:=(v_first + make_interval(months=>v_n-1))::date;
    INSERT INTO public.tenant_order_installments(store_id,order_id,number,amount,due_date) VALUES(p_store_id,v_id,v_n,v_amount,v_due);
   END LOOP;
  ELSE
   -- Physical card-machine installments are between customer and issuer. The
   -- store records one card transaction, never monthly customer debt here.
   INSERT INTO public.tenant_order_installments(store_id,order_id,number,amount,due_date) VALUES(p_store_id,v_id,1,v_balance,v_first);
  END IF;
 END IF;
 RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION store_payments_private.create_order_v2(uuid,text,text,text,jsonb,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION store_payments_private.create_order_v2(uuid,text,text,text,jsonb,jsonb) TO authenticated;
CREATE FUNCTION public.tenant_create_order_v2(p_store_id uuid,p_customer text,p_contact text,p_notes text,p_items jsonb,p_payment jsonb)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT store_payments_private.create_order_v2(p_store_id,p_customer,p_contact,p_notes,p_items,p_payment)
$$;
REVOKE ALL ON FUNCTION public.tenant_create_order_v2(uuid,text,text,text,jsonb,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tenant_create_order_v2(uuid,text,text,text,jsonb,jsonb) TO authenticated;

CREATE FUNCTION store_payments_private.receive_installment(p_store_id uuid,p_installment_id uuid,p_paid_on date,p_method text,p_request_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 v_order public.tenant_orders; v_installment public.tenant_order_installments; v_existing public.tenant_order_payments;
 v_id uuid:=gen_random_uuid(); v_receiver text; v_number text; v_paid bigint; v_receipt jsonb;
 v_order_id uuid; v_store jsonb; v_items jsonb;
BEGIN
 PERFORM public.require_store_admin(p_store_id);
 IF auth.uid() IS NULL OR p_request_id IS NULL OR p_paid_on IS NULL OR p_paid_on NOT BETWEEN current_date-366 AND current_date OR p_method IS NULL OR p_method NOT IN ('cash','pix','debit','credit') THEN RAISE EXCEPTION 'Confira a data e a forma do recebimento.'; END IF;
 SELECT order_id INTO v_order_id FROM public.tenant_order_installments WHERE store_id=p_store_id AND id=p_installment_id;
 IF v_order_id IS NULL THEN RAISE EXCEPTION 'Parcela não encontrada nesta loja.'; END IF;
 -- All financial actions for an order take the same lock, avoiding duplicate
 -- settlement, cancellation races and deadlocks across different installments.
 SELECT * INTO v_order FROM public.tenant_orders WHERE store_id=p_store_id AND id=v_order_id FOR UPDATE;
 PERFORM public.require_store_admin(p_store_id);
 IF public.store_role(p_store_id)='staff' AND v_order.created_by IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Você só pode receber seus próprios pedidos.'; END IF;
 SELECT * INTO v_installment FROM public.tenant_order_installments WHERE store_id=p_store_id AND id=p_installment_id FOR UPDATE;
 SELECT * INTO v_existing FROM public.tenant_order_payments WHERE store_id=p_store_id AND request_id=p_request_id;
 IF FOUND THEN
  IF v_existing.installment_id<>p_installment_id OR v_existing.paid_on<>p_paid_on OR v_existing.method<>p_method OR v_existing.received_by<>auth.uid() THEN RAISE EXCEPTION 'Esta confirmação já foi utilizada em outro recebimento.'; END IF;
  RETURN v_existing.id;
 END IF;
 IF v_order.payment_method IS NULL OR v_order.status NOT IN ('confirmed','paid') THEN RAISE EXCEPTION 'Confirme o pedido e o estoque antes de registrar o recebimento.'; END IF;
 IF EXISTS(SELECT 1 FROM public.tenant_order_payments WHERE store_id=p_store_id AND installment_id=p_installment_id AND voided_at IS NULL) THEN RAISE EXCEPTION 'Esta parcela já foi recebida. Atualize o pedido.'; END IF;
 IF v_installment.number>0 AND v_order.payment_method<>'store_credit' AND p_method<>v_order.payment_method THEN RAISE EXCEPTION 'A forma recebida deve corresponder ao pagamento combinado.'; END IF;
 SELECT coalesce(display_name,split_part(email,'@',1)) INTO v_receiver FROM public.store_memberships WHERE store_id=p_store_id AND user_id=auth.uid() AND active;
 v_number:='REC-'||upper(replace(v_id::text,'-',''));
 SELECT coalesce(sum(amount),0)+v_installment.amount INTO v_paid FROM public.tenant_order_payments WHERE store_id=p_store_id AND order_id=v_order.id AND voided_at IS NULL;
 SELECT jsonb_build_object('name',CASE WHEN s.id=public.legacy_store_id() AND b.display_name='ZenatoCell' THEN s.name ELSE coalesce(b.display_name,s.name) END,'logo_path',CASE WHEN s.id=public.legacy_store_id() AND b.display_name='ZenatoCell' THEN NULL ELSE b.logo_path END,'phone',coalesce(b.phone,''),'email',coalesce(b.email,''),'address',coalesce(b.address,''),'city',coalesce(b.city,''))
 INTO v_store FROM public.stores s LEFT JOIN public.tenant_store_branding b ON b.store_id=s.id WHERE s.id=p_store_id;
 SELECT coalesce(jsonb_agg(jsonb_build_object('name',name,'quantity',quantity,'unit_price',unit_price) ORDER BY id),'[]'::jsonb) INTO v_items FROM public.tenant_order_items WHERE store_id=p_store_id AND order_id=v_order.id;
 v_receipt:=jsonb_build_object('version',1,'receipt_number',v_number,'issued_at',now(),'store',v_store,
  'order',jsonb_build_object('id',v_order.id,'customer',v_order.customer,'contact',v_order.contact,'seller_name',v_order.seller_name,'created_at',v_order.created_at,'total',v_order.total,'cash_total',v_order.cash_total,'payment_method',v_order.payment_method,'installment_count',v_order.installment_count,'down_payment',v_order.down_payment),
  'items',v_items,'payment',jsonb_build_object('id',v_id,'amount',v_installment.amount,'paid_on',p_paid_on,'method',p_method,'receiver_name',v_receiver,'installment_number',v_installment.number,'due_date',v_installment.due_date),
  'paid_total',v_paid,'balance',v_order.total-v_paid,'message','Obrigado por nos escolher!');
 INSERT INTO public.tenant_order_payments(id,store_id,order_id,installment_id,request_id,amount,paid_on,method,received_by,receiver_name,receipt_number,receipt)
 VALUES(v_id,p_store_id,v_order.id,v_installment.id,p_request_id,v_installment.amount,p_paid_on,p_method,auth.uid(),v_receiver,v_number,v_receipt);
 INSERT INTO public.tenant_financial_entries(store_id,kind,amount,description,occurred_on,order_id,created_by,payment_id)
 VALUES(p_store_id,'income',v_installment.amount,'Recebimento '||v_number,p_paid_on,v_order.id,auth.uid(),v_id);
 PERFORM public.central_record_audit('receive_installment','order_payment',v_id,p_store_id,jsonb_build_object('order_id',v_order.id,'installment_id',v_installment.id,'amount',v_installment.amount));
 IF v_paid=v_order.total THEN UPDATE public.tenant_orders SET status='paid' WHERE store_id=p_store_id AND id=v_order.id; END IF;
 RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION store_payments_private.receive_installment(uuid,uuid,date,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION store_payments_private.receive_installment(uuid,uuid,date,text,uuid) TO authenticated;
CREATE FUNCTION public.tenant_receive_installment(p_store_id uuid,p_installment_id uuid,p_paid_on date,p_method text,p_request_id uuid)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT store_payments_private.receive_installment(p_store_id,p_installment_id,p_paid_on,p_method,p_request_id)
$$;
REVOKE ALL ON FUNCTION public.tenant_receive_installment(uuid,uuid,date,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tenant_receive_installment(uuid,uuid,date,text,uuid) TO authenticated;

CREATE FUNCTION store_payments_private.void_order_payment(p_store_id uuid,p_payment_id uuid,p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_payment public.tenant_order_payments; v_order_id uuid; v_order public.tenant_orders;
BEGIN
 PERFORM public.require_store_admin(p_store_id,true);
 IF auth.uid() IS NULL OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'Informe o motivo do estorno, entre 5 e 500 caracteres.'; END IF;
 SELECT order_id INTO v_order_id FROM public.tenant_order_payments WHERE store_id=p_store_id AND id=p_payment_id;
 IF v_order_id IS NULL THEN RAISE EXCEPTION 'Recebimento não encontrado nesta loja.'; END IF;
 SELECT * INTO v_order FROM public.tenant_orders WHERE store_id=p_store_id AND id=v_order_id FOR UPDATE;
 PERFORM public.require_store_admin(p_store_id,true);
 SELECT * INTO v_payment FROM public.tenant_order_payments WHERE store_id=p_store_id AND id=p_payment_id FOR UPDATE;
 IF v_payment.voided_at IS NOT NULL THEN RETURN; END IF;
 UPDATE public.tenant_order_payments SET voided_at=now(),voided_by=auth.uid(),void_reason=trim(p_reason) WHERE store_id=p_store_id AND id=p_payment_id;
 INSERT INTO public.tenant_financial_entries(store_id,kind,amount,description,occurred_on,order_id,created_by,payment_id)
 VALUES(p_store_id,'expense',v_payment.amount,'Estorno '||v_payment.receipt_number,current_date,v_order.id,auth.uid(),v_payment.id);
 IF v_order.status='paid' THEN UPDATE public.tenant_orders SET status='confirmed' WHERE store_id=p_store_id AND id=v_order.id; END IF;
 PERFORM public.central_record_audit('void_payment','order_payment',v_payment.id,p_store_id,jsonb_build_object('order_id',v_order.id,'reason',trim(p_reason),'amount',v_payment.amount));
END $$;
REVOKE ALL ON FUNCTION store_payments_private.void_order_payment(uuid,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION store_payments_private.void_order_payment(uuid,uuid,text) TO authenticated;
CREATE FUNCTION public.tenant_void_order_payment(p_store_id uuid,p_payment_id uuid,p_reason text)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT store_payments_private.void_order_payment(p_store_id,p_payment_id,p_reason)
$$;
REVOKE ALL ON FUNCTION public.tenant_void_order_payment(uuid,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tenant_void_order_payment(uuid,uuid,text) TO authenticated;

-- Keep the old API's stock behavior and legacy income/expense path intact.
CREATE OR REPLACE FUNCTION public.tenant_transition_order(p_store_id uuid,p_id uuid,p_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_order public.tenant_orders; v_item record;
BEGIN
 PERFORM public.require_store_admin(p_store_id);
 SELECT * INTO v_order FROM public.tenant_orders WHERE store_id=p_store_id AND id=p_id FOR UPDATE;
 PERFORM public.require_store_admin(p_store_id);
 IF v_order.id IS NULL THEN RAISE EXCEPTION 'Pedido não encontrado.'; END IF;
 IF public.store_role(p_store_id)='staff' AND v_order.created_by IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Você só pode alterar seus próprios pedidos.'; END IF;
 IF v_order.status=p_status THEN RETURN; END IF;
 IF v_order.payment_method IS NOT NULL THEN
  IF p_status='paid' THEN RAISE EXCEPTION 'Registre cada recebimento nas parcelas deste pedido.'; END IF;
  IF p_status='cancelled' AND EXISTS(SELECT 1 FROM public.tenant_order_payments WHERE store_id=p_store_id AND order_id=p_id AND voided_at IS NULL) THEN RAISE EXCEPTION 'Estorne os recebimentos com o gestor antes de cancelar o pedido.'; END IF;
 END IF;
 IF p_status='confirmed' AND v_order.status='pending' THEN
  FOR v_item IN SELECT product_id,sum(quantity)::integer AS quantity FROM public.tenant_order_items WHERE store_id=p_store_id AND order_id=p_id GROUP BY product_id ORDER BY product_id LOOP
   UPDATE public.tenant_products SET stock=stock-v_item.quantity WHERE store_id=p_store_id AND id=v_item.product_id AND stock>=v_item.quantity;
   IF NOT FOUND THEN RAISE EXCEPTION 'Estoque insuficiente. Confira os itens antes de confirmar.'; END IF;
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
   FOR v_item IN SELECT product_id,sum(quantity)::integer AS quantity FROM public.tenant_order_items WHERE store_id=p_store_id AND order_id=p_id GROUP BY product_id ORDER BY product_id LOOP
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

-- Only changed presentation fields are checked, preserving existing records.
CREATE FUNCTION store_payments_private.product_presentation_limits() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='INSERT' OR NEW.name IS DISTINCT FROM OLD.name THEN
  IF length(trim(NEW.name)) NOT BETWEEN 1 AND 80 OR length(trim(split_part(NEW.name,' · ',1)))>60 THEN RAISE EXCEPTION 'Use até 60 caracteres no modelo e 80 no nome com a capacidade.'; END IF;
 END IF;
 IF TG_OP='INSERT' OR NEW.warranty IS DISTINCT FROM OLD.warranty THEN
  IF length(trim(coalesce(NEW.warranty,'')))>80 THEN RAISE EXCEPTION 'Use até 80 caracteres na garantia.'; END IF;
 END IF;
 IF TG_OP='INSERT' OR NEW.description IS DISTINCT FROM OLD.description THEN
  IF length(coalesce(NEW.description,''))>1200 THEN RAISE EXCEPTION 'Use até 1200 caracteres na descrição.'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION store_payments_private.product_presentation_limits() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER product_presentation_limits BEFORE INSERT OR UPDATE ON public.tenant_products FOR EACH ROW EXECUTE FUNCTION store_payments_private.product_presentation_limits();

NOTIFY pgrst,'reload schema';
COMMIT;
