-- ============================================================================
-- Migration: Multi-Service Bookings (Agendamento com Múltiplos Serviços)
-- ============================================================================
-- Aditiva, 100% retrocompatível com agendamentos individuais e antigos.
-- Rollback seguro:
--   1) Desativação imediata: UPDATE public.tenant_settings SET allow_multiple_services = false;
--   2) Reversão estrutural: DROP TABLE IF EXISTS public.booking_services;
--      ALTER TABLE public.tenant_settings DROP COLUMN IF EXISTS allow_multiple_services;
--      DROP INDEX IF EXISTS idx_bookings_tenant_idempotency_key;
--      ALTER TABLE public.bookings DROP COLUMN IF EXISTS idempotency_key;
-- ============================================================================

BEGIN;

-- 1. Feature flag por estabelecimento (desabilitada por padrão)
ALTER TABLE public.tenant_settings
  ADD COLUMN IF NOT EXISTS allow_multiple_services boolean NOT NULL DEFAULT false;

-- 2. Chave de idempotência opcional em bookings (previne duplicidade em cliques/retries)
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS idempotency_key text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_bookings_tenant_idempotency_key
  ON public.bookings (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 3. Tabela normalizada de itens de serviço por agendamento (1 booking -> N serviços sequenciais)
CREATE TABLE IF NOT EXISTS public.booking_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  service_id uuid NOT NULL REFERENCES public.services(id) ON DELETE RESTRICT,
  service_name text NOT NULL,
  price numeric NOT NULL DEFAULT 0,
  home_price_extra numeric NOT NULL DEFAULT 0,
  duration_minutes integer NOT NULL DEFAULT 30,
  buffer_minutes integer NOT NULL DEFAULT 0,
  sort_order integer NOT NULL DEFAULT 0,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_booking_services_booking_order
  ON public.booking_services (booking_id, sort_order);

CREATE INDEX IF NOT EXISTS idx_booking_services_tenant_booking
  ON public.booking_services (tenant_id, booking_id);

ALTER TABLE public.booking_services ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Tenant isolation for booking_services" ON public.booking_services;
CREATE POLICY "Tenant isolation for booking_services"
  ON public.booking_services
  FOR ALL
  TO authenticated
  USING (
    tenant_id IN (
      SELECT p.tenant_id
      FROM public.profiles p
      WHERE p.id = auth.uid() AND p.tenant_id IS NOT NULL
    )
    OR EXISTS (
      SELECT 1
      FROM public.tenants t
      WHERE t.id = booking_services.tenant_id AND t.owner_user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'super_admin'
    )
  )
  WITH CHECK (
    tenant_id IN (
      SELECT p.tenant_id
      FROM public.profiles p
      WHERE p.id = auth.uid() AND p.tenant_id IS NOT NULL
    )
    OR EXISTS (
      SELECT 1
      FROM public.tenants t
      WHERE t.id = booking_services.tenant_id AND t.owner_user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'super_admin'
    )
  );

-- 4. Atualizar RPC get_public_booking_slots para retornar duration_minutes e buffer_minutes consolidados
DROP FUNCTION IF EXISTS public.get_public_booking_slots(uuid, timestamptz, timestamptz);

CREATE FUNCTION public.get_public_booking_slots(
  p_tenant_id uuid,
  p_start timestamptz,
  p_end timestamptz
)
RETURNS TABLE(
  id uuid,
  professional_id uuid,
  service_id uuid,
  scheduled_at timestamptz,
  status text,
  created_at timestamptz,
  duration_minutes integer,
  buffer_minutes integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT
    b.id,
    b.professional_id,
    b.service_id,
    b.scheduled_at,
    b.status,
    b.created_at,
    COALESCE(b.duration_minutes, s.duration_minutes, 30)::integer AS duration_minutes,
    COALESCE(b.buffer_minutes, s.buffer_minutes, 0)::integer AS buffer_minutes
  FROM public.bookings b
  LEFT JOIN public.services s ON s.id = b.service_id
  WHERE b.tenant_id = p_tenant_id
    AND b.status IN ('pending', 'confirmed', 'arrived', 'in_progress', 'completed')
    AND b.scheduled_at >= p_start
    AND b.scheduled_at <= p_end;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_booking_slots(uuid, timestamptz, timestamptz)
  TO anon, authenticated, service_role;

-- 5. Atualizar trigger de conflito para respeitar duração consolidada + lock transacional contra concorrência
CREATE OR REPLACE FUNCTION public.check_booking_conflict()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_overlapping_count INTEGER;
  v_service_duration INTEGER;
  v_service_buffer INTEGER;
  v_new_total_min INTEGER;
  v_new_end TIMESTAMP WITH TIME ZONE;
BEGIN
  IF NEW.status NOT IN ('pending', 'confirmed', 'arrived', 'in_progress', 'completed') THEN
    RETURN NEW;
  END IF;

  IF NEW.professional_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Serializa reservas concorrentes para o mesmo profissional dentro do tenant
  PERFORM pg_advisory_xact_lock(
    hashtext(NEW.tenant_id::text || ':' || NEW.professional_id::text)
  );

  -- Fallback caso duration_minutes não tenha sido informado explicitamente
  SELECT duration_minutes, buffer_minutes INTO v_service_duration, v_service_buffer
  FROM public.services
  WHERE id = NEW.service_id;

  v_new_total_min :=
    COALESCE(NEW.duration_minutes, v_service_duration, 30) +
    COALESCE(NEW.buffer_minutes, v_service_buffer, 0);

  v_new_end := NEW.scheduled_at + (v_new_total_min || ' minutes')::INTERVAL;

  SELECT COUNT(*) INTO v_overlapping_count
  FROM public.bookings b
  LEFT JOIN public.services s ON b.service_id = s.id
  WHERE b.tenant_id = NEW.tenant_id
    AND b.professional_id = NEW.professional_id
    AND b.status IN ('pending', 'confirmed', 'arrived', 'in_progress', 'completed')
    AND NOT (
      b.status = 'pending'
      AND b.payment_mode IN ('deposit', 'full')
      AND COALESCE(b.payment_status, 'pending') = 'pending'
      AND b.created_at < (now() - interval '15 minutes')
    )
    AND b.id != COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid)
    AND b.scheduled_at < v_new_end
    AND (
      b.scheduled_at + (
        (
          COALESCE(b.duration_minutes, s.duration_minutes, 30) +
          COALESCE(b.buffer_minutes, s.buffer_minutes, 0)
        ) || ' minutes'
      )::INTERVAL
    ) > NEW.scheduled_at;

  IF v_overlapping_count > 0 THEN
    RAISE EXCEPTION 'O horário selecionado já está ocupado para este profissional.';
  END IF;

  RETURN NEW;
END;
$$;

-- 6. Atualizar get_public_booking_confirmation para incluir duration_minutes, buffer_minutes e booking_services
CREATE OR REPLACE FUNCTION public.get_public_booking_confirmation(
  p_tenant_id uuid,
  p_order_number text DEFAULT NULL,
  p_booking_id uuid DEFAULT NULL,
  p_payment_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking_id uuid;
  v_result jsonb;
BEGIN
  IF p_tenant_id IS NULL THEN
    RETURN NULL;
  END IF;

  IF (p_order_number IS NULL OR BTRIM(p_order_number) = '')
     AND p_booking_id IS NULL
     AND (p_payment_id IS NULL OR BTRIM(p_payment_id) = '') THEN
    RETURN NULL;
  END IF;

  IF p_order_number IS NOT NULL AND BTRIM(p_order_number) <> '' THEN
    SELECT b.id INTO v_booking_id
    FROM public.bookings b
    WHERE b.tenant_id = p_tenant_id
      AND UPPER(b.order_number) = UPPER(BTRIM(p_order_number))
    ORDER BY b.created_at DESC
    LIMIT 1;
  END IF;

  IF v_booking_id IS NULL AND p_booking_id IS NOT NULL THEN
    SELECT b.id INTO v_booking_id
    FROM public.bookings b
    WHERE b.tenant_id = p_tenant_id
      AND b.id = p_booking_id
    LIMIT 1;
  END IF;

  IF v_booking_id IS NULL AND p_payment_id IS NOT NULL AND BTRIM(p_payment_id) <> '' THEN
    SELECT p.booking_id INTO v_booking_id
    FROM public.payments p
    WHERE p.tenant_id = p_tenant_id
      AND (
        p.mp_payment_id = BTRIM(p_payment_id)
        OR p.stripe_payment_intent_id = BTRIM(p_payment_id)
        OR p.mp_preference_id = BTRIM(p_payment_id)
      )
    ORDER BY p.created_at DESC
    LIMIT 1;
  END IF;

  IF v_booking_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
    'id', b.id,
    'tenant_id', b.tenant_id,
    'customer_id', b.customer_id,
    'professional_id', b.professional_id,
    'service_id', b.service_id,
    'order_number', b.order_number,
    'scheduled_at', b.scheduled_at,
    'duration_minutes', COALESCE(b.duration_minutes, (SELECT s.duration_minutes FROM public.services s WHERE s.id = b.service_id), 30),
    'buffer_minutes', COALESCE(b.buffer_minutes, (SELECT s.buffer_minutes FROM public.services s WHERE s.id = b.service_id), 0),
    'status', b.status,
    'payment_mode', b.payment_mode,
    'payment_status', b.payment_status,
    'payment_method', b.payment_method,
    'amount_paid', b.amount_paid,
    'amount_total', b.amount_total,
    'amount_due', b.amount_due,
    'access_code', b.access_code,
    'services', (
      SELECT jsonb_build_object('name', s.name, 'price', s.price, 'duration_minutes', s.duration_minutes)
      FROM public.services s
      WHERE s.id = b.service_id
    ),
    'booking_services', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', bs.id,
          'service_id', bs.service_id,
          'service_name', bs.service_name,
          'price', bs.price,
          'home_price_extra', bs.home_price_extra,
          'duration_minutes', bs.duration_minutes,
          'buffer_minutes', bs.buffer_minutes,
          'sort_order', bs.sort_order,
          'is_primary', bs.is_primary
        ) ORDER BY bs.sort_order ASC
      )
      FROM public.booking_services bs
      WHERE bs.booking_id = b.id
    ), '[]'::jsonb),
    'professionals', (
      SELECT jsonb_build_object('name', pr.name)
      FROM public.professionals pr
      WHERE pr.id = b.professional_id
    ),
    'customers', (
      SELECT jsonb_build_object('name', c.name, 'phone', c.phone, 'email', c.email)
      FROM public.customers c
      WHERE c.id = b.customer_id
    )
  )
  INTO v_result
  FROM public.bookings b
  WHERE b.id = v_booking_id
    AND b.tenant_id = p_tenant_id;

  RETURN v_result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_booking_confirmation(uuid, text, uuid, text)
  TO anon, authenticated, service_role;

