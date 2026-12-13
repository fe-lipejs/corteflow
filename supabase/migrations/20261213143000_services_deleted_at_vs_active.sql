-- Separa claramente serviços desativados (active = false, deleted_at IS NULL)
-- de serviços excluídos permanentemente (deleted_at IS NOT NULL), preservando FKs de agendamentos históricos.

ALTER TABLE public.services
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;

-- Serviços antigos que haviam sido removidos via botão Excluir antes desta migration
-- (quando useDeleteService apenas marcava active = false) recebem deleted_at = updated_at,
-- preservando serviços desativados hoje pelo toggle para continuarem visíveis como Inativos.
UPDATE public.services
SET deleted_at = COALESCE(updated_at, NOW())
WHERE active = false
  AND deleted_at IS NULL
  AND updated_at < '2026-12-13 00:00:00+00';

CREATE INDEX IF NOT EXISTS idx_services_tenant_not_deleted
  ON public.services (tenant_id)
  WHERE deleted_at IS NULL;
