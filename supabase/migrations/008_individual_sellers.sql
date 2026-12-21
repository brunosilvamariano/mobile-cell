-- Individual seller access, private customer records and immutable attribution.
BEGIN;
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS display_name text CHECK (length(display_name) BETWEEN 2 AND 80);
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS seller_name text;
UPDATE public.orders o SET seller_name=coalesce(m.display_name,split_part(m.email,'@',1)) FROM public.members m WHERE m.user_id=o.created_by AND o.seller_name IS NULL;

DROP POLICY IF EXISTS member_read ON public.members;
CREATE POLICY member_read ON public.members FOR SELECT TO authenticated USING(user_id=auth.uid() OR public.admin_role() IN ('superadmin','owner'));
DROP POLICY IF EXISTS product_read ON public.products;
CREATE POLICY product_read ON public.products FOR SELECT TO authenticated USING(public.admin_role() IN ('superadmin','owner'));
DROP POLICY IF EXISTS order_read ON public.orders;
CREATE POLICY order_read ON public.orders FOR SELECT TO authenticated USING(public.admin_role() IN ('superadmin','owner') OR (public.admin_role()='staff' AND created_by=auth.uid()));
DROP POLICY IF EXISTS item_read ON public.order_items;
CREATE POLICY item_read ON public.order_items FOR SELECT TO authenticated USING(public.admin_role() IN ('superadmin','owner'));
DROP POLICY IF EXISTS movement_read ON public.stock_movements;
CREATE POLICY movement_read ON public.stock_movements FOR SELECT TO authenticated USING(public.admin_role() IN ('superadmin','owner') OR (public.admin_role()='staff' AND created_by=auth.uid()));

CREATE OR REPLACE VIEW public.staff_products WITH (security_barrier=true) AS
 SELECT id,name,category,description,photos,price,0::bigint AS cost,installment,months,warranty,stock,active,colors,color_photos,battery_health FROM public.products WHERE public.admin_role() IS NOT NULL;
CREATE OR REPLACE VIEW public.staff_order_items WITH (security_barrier=true) AS
 SELECT i.id,i.order_id,i.product_id,i.name,i.quantity,i.unit_price,0::bigint AS unit_cost FROM public.order_items i JOIN public.orders o ON o.id=i.order_id WHERE public.admin_role() IS NOT NULL AND (public.admin_role() IN ('superadmin','owner') OR o.created_by=auth.uid());
REVOKE ALL ON public.staff_products,public.staff_order_items FROM public,anon;
GRANT SELECT ON public.staff_products,public.staff_order_items TO authenticated;

CREATE TABLE IF NOT EXISTS public.order_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES public.orders(id),
 actor_id uuid REFERENCES auth.users(id), actor_name text NOT NULL, previous_status text, status text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.order_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY event_read ON public.order_events FOR SELECT TO authenticated USING(EXISTS(SELECT 1 FROM public.orders o WHERE o.id=order_id));
REVOKE ALL ON public.order_events FROM public,anon,authenticated;
GRANT SELECT ON public.order_events TO authenticated;
CREATE INDEX IF NOT EXISTS order_events_order_idx ON public.order_events(order_id,created_at);
CREATE INDEX IF NOT EXISTS orders_seller_idx ON public.orders(created_by,created_at DESC);

CREATE OR REPLACE FUNCTION public.attribute_order() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  NEW.created_by:=auth.uid();
  SELECT coalesce(display_name,split_part(email,'@',1)) INTO NEW.seller_name FROM public.members WHERE user_id=auth.uid() AND active;
  IF NEW.seller_name IS NULL THEN RAISE EXCEPTION 'Entre com seu acesso individual para registrar a venda.'; END IF;
 ELSIF NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.seller_name IS DISTINCT FROM OLD.seller_name THEN
  RAISE EXCEPTION 'O responsável original do pedido não pode ser alterado.';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER order_attribution BEFORE INSERT OR UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.attribute_order();
CREATE OR REPLACE FUNCTION public.record_order_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_name text;
BEGIN
 IF TG_OP='UPDATE' THEN IF NEW.status=OLD.status THEN RETURN NEW; END IF; END IF;
 SELECT coalesce(display_name,split_part(email,'@',1)) INTO v_name FROM public.members WHERE user_id=auth.uid();
 INSERT INTO public.order_events(order_id,actor_id,actor_name,previous_status,status) VALUES(NEW.id,auth.uid(),coalesce(v_name,'Administração'),CASE WHEN TG_OP='UPDATE' THEN OLD.status ELSE NULL END,NEW.status);
 RETURN NEW;
