-- ============================================================================
-- Migration: Multi-Service Audit Hardening
-- 1. Updates public.update_customer_metrics() so customers.past_services includes
--    all items from public.booking_services and excludes unpaid online checkout drafts.
-- 2. Adds AFTER INSERT OR DELETE trigger on public.booking_services so that:
--    - customers.past_services reflects multi-service items immediately on INSERT
--      (even when booking_services rows are inserted right after bookings).
--    - public.notifications ('booking_new') for pay_local bookings reflects the
--      combined service names ('Serviço A + Serviço B') immediately on INSERT.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.update_customer_metrics()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  target_customer_id UUID;
  v_count INTEGER;
  v_spent NUMERIC;
  v_last_visit TIMESTAMPTZ;
  v_segment TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    target_customer_id := OLD.customer_id;
  ELSE
    target_customer_id := NEW.customer_id;
  END IF;

  IF target_customer_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- 1. Recalculate raw aggregates (excluding unpaid online drafts)
  SELECT
    COUNT(*),
    COALESCE(SUM(amount_total), 0),
    MAX(scheduled_at)
  INTO
    v_count,
    v_spent,
    v_last_visit
  FROM public.bookings b
  WHERE b.customer_id = target_customer_id
    AND b.status NOT IN ('canceled', 'no_show')
    AND NOT (
      b.status = 'pending'
      AND b.payment_mode IN ('deposit', 'full')
      AND COALESCE(b.payment_status, 'pending') = 'pending'
    )
    AND (b.status = 'completed' OR b.scheduled_at <= NOW());

  -- 2. Determine Segment
  IF v_count = 0 THEN
    v_segment := 'novo';
  ELSIF v_last_visit IS NOT NULL AND v_last_visit < (NOW() - INTERVAL '60 days') THEN
    v_segment := 'inativo';
  ELSIF v_spent >= 500 THEN
    v_segment := 'vip';
  ELSIF v_count >= 3 THEN
    v_segment := 'fiel';
  ELSE
    v_segment := 'novo';
  END IF;

  -- 3. Update customer record (including all services from booking_services + primary service fallback)
  UPDATE public.customers
  SET
    visit_count = v_count,
    total_spent = v_spent,
    last_visit = v_last_visit,
    first_visit = (
      SELECT MIN(b.scheduled_at)
      FROM public.bookings b
      WHERE b.customer_id = target_customer_id
        AND b.status NOT IN ('canceled', 'no_show')
        AND NOT (
          b.status = 'pending'
          AND b.payment_mode IN ('deposit', 'full')
          AND COALESCE(b.payment_status, 'pending') = 'pending'
        )
    ),
    next_visit = (
      SELECT MIN(b.scheduled_at)
      FROM public.bookings b
      WHERE b.customer_id = target_customer_id
        AND b.status NOT IN ('canceled', 'no_show', 'completed')
        AND NOT (
          b.status = 'pending'
          AND b.payment_mode IN ('deposit', 'full')
          AND COALESCE(b.payment_status, 'pending') = 'pending'
        )
        AND b.scheduled_at > NOW()
    ),
    past_services = ARRAY(
      SELECT DISTINCT svc_name
      FROM (
        SELECT s.name AS svc_name
        FROM public.bookings b
        JOIN public.services s ON s.id = b.service_id
        WHERE b.customer_id = target_customer_id
          AND b.status NOT IN ('canceled', 'no_show')
          AND NOT (
            b.status = 'pending'
            AND b.payment_mode IN ('deposit', 'full')
            AND COALESCE(b.payment_status, 'pending') = 'pending'
          )
        UNION
        SELECT bs.service_name AS svc_name
        FROM public.bookings b
        JOIN public.booking_services bs ON bs.booking_id = b.id
        WHERE b.customer_id = target_customer_id
          AND b.status NOT IN ('canceled', 'no_show')
          AND NOT (
            b.status = 'pending'
            AND b.payment_mode IN ('deposit', 'full')
            AND COALESCE(b.payment_status, 'pending') = 'pending'
          )
      ) all_svcs
      WHERE svc_name IS NOT NULL AND BTRIM(svc_name) <> ''
    ),
    favorite_professionals = ARRAY(
      SELECT p.name
      FROM public.bookings b
      JOIN public.professionals p ON p.id = b.professional_id
      WHERE b.customer_id = target_customer_id
        AND b.status NOT IN ('canceled', 'no_show')
        AND NOT (
          b.status = 'pending'
          AND b.payment_mode IN ('deposit', 'full')
          AND COALESCE(b.payment_status, 'pending') = 'pending'
        )
      GROUP BY p.id, p.name
      ORDER BY COUNT(*) DESC
      LIMIT 3
    ),
    segment = v_segment
  WHERE id = target_customer_id;

  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_booking_services_side_effects()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_booking_id UUID;
  v_booking RECORD;
  v_multi_names TEXT;
  v_customer_name TEXT;
  v_pro_name TEXT;
  v_price_str TEXT := '';
  v_time TEXT;
  v_desc TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_booking_id := OLD.booking_id;
  ELSE
    v_booking_id := NEW.booking_id;
  END IF;

  IF v_booking_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT id, customer_id, professional_id, amount_total, scheduled_at, status, payment_mode, payment_status
  INTO v_booking
  FROM public.bookings
  WHERE id = v_booking_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  -- 1. Sync customers.past_services immediately after booking_services insertion/deletion
  IF v_booking.customer_id IS NOT NULL THEN
    UPDATE public.customers
    SET past_services = ARRAY(
      SELECT DISTINCT svc_name
      FROM (
        SELECT s.name AS svc_name
        FROM public.bookings b
        JOIN public.services s ON s.id = b.service_id
        WHERE b.customer_id = v_booking.customer_id
          AND b.status NOT IN ('canceled', 'no_show')
          AND NOT (
            b.status = 'pending'
            AND b.payment_mode IN ('deposit', 'full')
            AND COALESCE(b.payment_status, 'pending') = 'pending'
          )
        UNION
        SELECT bs.service_name AS svc_name
        FROM public.bookings b
        JOIN public.booking_services bs ON bs.booking_id = b.id
        WHERE b.customer_id = v_booking.customer_id
          AND b.status NOT IN ('canceled', 'no_show')
          AND NOT (
            b.status = 'pending'
            AND b.payment_mode IN ('deposit', 'full')
            AND COALESCE(b.payment_status, 'pending') = 'pending'
          )
      ) all_svcs
      WHERE svc_name IS NOT NULL AND BTRIM(svc_name) <> ''
    )
    WHERE id = v_booking.customer_id;
  END IF;

  -- 2. Sync existing booking_new notification description (for pay_local bookings created before booking_services rows were inserted)
  SELECT string_agg(bs.service_name, ' + ' ORDER BY bs.sort_order ASC)
  INTO v_multi_names
  FROM public.booking_services bs
  WHERE bs.booking_id = v_booking_id;

  IF v_multi_names IS NOT NULL AND BTRIM(v_multi_names) <> '' THEN
    IF EXISTS (
      SELECT 1 FROM public.notifications
      WHERE booking_id = v_booking_id AND type = 'booking_new'
    ) THEN
      SELECT COALESCE(name, 'Cliente') INTO v_customer_name
      FROM public.customers WHERE id = v_booking.customer_id;

      IF v_booking.professional_id IS NOT NULL THEN
        SELECT COALESCE(name, 'Profissional') INTO v_pro_name
        FROM public.professionals WHERE id = v_booking.professional_id;
      ELSE
        v_pro_name := 'Qualquer profissional';
      END IF;

      IF v_booking.amount_total IS NOT NULL THEN
        v_price_str := ' (R$ ' || trim(to_char(v_booking.amount_total, '999G999D00')) || ')';
      END IF;

      v_time := to_char(v_booking.scheduled_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY "às" HH24:MI');
      v_desc := COALESCE(v_customer_name, 'Cliente') || ' agendou ' || v_multi_names || v_price_str || ' com ' || COALESCE(v_pro_name, 'Profissional') || ' para ' || v_time || '.';

      UPDATE public.notifications
      SET description = v_desc
      WHERE booking_id = v_booking_id AND type = 'booking_new';
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_booking_services_side_effects ON public.booking_services;
CREATE TRIGGER trg_sync_booking_services_side_effects
AFTER INSERT OR DELETE ON public.booking_services
FOR EACH ROW
EXECUTE FUNCTION public.sync_booking_services_side_effects();

COMMIT;