-- 7. Atualizar get_customer_bookings_secure para incluir duration_minutes, buffer_minutes e booking_services
CREATE OR REPLACE FUNCTION public.get_customer_bookings_secure(p_customer_id uuid)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  RETURN (
    SELECT COALESCE(json_agg(
      json_build_object(
        'id', b.id,
        'order_number', b.order_number,
        'customer_id', b.customer_id,
        'professional_id', b.professional_id,
        'service_id', b.service_id,
        'scheduled_at', b.scheduled_at,
        'duration_minutes', COALESCE(b.duration_minutes, (SELECT s.duration_minutes FROM public.services s WHERE s.id = b.service_id), 30),
        'buffer_minutes', COALESCE(b.buffer_minutes, (SELECT s.buffer_minutes FROM public.services s WHERE s.id = b.service_id), 0),
        'created_at', b.created_at,
        'status', b.status,
        'notes', b.notes,
        'reschedule_count', COALESCE(b.reschedule_count, 0),
        'amount_total', b.amount_total,
        'amount_paid', b.amount_paid,
        'amount_due', b.amount_due,
        'payment_mode', b.payment_mode,
        'payment_status', b.payment_status,
        'payment_method', b.payment_method,
        'access_code', b.access_code,
        'service_location', b.service_location,
        'client_address', b.client_address,
        'services', (
          SELECT json_build_object(
            'id', s.id,
            'name', s.name,
            'price', s.price,
            'duration_minutes', s.duration_minutes
          )
          FROM public.services s
          WHERE s.id = b.service_id
        ),
        'booking_services', COALESCE((
          SELECT json_agg(
            json_build_object(
              'id', bs.id,
              'service_id', bs.service_id,
              'service_name', bs.service_name,
              'price', bs.price,
              'home_price_extra', bs.home_price_extra,
              'duration_minutes', bs.duration_minutes,
              'buffer_minutes', bs.buffer_minutes,
              'sort_order', bs.sort_order,
              'is_primary', bs.is_primary
            ) ORDER BY bs.sort_order ASC
          )
          FROM public.booking_services bs
          WHERE bs.booking_id = b.id
        ), '[]'::json),
        'professionals', (
          SELECT json_build_object(
            'id', p.id,
            'name', p.name,
            'photo_url', p.photo_url
          )
          FROM public.professionals p
          WHERE p.id = b.professional_id
        )
      ) ORDER BY b.scheduled_at DESC
    ), '[]'::json)
    FROM public.bookings b
    WHERE b.customer_id = p_customer_id
      AND NOT (
        b.status = 'pending'
        AND b.payment_mode IN ('deposit', 'full')
        AND b.created_at < (now() - interval '15 minutes')
      )
  );
