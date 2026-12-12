-- ============================================================================
-- Migration: Ensure all authorized tenant members (owners, admins, multi-salon
-- tenant_users, and active professionals) can manage public.booking_services
-- for manual multi-service bookings created in the salon panel.
-- ============================================================================

BEGIN;

DROP POLICY IF EXISTS "Tenant isolation for booking_services" ON public.booking_services;

CREATE POLICY "Tenant isolation for booking_services"
  ON public.booking_services
  FOR ALL
  TO authenticated
  USING (public.user_belongs_to_tenant(tenant_id))
  WITH CHECK (public.user_belongs_to_tenant(tenant_id));

COMMIT;
