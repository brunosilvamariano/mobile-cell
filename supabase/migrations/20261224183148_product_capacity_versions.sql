-- One product registration may contain several capacities. Keep the existing
-- per-version catalog rows and save the complete submitted batch atomically.
-- No table rewrite, stock adjustment or implicit removal of omitted versions.
BEGIN;

CREATE FUNCTION store_payments_private.save_product_versions(p_store_id uuid,p_products jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $product_versions$
DECLARE
 v_product jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre com seu acesso individual nesta loja.'; END IF;
 PERFORM public.require_store_admin(p_store_id,true);
 IF jsonb_typeof(p_products) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Informe as versões do produto.'; END IF;
 IF jsonb_array_length(p_products) NOT BETWEEN 1 AND 12 THEN RAISE EXCEPTION 'Escolha de 1 a 12 versões para salvar.'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_products) p(value)
  WHERE jsonb_typeof(value) IS DISTINCT FROM 'object'
  OR jsonb_typeof(value->'id') IS DISTINCT FROM 'string'
  OR length(trim(value->>'id'))=0) THEN
  RAISE EXCEPTION 'Confira a identificação de cada versão.';
 END IF;
 IF (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(p_products) p(value))<>jsonb_array_length(p_products) THEN
  RAISE EXCEPTION 'Cada versão deve ter uma identificação diferente.';
 END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_products) p(value)
  WHERE jsonb_typeof(value->'name') IS DISTINCT FROM 'string' OR length(trim(value->>'name'))=0) THEN
  RAISE EXCEPTION 'Informe o nome e a capacidade de cada versão.';
 END IF;
 IF (SELECT count(DISTINCT lower(trim(value->>'name'))) FROM jsonb_array_elements(p_products) p(value))<>jsonb_array_length(p_products) THEN
  RAISE EXCEPTION 'Escolha cada capacidade apenas uma vez.';
 END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_products) p(value)
  WHERE value ? 'store_id' AND value->>'store_id' IS DISTINCT FROM p_store_id::text) THEN
  RAISE EXCEPTION 'Loja inválida no produto.';
 END IF;
 IF (SELECT count(DISTINCT value->>'category') FROM jsonb_array_elements(p_products) p(value))<>1
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_products) p(value)
   WHERE jsonb_typeof(value->'category') IS DISTINCT FROM 'string') THEN
  RAISE EXCEPTION 'As versões devem ter a mesma condição.';
 END IF;

 -- Every caller acquires the existing per-product locks in the same order.
 -- The underlying function rechecks membership after each lock, validates all
 -- product fields, preserves current stock and recomputes automatic card fees.
 -- Any exception rolls back every version in this RPC, including prior inserts.
 FOR v_product IN SELECT value FROM jsonb_array_elements(p_products) p(value) ORDER BY value->>'id' COLLATE "C" LOOP
  PERFORM store_payments_private.save_product(p_store_id,v_product);
 END LOOP;
END;
$product_versions$;
REVOKE ALL ON FUNCTION store_payments_private.save_product_versions(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION store_payments_private.save_product_versions(uuid,jsonb) TO authenticated;

CREATE FUNCTION public.tenant_save_product_versions(p_store_id uuid,p_products jsonb)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path='' AS $product_versions_rpc$
 SELECT store_payments_private.save_product_versions(p_store_id,p_products)
$product_versions_rpc$;
REVOKE ALL ON FUNCTION public.tenant_save_product_versions(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tenant_save_product_versions(uuid,jsonb) TO authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;
