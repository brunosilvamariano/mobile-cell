-- Persist private product pricing preferences; existing products retain manual amounts.
BEGIN;
ALTER TABLE public.tenant_products
 ADD COLUMN card_fee_bps integer NOT NULL DEFAULT 0 CHECK(card_fee_bps BETWEEN 0 AND 9999),
 ADD COLUMN card_fee_payer text NOT NULL DEFAULT 'store' CHECK(card_fee_payer IN ('customer','store')),
 ADD COLUMN installment_mode text NOT NULL DEFAULT 'manual' CHECK(installment_mode IN ('automatic','manual'));

-- The pre-existing private schema is outside the Data API's exposed schemas.
CREATE FUNCTION store_payments_private.save_product(p_store_id uuid,p_product jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $product_pricing$
DECLARE
 v_colors text[];
 v_color_photos jsonb;
 v_existing public.tenant_products;
 v_id text;
 v_fee integer := 0;
 v_payer text := 'store';
 v_mode text := 'manual';
 v_price bigint;
 v_months integer;
 v_installment bigint;
 v_target numeric;
 v_total bigint;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre com seu acesso individual nesta loja.'; END IF;
 PERFORM public.require_store_admin(p_store_id,true);
 IF p_product ? 'store_id' AND p_product->>'store_id' IS DISTINCT FROM p_store_id::text THEN RAISE EXCEPTION 'Loja inválida no produto.'; END IF;
 IF jsonb_typeof(p_product) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Dados do produto inválidos.'; END IF;
 v_id := p_product->>'id';
 IF v_id IS NULL OR length(trim(v_id))=0 THEN RAISE EXCEPTION 'Informe a identificação do produto.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('product_pricing:'||p_store_id::text||':'||v_id,0));
 PERFORM public.require_store_admin(p_store_id,true);
 SELECT * INTO v_existing FROM public.tenant_products WHERE id=v_id FOR UPDATE;
 PERFORM public.require_store_admin(p_store_id,true);
 IF v_existing.id IS NOT NULL AND v_existing.store_id IS DISTINCT FROM p_store_id THEN RAISE EXCEPTION 'Produto pertence a outra loja.'; END IF;
 v_fee := coalesce(v_existing.card_fee_bps,0);
 v_payer := coalesce(v_existing.card_fee_payer,'store');
 v_mode := coalesce(v_existing.installment_mode,'manual');
 IF p_product ? 'card_fee_bps' THEN
  IF jsonb_typeof(p_product->'card_fee_bps') IS DISTINCT FROM 'number' OR (p_product->>'card_fee_bps') !~ '^(0|[1-9][0-9]{0,3})$' THEN RAISE EXCEPTION 'Informe uma taxa válida entre 0 e 99,99%%.'; END IF;
  v_fee := (p_product->>'card_fee_bps')::integer;
 END IF;
 IF p_product ? 'card_fee_payer' THEN
  IF jsonb_typeof(p_product->'card_fee_payer') IS DISTINCT FROM 'string' OR p_product->>'card_fee_payer' NOT IN ('customer','store') THEN RAISE EXCEPTION 'Escolha quem absorve a taxa: cliente ou loja.'; END IF;
  v_payer := p_product->>'card_fee_payer';
 END IF;
 IF p_product ? 'installment_mode' THEN
  IF jsonb_typeof(p_product->'installment_mode') IS DISTINCT FROM 'string' OR p_product->>'installment_mode' NOT IN ('automatic','manual') THEN RAISE EXCEPTION 'Escolha o cálculo automático ou manual.'; END IF;
  v_mode := p_product->>'installment_mode';
 END IF;
 v_price := (p_product->>'price')::bigint;
 v_months := (p_product->>'months')::integer;
 v_installment := (p_product->>'installment')::bigint;
 IF v_mode='automatic' THEN
  IF v_months IS NULL OR v_months NOT BETWEEN 1 AND 48 THEN RAISE EXCEPTION 'Informe de 1 a 48 parcelas inteiras.'; END IF;
  IF v_price IS NULL THEN
   v_installment := NULL;
  ELSE
   IF v_price NOT BETWEEN 1 AND 9000000000000 THEN RAISE EXCEPTION 'Confira o preço para calcular a parcela.'; END IF;
   IF v_price<v_months THEN RAISE EXCEPTION 'O preço precisa permitir ao menos R$ 0,01 em cada parcela.'; END IF;
   v_target := CASE WHEN v_payer='customer' THEN ceil(v_price::numeric*10000/(10000-v_fee)) ELSE v_price END;
   IF v_target>9000000000000 THEN RAISE EXCEPTION 'O total parcelado é muito alto. Ajuste o preço, a taxa ou as parcelas.'; END IF;
   v_installment := ceil(v_target/v_months)::bigint;
   v_total := v_installment*v_months;
   IF v_total>9000000000000 THEN RAISE EXCEPTION 'O total parcelado é muito alto. Ajuste o preço, a taxa ou as parcelas.'; END IF;
  END IF;
 END IF;
 IF jsonb_typeof(p_product->'photos') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Adicione pelo menos uma foto.'; END IF;
 IF jsonb_array_length(p_product->'photos')<1 THEN RAISE EXCEPTION 'Adicione pelo menos uma foto.'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_product->'photos') AS photo(value) WHERE jsonb_typeof(value) IS DISTINCT FROM 'string' OR length(trim(value #>> '{}'))=0) THEN RAISE EXCEPTION 'Confira as fotos do produto.'; END IF;
 IF p_product ? 'colors' AND p_product->'colors' <> 'null'::jsonb THEN
  IF jsonb_typeof(p_product->'colors') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Informe uma lista de cores.'; END IF;
  IF jsonb_array_length(p_product->'colors')>24 THEN RAISE EXCEPTION 'Informe até 24 cores.'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_product->'colors') c(value) WHERE jsonb_typeof(value) IS DISTINCT FROM 'string' OR length(trim(value #>> '{}')) NOT BETWEEN 1 AND 60) THEN RAISE EXCEPTION 'Confira os nomes das cores.'; END IF;
  SELECT coalesce(array_agg(DISTINCT trim(value)), '{}'::text[]) INTO v_colors FROM jsonb_array_elements_text(p_product->'colors') c(value);
 END IF;
 IF p_product ? 'color_photos' AND p_product->'color_photos' <> 'null'::jsonb THEN
  IF jsonb_typeof(p_product->'color_photos') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Informe as fotos por cor.'; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(p_product->'color_photos'))>24 THEN RAISE EXCEPTION 'Informe até 24 fotos de cores.'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_each(p_product->'color_photos') c(key,value) WHERE length(trim(key)) NOT BETWEEN 1 AND 60 OR jsonb_typeof(value) IS DISTINCT FROM 'string' OR length(value #>> '{}')>2048 OR (value #>> '{}') !~ '^(https://|/products/)') THEN RAISE EXCEPTION 'Confira as URLs das fotos por cor.'; END IF;
  v_color_photos := p_product->'color_photos';
 END IF;
 IF p_product ? 'battery_health' AND p_product->'battery_health' <> 'null'::jsonb THEN
  IF jsonb_typeof(p_product->'battery_health') IS DISTINCT FROM 'number' OR (p_product->>'battery_health') !~ '^[0-9]{1,3}$' THEN RAISE EXCEPTION 'Informe a saúde da bateria como um percentual inteiro de 0 a 100.'; END IF;
  IF (p_product->>'battery_health')::int NOT BETWEEN 0 AND 100 THEN RAISE EXCEPTION 'A saúde da bateria deve estar entre 0 e 100%%.'; END IF;
 END IF;
 INSERT INTO public.tenant_products(store_id,id,name,category,description,photos,price,cost,installment,months,warranty,active,colors,color_photos,battery_health,card_fee_bps,card_fee_payer,installment_mode)
 VALUES(p_store_id,p_product->>'id',trim(p_product->>'name'),p_product->>'category',coalesce(p_product->>'description',''),
 array(SELECT jsonb_array_elements_text(p_product->'photos')),(p_product->>'price')::bigint,
 (p_product->>'cost')::bigint,v_installment,v_months,p_product->>'warranty',(p_product->>'active')::boolean,v_colors,v_color_photos,(p_product->>'battery_health')::smallint,v_fee,v_payer,v_mode)
 ON CONFLICT(id) DO UPDATE SET name=excluded.name,category=excluded.category,description=excluded.description,
 photos=excluded.photos,price=excluded.price,cost=excluded.cost,installment=excluded.installment,months=excluded.months,warranty=excluded.warranty,active=excluded.active,
 colors=CASE WHEN p_product ? 'colors' THEN excluded.colors ELSE tenant_products.colors END,
 color_photos=CASE WHEN p_product ? 'color_photos' THEN excluded.color_photos ELSE tenant_products.color_photos END,
 battery_health=CASE WHEN p_product ? 'battery_health' THEN excluded.battery_health ELSE tenant_products.battery_health END,
 card_fee_bps=excluded.card_fee_bps,card_fee_payer=excluded.card_fee_payer,installment_mode=excluded.installment_mode
 WHERE tenant_products.store_id=excluded.store_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Produto pertence a outra loja.'; END IF;
END;
$product_pricing$;
REVOKE ALL ON FUNCTION store_payments_private.save_product(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION store_payments_private.save_product(uuid,jsonb) TO authenticated;

-- Keep the established RPC name/signature, with the existing authentication scope.
CREATE OR REPLACE FUNCTION public.tenant_save_product(p_store_id uuid,p_product jsonb)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path='' AS $product_rpc$
 SELECT store_payments_private.save_product(p_store_id,p_product)
$product_rpc$;
REVOKE ALL ON FUNCTION public.tenant_save_product(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tenant_save_product(uuid,jsonb) TO authenticated;

-- Existing public/staff views retain their explicit projection: no fee metadata is added.
NOTIFY pgrst,'reload schema';
COMMIT;