END;
$$;

-- 8. Atualizar notify_booking_changes para listar todos os serviços quando booking_services existir
CREATE OR REPLACE FUNCTION public.notify_booking_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_customer_name TEXT;
  v_service_name TEXT;
  v_multi_service_names TEXT;
  v_service_price NUMERIC;
  v_price_val NUMERIC;
  v_price_str TEXT := '';
  v_pro_name TEXT;
  v_time TEXT;
  v_date_param TEXT;
  v_desc TEXT;
  v_link TEXT;
  v_is_online_draft BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  v_is_online_draft := (
    NEW.status = 'pending'
    AND NEW.payment_mode IN ('deposit', 'full')
    AND (NEW.payment_status IS NULL OR NEW.payment_status = 'pending')
  );

  IF TG_OP = 'INSERT' AND v_is_online_draft THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(name, 'Cliente') INTO v_customer_name FROM public.customers WHERE id = NEW.customer_id;
  SELECT COALESCE(name, 'Serviço'), price INTO v_service_name, v_service_price FROM public.services WHERE id = NEW.service_id;

  SELECT string_agg(bs.service_name, ' + ' ORDER BY bs.sort_order ASC)
  INTO v_multi_service_names
  FROM public.booking_services bs
  WHERE bs.booking_id = NEW.id;

  IF v_multi_service_names IS NOT NULL AND BTRIM(v_multi_service_names) <> '' THEN
    v_service_name := v_multi_service_names;
  END IF;

  v_price_val := COALESCE(NEW.amount_total, v_service_price);
  IF v_price_val IS NOT NULL THEN
    v_price_str := ' (R$ ' || trim(to_char(v_price_val, '999G999D00')) || ')';
  ELSE
    v_price_str := '';
  END IF;

  IF NEW.professional_id IS NOT NULL THEN
    SELECT COALESCE(name, 'Profissional') INTO v_pro_name FROM public.professionals WHERE id = NEW.professional_id;
  ELSE
    v_pro_name := 'Qualquer profissional';
  END IF;

  v_time := to_char(NEW.scheduled_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY "às" HH24:MI');
  v_date_param := to_char(NEW.scheduled_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD');
  v_link := '/admin/agenda?bookingId=' || NEW.id::text || '&date=' || v_date_param;

  IF TG_OP = 'INSERT' THEN
    v_desc := COALESCE(v_customer_name, 'Cliente') || ' agendou ' || COALESCE(v_service_name, 'Serviço') || v_price_str || ' com ' || COALESCE(v_pro_name, 'Profissional') || ' para ' || v_time || '.';
    INSERT INTO public.notifications (tenant_id, professional_id, booking_id, event_key, title, description, type, link)
    VALUES (
      NEW.tenant_id,
      NEW.professional_id,
      NEW.id,
      'booking_new:' || NEW.id::text,
      '🎉 Novo agendamento',
      v_desc,
      'booking_new',
      v_link
    );

  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'pending' AND NEW.status = 'confirmed' AND (OLD.payment_mode IN ('deposit', 'full')) THEN
      v_desc := COALESCE(v_customer_name, 'Cliente') || ' confirmou ' || COALESCE(v_service_name, 'Serviço') || v_price_str || ' com ' || COALESCE(v_pro_name, 'Profissional') || ' para ' || v_time || '.';
      IF NOT EXISTS (
        SELECT 1 FROM public.notifications
        WHERE booking_id = NEW.id AND type = 'booking_new'
      ) THEN
        INSERT INTO public.notifications (tenant_id, professional_id, booking_id, event_key, title, description, type, link)
        VALUES (
          NEW.tenant_id,
          NEW.professional_id,
          NEW.id,
          'booking_new:' || NEW.id::text,
          '🎉 Novo agendamento',
          v_desc,
          'booking_new',
          v_link
        );
      END IF;
    END IF;

    IF NEW.status = 'canceled' AND OLD.status != 'canceled' AND NOT (OLD.status = 'pending' AND OLD.payment_mode IN ('deposit', 'full') AND COALESCE(OLD.payment_status, 'pending') = 'pending') THEN
      v_desc := 'O agendamento de ' || COALESCE(v_customer_name, 'Cliente') || ' (' || COALESCE(v_service_name, 'Serviço') || v_price_str || ') marcado para ' || v_time || ' foi cancelado.';
      INSERT INTO public.notifications (tenant_id, professional_id, booking_id, event_key, title, description, type, link)
      VALUES (
        NEW.tenant_id,
        NEW.professional_id,
        NEW.id,
        'booking_canceled:' || NEW.id::text,
        '❌ Agendamento cancelado',
        v_desc,
        'booking_canceled',
        v_link
      );
    END IF;

    IF NEW.scheduled_at IS DISTINCT FROM OLD.scheduled_at AND NEW.status != 'canceled' THEN
      v_desc := COALESCE(v_customer_name, 'Cliente') || ' (' || COALESCE(v_service_name, 'Serviço') || v_price_str || ') foi reagendado para ' || v_time || ' com ' || COALESCE(v_pro_name, 'Profissional') || '.';
      INSERT INTO public.notifications (tenant_id, professional_id, booking_id, event_key, title, description, type, link)
      VALUES (
        NEW.tenant_id,
        NEW.professional_id,
        NEW.id,
        'booking_rescheduled:' || NEW.id::text || ':' || EXTRACT(EPOCH FROM NEW.scheduled_at)::text,
        '🗓️ Agendamento reagendado',
        v_desc,
        'booking_rescheduled',
        v_link
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 9. Atualizar generate_booking_commission para calcular por serviço quando booking_services existir (preservando legados)
CREATE OR REPLACE FUNCTION public.generate_booking_commission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_commission_pct NUMERIC;
  v_prof_commission NUMERIC;
  v_final_pct NUMERIC;
  v_commission_amount NUMERIC;
  v_items_count INTEGER;
BEGIN
  IF NEW.status IN ('canceled', 'refunded', 'no_show') AND (OLD.status IS NULL OR OLD.status NOT IN ('canceled', 'refunded', 'no_show')) THEN
    UPDATE public.financial_transactions
    SET status = 'rejected',
        description = 'Comissão cancelada (Serviço estornado/cancelado)'
    WHERE booking_id = NEW.id AND category = 'Comissão';
    RETURN NEW;
  END IF;

  IF NEW.status = 'completed' AND (OLD.status IS NULL OR OLD.status != 'completed') THEN
    IF EXISTS (
      SELECT 1 FROM public.financial_transactions
      WHERE booking_id = NEW.id AND category = 'Comissão'
    ) THEN
      RETURN NEW;
    END IF;

    SELECT commission_value INTO v_prof_commission
    FROM public.professionals
    WHERE id = NEW.professional_id;

    SELECT COUNT(*) INTO v_items_count
    FROM public.booking_services
    WHERE booking_id = NEW.id;

    IF v_items_count > 1 THEN
      SELECT COALESCE(
        SUM(
          ((COALESCE(bs.price, 0) + COALESCE(bs.home_price_extra, 0)) *
            COALESCE(NULLIF(s.commission_pct, 0), v_prof_commission, 0)) / 100
        ),
        0
      )
      INTO v_commission_amount
      FROM public.booking_services bs
      LEFT JOIN public.services s ON s.id = bs.service_id
      WHERE bs.booking_id = NEW.id;
    ELSE
      SELECT commission_pct INTO v_commission_pct
      FROM public.services
      WHERE id = NEW.service_id;

      v_final_pct := COALESCE(NULLIF(v_commission_pct, 0), v_prof_commission, 0);
      v_commission_amount := (NEW.amount_total * v_final_pct) / 100;
    END IF;

    IF COALESCE(v_commission_amount, 0) > 0 THEN
      INSERT INTO public.financial_transactions (
        tenant_id,
        booking_id,
        professional_id,
        type,
        amount,
        description,
        category,
        status,
        created_at
      ) VALUES (
        NEW.tenant_id,
        NEW.id,
        NEW.professional_id,
        'expense',
        ROUND(v_commission_amount, 2),
        'Comissão Automática',
        'Comissão',
        'pending',
        NOW()
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
