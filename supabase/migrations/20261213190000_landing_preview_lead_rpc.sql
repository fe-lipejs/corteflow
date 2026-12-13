-- RPC público seguro para receber pedidos de prévia gratuita da Landing Page
-- Insere o lead em public.cliente_captacao (visível no Super Admin -> Captação & CRM)
-- e cria notificação imediata em public.admin_notifications, sem expor SELECT/UPDATE a anônimos.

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
  p_page_url TEXT DEFAULT NULL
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
  v_channel TEXT;
  v_notes TEXT;
  v_lead_id UUID;
BEGIN
  v_business_name := LEFT(TRIM(COALESCE(p_business_name, '')), 120);
  v_segment := LEFT(TRIM(COALESCE(p_segment, 'Outro')), 80);
  v_whatsapp_digits := REGEXP_REPLACE(COALESCE(p_whatsapp, ''), '[^0-9]', '', 'g');
  v_email := NULLIF(LEFT(TRIM(COALESCE(p_email, '')), 160), '');

  IF LENGTH(v_business_name) < 2 THEN
    RAISE EXCEPTION 'Informe o nome do seu salão ou studio.';
  END IF;

  IF LENGTH(v_whatsapp_digits) < 10 OR LENGTH(v_whatsapp_digits) > 13 THEN
    RAISE EXCEPTION 'Confira o WhatsApp: precisa ter DDD + número.';
  END IF;

  -- Normaliza com DDI 55 quando informado apenas DDD + número (10 ou 11 dígitos)
  IF LENGTH(v_whatsapp_digits) IN (10, 11) THEN
    v_whatsapp_digits := '55' || v_whatsapp_digits;
  END IF;

  -- Mapeia segmento amigável para business_type compatível com o CRM
  v_business_type := CASE
    WHEN LOWER(v_segment) LIKE '%manicure%' OR LOWER(v_segment) LIKE '%nail%' THEN 'esmalteria'
    WHEN LOWER(v_segment) LIKE '%salão%' OR LOWER(v_segment) LIKE '%salao%' THEN 'salao'
    WHEN LOWER(v_segment) LIKE '%lash%' OR LOWER(v_segment) LIKE '%sobrancelha%' THEN 'estetica'
    WHEN LOWER(v_segment) LIKE '%barbearia%' THEN 'barbearia'
    ELSE 'salao'
  END;

  v_channel := CASE
    WHEN NULLIF(TRIM(COALESCE(p_utm_source, '')), '') IS NOT NULL THEN
      LEFT('Anúncio (' || TRIM(p_utm_source) || ')', 80)
    ELSE
      'Landing Page (Prévia Grátis)'
  END;

  v_notes := 'Pedido de prévia gratuita pela Landing Page.'
    || E'\nSegmento escolhido: ' || v_segment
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
    channel,
    score,
    stage,
    estimated_value,
    notes
  ) VALUES (
    v_business_name,
    NULL,
    v_business_type,
    v_whatsapp_digits,
    v_channel,
    90,
    'novo',
    17.90,
    v_notes
  )
  RETURNING id INTO v_lead_id;

  -- Cria alerta imediato no painel do Super Admin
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

REVOKE ALL ON FUNCTION public.submit_landing_preview_lead(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_landing_preview_lead(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
