-- Private merchant Pix configuration. No public storefront view exposes these fields.
BEGIN;
CREATE TABLE public.tenant_pix_settings (
 store_id uuid PRIMARY KEY REFERENCES public.stores(id),
 enabled boolean NOT NULL DEFAULT false,
 key_type text NOT NULL CHECK(key_type IN ('phone','email','cpf','cnpj','random')),
 key text NOT NULL CHECK(length(key)<=77),
 receiver_name text NOT NULL CHECK(length(receiver_name)<=25),
 receiver_city text NOT NULL CHECK(length(receiver_city)<=15),
 updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by uuid NOT NULL REFERENCES auth.users(id),
 CHECK(NOT enabled OR (length(key)>0 AND length(trim(receiver_name))>0 AND length(trim(receiver_city))>0))
);
ALTER TABLE public.tenant_pix_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tenant_pix_settings FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.tenant_pix_settings TO authenticated;
CREATE POLICY pix_store_read ON public.tenant_pix_settings FOR SELECT TO authenticated
 USING(auth.uid() IS NOT NULL AND public.store_role(store_id) IS NOT NULL);

CREATE FUNCTION store_payments_private.save_pix_settings(p_store_id uuid,p_config jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_enabled boolean; v_type text; v_key text; v_name text; v_city text;
BEGIN
 PERFORM public.require_store_admin(p_store_id,true);
 PERFORM pg_advisory_xact_lock(hashtextextended('pix_settings:'||p_store_id::text,0));
 PERFORM public.require_store_admin(p_store_id,true);
 IF auth.uid() IS NULL OR jsonb_typeof(p_config) IS DISTINCT FROM 'object' OR jsonb_typeof(p_config->'enabled') IS DISTINCT FROM 'boolean' THEN
  RAISE EXCEPTION 'Confira a configuração do Pix.';
 END IF;
 v_enabled:=(p_config->>'enabled')::boolean;
 v_type:=coalesce(p_config->>'key_type','phone');
 v_key:=trim(coalesce(p_config->>'key',''));
 v_name:=upper(trim(coalesce(p_config->>'receiver_name','')));
 v_city:=upper(trim(coalesce(p_config->>'receiver_city','')));
 IF v_type NOT IN ('phone','email','cpf','cnpj','random') THEN RAISE EXCEPTION 'Tipo de chave Pix inválido.'; END IF;
 IF v_type IN ('email','random') THEN v_key:=lower(v_key); END IF;
 IF v_type='cnpj' THEN v_key:=upper(v_key); END IF;
 IF v_enabled OR v_key<>'' THEN
  IF length(v_key) NOT BETWEEN 1 AND 77 OR length(v_name) NOT BETWEEN 1 AND 25 OR length(v_city) NOT BETWEEN 1 AND 15 OR v_name !~ '^[ -~]+$' OR v_city !~ '^[ -~]+$' THEN
   RAISE EXCEPTION 'Confira a chave, o nome do recebedor (até 25 caracteres) e a cidade (até 15).';
  END IF;
  IF (v_type='phone' AND v_key !~ '^\+[1-9][0-9]{7,14}$') OR
     (v_type='email' AND v_key !~ '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$') OR
     (v_type='cpf' AND v_key !~ '^[0-9]{11}$') OR
     (v_type='cnpj' AND v_key !~ '^[A-Z0-9]{12}[0-9]{2}$') OR
     (v_type='random' AND v_key !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$') THEN
   RAISE EXCEPTION 'A chave Pix não corresponde ao tipo escolhido.';
  END IF;
 ELSE
  v_key:=''; v_name:=''; v_city:='';
 END IF;
 INSERT INTO public.tenant_pix_settings(store_id,enabled,key_type,key,receiver_name,receiver_city,updated_at,updated_by)
 VALUES(p_store_id,v_enabled,v_type,v_key,v_name,v_city,now(),auth.uid())
 ON CONFLICT(store_id) DO UPDATE SET enabled=excluded.enabled,key_type=excluded.key_type,key=excluded.key,
 receiver_name=excluded.receiver_name,receiver_city=excluded.receiver_city,updated_at=now(),updated_by=auth.uid();
 PERFORM public.central_record_audit('save_pix_settings','store',p_store_id,p_store_id,jsonb_build_object('enabled',v_enabled,'key_type',v_type));
END $$;
REVOKE ALL ON FUNCTION store_payments_private.save_pix_settings(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION store_payments_private.save_pix_settings(uuid,jsonb) TO authenticated;
CREATE FUNCTION public.tenant_save_pix_settings(p_store_id uuid,p_config jsonb)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT store_payments_private.save_pix_settings(p_store_id,p_config)
$$;
REVOKE ALL ON FUNCTION public.tenant_save_pix_settings(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tenant_save_pix_settings(uuid,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
