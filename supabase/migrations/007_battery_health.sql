-- Optional measured battery health for used devices. Existing values remain unknown.
BEGIN;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS battery_health smallint CHECK (battery_health BETWEEN 0 AND 100);
CREATE OR REPLACE VIEW public.store_products AS
 SELECT id,name,category,photos,price,installment,months,warranty,description,colors,color_photos,battery_health
 FROM public.products WHERE active;
CREATE OR REPLACE FUNCTION public.save_product(p_product jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_colors text[]; v_color_photos jsonb;
BEGIN
 PERFORM public.require_admin(true);
 IF jsonb_typeof(p_product) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Dados do produto inválidos.'; END IF;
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
 INSERT INTO public.products(id,name,category,description,photos,price,cost,installment,months,warranty,active,colors,color_photos,battery_health)
 VALUES(p_product->>'id',trim(p_product->>'name'),p_product->>'category',coalesce(p_product->>'description',''),
 array(SELECT jsonb_array_elements_text(p_product->'photos')),(p_product->>'price')::bigint,
 (p_product->>'cost')::bigint,(p_product->>'installment')::bigint,(p_product->>'months')::int,p_product->>'warranty',(p_product->>'active')::boolean,v_colors,v_color_photos,(p_product->>'battery_health')::smallint)
 ON CONFLICT(id) DO UPDATE SET name=excluded.name,category=excluded.category,description=excluded.description,
 photos=excluded.photos,price=excluded.price,cost=excluded.cost,installment=excluded.installment,months=excluded.months,warranty=excluded.warranty,active=excluded.active,
 colors=CASE WHEN p_product ? 'colors' THEN excluded.colors ELSE products.colors END,
 color_photos=CASE WHEN p_product ? 'color_photos' THEN excluded.color_photos ELSE products.color_photos END,
 battery_health=CASE WHEN p_product ? 'battery_health' THEN excluded.battery_health ELSE products.battery_health END;
END $$;
COMMIT;