END $$;
CREATE TRIGGER order_event_history AFTER INSERT OR UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.record_order_event();
REVOKE ALL ON FUNCTION public.attribute_order(),public.record_order_event() FROM public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.configure_member(p_email text,p_display_name text,p_role text,p_active boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_user uuid; v_role text; v_active boolean;
BEGIN
 PERFORM public.require_admin(true);
 IF p_role IS NULL OR p_role NOT IN ('staff','owner','superadmin') OR p_active IS NULL THEN RAISE EXCEPTION 'Confira o perfil e a situação do acesso.'; END IF;
 IF p_display_name IS NULL OR length(trim(p_display_name)) NOT BETWEEN 2 AND 80 THEN RAISE EXCEPTION 'Informe o nome do colaborador.'; END IF;
 SELECT id INTO v_user FROM auth.users WHERE lower(email)=lower(trim(p_email));
 IF v_user IS NULL THEN RAISE EXCEPTION 'Login ainda não criado. Solicite ao responsável pelo sistema o cadastro deste e-mail e tente novamente.'; END IF;
 SELECT role,active INTO v_role,v_active FROM public.members WHERE user_id=v_user;
 IF public.admin_role()='owner' AND (p_role<>'staff' OR coalesce(v_role,'staff')<>'staff') THEN RAISE EXCEPTION 'O proprietário pode gerenciar somente vendedores.'; END IF;
 IF v_user=auth.uid() AND (p_role IS DISTINCT FROM v_role OR p_active IS DISTINCT FROM v_active) THEN RAISE EXCEPTION 'Você não pode alterar seu próprio perfil ou acesso.'; END IF;
 INSERT INTO public.members(user_id,email,role,active,display_name) SELECT id,email,p_role,p_active,trim(p_display_name) FROM auth.users WHERE id=v_user
 ON CONFLICT(user_id) DO UPDATE SET role=excluded.role,active=excluded.active,display_name=excluded.display_name;
END $$;
REVOKE ALL ON FUNCTION public.configure_member(text,text,text,boolean) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.configure_member(text,text,text,boolean) TO authenticated;
create or replace function public.adjust_stock(p_product_id text,p_quantity integer,p_reason text) returns void language plpgsql security definer set search_path=public as $$
begin
 perform public.require_admin(true);
 if p_quantity=0 or length(trim(p_reason))<3 then raise exception 'Informe uma quantidade e um motivo válido.'; end if;
 update public.products set stock=stock+p_quantity where id=p_product_id and stock+p_quantity>=0;
 if not found then raise exception 'Produto inexistente ou estoque insuficiente.'; end if;
 insert into public.stock_movements(product_id,quantity,reason,created_by) values(p_product_id,p_quantity,trim(p_reason),auth.uid());
end $$;

create or replace function public.transition_order(p_id uuid,p_status text) returns void language plpgsql security definer set search_path=public as $$
declare v_order public.orders; v_item record;
begin
 perform public.require_admin();
 select * into v_order from public.orders where id=p_id for update;
 if public.admin_role()='staff' and v_order.created_by is distinct from auth.uid() then raise exception 'Você só pode alterar seus próprios pedidos.'; end if;
 if v_order.id is null then raise exception 'Pedido não encontrado.'; end if;
 if v_order.status=p_status then return; end if;
 if p_status='confirmed' and v_order.status='pending' then
 for v_item in select product_id,sum(quantity)::int as quantity from public.order_items where order_id=p_id group by product_id order by product_id loop
 update public.products set stock=stock-v_item.quantity where id=v_item.product_id and stock>=v_item.quantity;
 if not found then raise exception 'Estoque insuficiente. Confira os itens antes de confirmar.'; end if;
 insert into public.stock_movements(product_id,quantity,reason,order_id,created_by) values(v_item.product_id,-v_item.quantity,'Venda confirmada',p_id,auth.uid());
 end loop;
 elsif p_status='paid' and v_order.status='confirmed' then
 perform public.require_admin(true);
 insert into public.financial_entries(kind,amount,description,order_id,created_by) values('income',v_order.total,'Recebimento do pedido '||left(p_id::text,8),p_id,auth.uid());
 elsif p_status='cancelled' and v_order.status in ('pending','confirmed','paid') then
 if v_order.status='paid' then
 perform public.require_admin(true);
 insert into public.financial_entries(kind,amount,description,order_id,created_by) values('expense',v_order.total,'Estorno do pedido '||left(p_id::text,8),p_id,auth.uid());
 end if;
 if v_order.status in ('confirmed','paid') then
 for v_item in select product_id,sum(quantity)::int as quantity from public.order_items where order_id=p_id group by product_id order by product_id loop
 update public.products set stock=stock+v_item.quantity where id=v_item.product_id;
 insert into public.stock_movements(product_id,quantity,reason,order_id,created_by) values(v_item.product_id,v_item.quantity,'Cancelamento da venda',p_id,auth.uid());
 end loop;
 end if;
 else raise exception 'Esta mudança de situação não é permitida.'; end if;
 update public.orders set status=p_status where id=p_id;
end $$;


COMMIT;
