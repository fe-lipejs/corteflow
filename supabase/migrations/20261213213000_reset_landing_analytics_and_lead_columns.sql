-- 1. Zera TODOS os dados antigos de analytics da Landing Page / Marketing para começar limpo a partir de agora
DELETE FROM public.analytics_events
WHERE source = 'marketing'
   OR tenant_id IS NULL;

-- 2. Enriquece public.cliente_captacao com colunas estruturadas para leads vindos da nova Landing Page
ALTER TABLE public.cliente_captacao
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS segment_raw TEXT,
  ADD COLUMN IF NOT EXISTS utm_source TEXT,
  ADD COLUMN IF NOT EXISTS utm_medium TEXT,
  ADD COLUMN IF NOT EXISTS utm_campaign TEXT,
  ADD COLUMN IF NOT EXISTS referrer TEXT,
  ADD COLUMN IF NOT EXISTS source_type TEXT DEFAULT 'manual';

-- Garante que cliente_captacao esteja no Realtime para o Super Admin ver leads novos ao vivo
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'cliente_captacao'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.cliente_captacao;
  END IF;
END $$;

-- 3. Atualiza o RPC público submit_landing_preview_lead para gravar origem exata (Instagram, WhatsApp, etc.) e colunas estruturadas
DROP FUNCTION IF EXISTS public.submit_landing_preview_lead(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.submit_landing_preview_lead(
  p_segment TEXT,
  p_business_name TEXT,
  p_whatsapp TEXT,
  p_email TEXT DEFAULT NULL,
  p_utm_source TEXT DEFAULT NULL,
  p_utm_medium TEXT DEFAULT NULL,
  p_utm_campaign TEXT DEFAULT NULL,
  p_utm_content TEXT DEFAULT NULL,
  p_utm_term TEXT DEFAULT NULL,
  p_referrer TEXT DEFAULT NULL,
  p_page_url TEXT DEFAULT NULL,
  p_traffic_origin TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_business_name TEXT;
  v_segment TEXT;
  v_whatsapp_digits TEXT;
  v_email TEXT;
  v_business_type TEXT;
  v_origin TEXT;
  v_channel TEXT;
  v_notes TEXT;
  v_lead_id UUID;
BEGIN
  v_business_name := LEFT(TRIM(COALESCE(p_business_name, '')), 120);
  v_segment := LEFT(TRIM(COALESCE(p_segment, 'Outro')), 80);
  v_whatsapp_digits := REGEXP_REPLACE(COALESCE(p_whatsapp, ''), '[^0-9]', '', 'g');
  v_email := NULLIF(LEFT(TRIM(COALESCE(p_email, '')), 160), '');
  v_origin := NULLIF(LEFT(TRIM(COALESCE(p_traffic_origin, '')), 60), '');

  IF LENGTH(v_business_name) < 2 THEN
    RAISE EXCEPTION 'Informe o nome do seu salão ou studio.';
  END IF;

  IF LENGTH(v_whatsapp_digits) < 10 OR LENGTH(v_whatsapp_digits) > 13 THEN
    RAISE EXCEPTION 'Confira o WhatsApp: precisa ter DDD + número.';
  END IF;

  IF LENGTH(v_whatsapp_digits) IN (10, 11) THEN
    v_whatsapp_digits := '55' || v_whatsapp_digits;
  END IF;

  v_business_type := CASE
    WHEN LOWER(v_segment) LIKE '%manicure%' OR LOWER(v_segment) LIKE '%nail%' THEN 'esmalteria'
    WHEN LOWER(v_segment) LIKE '%salão%' OR LOWER(v_segment) LIKE '%salao%' THEN 'salao'
    WHEN LOWER(v_segment) LIKE '%lash%' OR LOWER(v_segment) LIKE '%sobrancelha%' THEN 'estetica'
    WHEN LOWER(v_segment) LIKE '%barbearia%' THEN 'barbearia'
    ELSE 'salao'
  END;

  IF v_origin IS NOT NULL AND v_origin <> 'Direto' THEN
    v_channel := LEFT(v_origin || ' (Prévia Landing)', 80);
  ELSIF NULLIF(TRIM(COALESCE(p_utm_source, '')), '') IS NOT NULL THEN
    v_channel := LEFT('Anúncio (' || TRIM(p_utm_source) || ')', 80);
  ELSE
    v_channel := 'Landing Page (Prévia Grátis)';
  END IF;

  v_notes := 'Pedido de prévia gratuita pela Landing Page.'
    || E'\nSegmento escolhido: ' || v_segment
    || CASE WHEN v_origin IS NOT NULL THEN E'\nOrigem detectada: ' || v_origin ELSE '' END
    || CASE WHEN v_email IS NOT NULL THEN E'\nE-mail: ' || v_email ELSE '' END
    || CASE WHEN NULLIF(TRIM(COALESCE(p_utm_source, '')), '') IS NOT NULL THEN E'\nutm_source: ' || LEFT(TRIM(p_utm_source), 100) ELSE '' END
    || CASE WHEN NULLIF(TRIM(COALESCE(p_utm_medium, '')), '') IS NOT NULL THEN E'\nutm_medium: ' || LEFT(TRIM(p_utm_medium), 100) ELSE '' END
    || CASE WHEN NULLIF(TRIM(COALESCE(p_utm_campaign, '')), '') IS NOT NULL THEN E'\nutm_campaign: ' || LEFT(TRIM(p_utm_campaign), 120) ELSE '' END
    || CASE WHEN NULLIF(TRIM(COALESCE(p_utm_content, '')), '') IS NOT NULL THEN E'\nutm_content: ' || LEFT(TRIM(p_utm_content), 120) ELSE '' END
    || CASE WHEN NULLIF(TRIM(COALESCE(p_utm_term, '')), '') IS NOT NULL THEN E'\nutm_term: ' || LEFT(TRIM(p_utm_term), 120) ELSE '' END
    || CASE WHEN NULLIF(TRIM(COALESCE(p_referrer, '')), '') IS NOT NULL THEN E'\nReferrer: ' || LEFT(TRIM(p_referrer), 160) ELSE '' END
    || CASE WHEN NULLIF(TRIM(COALESCE(p_page_url, '')), '') IS NOT NULL THEN E'\nURL: ' || LEFT(TRIM(p_page_url), 240) ELSE '' END
    || E'\nConsentimento LGPD: Sim (autorizou contato para envio da prévia)';

  INSERT INTO public.cliente_captacao (
    business_name,
    contact_name,
    business_type,
    whatsapp,
    email,
    segment_raw,
    channel,
    utm_source,
    utm_medium,
    utm_campaign,
    referrer,
    source_type,
    score,
    stage,
    estimated_value,
    notes
  ) VALUES (
    v_business_name,
    NULL,
    v_business_type,
    v_whatsapp_digits,
    v_email,
    v_segment,
    v_channel,
    NULLIF(LEFT(TRIM(COALESCE(p_utm_source, '')), 100), ''),
    NULLIF(LEFT(TRIM(COALESCE(p_utm_medium, '')), 100), ''),
    NULLIF(LEFT(TRIM(COALESCE(p_utm_campaign, '')), 120), ''),
    NULLIF(LEFT(TRIM(COALESCE(p_referrer, '')), 160), ''),
    'landing_preview',
    95,
    'novo',
    17.90,
    v_notes
  )
  RETURNING id INTO v_lead_id;

  INSERT INTO public.admin_notifications (
    type,
    title,
    body,
    tenant_name,
    read,
    priority
  ) VALUES (
    'new_lead',
    'Nova prévia solicitada: ' || v_business_name,
    v_segment || ' · WhatsApp: ' || v_whatsapp_digits
      || CASE WHEN v_origin IS NOT NULL THEN ' · Origem: ' || v_origin ELSE '' END
      || CASE WHEN v_email IS NOT NULL THEN ' · ' || v_email ELSE '' END
      || CASE WHEN NULLIF(TRIM(COALESCE(p_utm_campaign, '')), '') IS NOT NULL THEN ' · Campanha: ' || LEFT(TRIM(p_utm_campaign), 80) ELSE '' END,
    v_business_name,
    false,
    'high'
  );

  RETURN jsonb_build_object(
    'ok', true,
    'lead_id', v_lead_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_landing_preview_lead(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_landing_preview_lead(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

-- 4. RPC restrito ao Super Admin para zerar os dados de analytics da Landing Page a qualquer momento
CREATE OR REPLACE FUNCTION public.reset_marketing_analytics()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted INTEGER := 0;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'super_admin'
  ) THEN
    RAISE EXCEPTION 'Acesso negado: apenas Super Admin pode zerar o analytics.';
  END IF;

  DELETE FROM public.analytics_events
  WHERE source = 'marketing'
     OR tenant_id IS NULL;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  RETURN jsonb_build_object(
    'ok', true,
    'deleted_count', v_deleted
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reset_marketing_analytics() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reset_marketing_analytics() TO authenticated;
