-- Colors are preferences; stock remains attached to each existing capacity/size SKU.
BEGIN;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS colors text[];
CREATE OR REPLACE VIEW public.store_products AS
 SELECT id,name,category,photos,price,installment,months,warranty,description,colors
 FROM public.products WHERE active;
CREATE OR REPLACE FUNCTION public.save_product(p_product jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_colors text[];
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
 INSERT INTO public.products(id,name,category,description,photos,price,cost,installment,months,warranty,active,colors)
 VALUES(p_product->>'id',trim(p_product->>'name'),p_product->>'category',coalesce(p_product->>'description',''),
 array(SELECT jsonb_array_elements_text(p_product->'photos')),(p_product->>'price')::bigint,
 (p_product->>'cost')::bigint,(p_product->>'installment')::bigint,(p_product->>'months')::int,p_product->>'warranty',(p_product->>'active')::boolean,v_colors)
 ON CONFLICT(id) DO UPDATE SET name=excluded.name,category=excluded.category,description=excluded.description,
 photos=excluded.photos,price=excluded.price,cost=excluded.cost,installment=excluded.installment,months=excluded.months,warranty=excluded.warranty,active=excluded.active,
 colors=CASE WHEN p_product ? 'colors' THEN excluded.colors ELSE products.colors END;
END $$;
COMMIT;
