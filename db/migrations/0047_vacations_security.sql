-- =============================================================================
-- 0047 — Controle de férias (docs/vacations.md).
-- Isolamento por tenant; quem pode ver e decidir (a própria pessoa, a gestão
-- direta, G&G/Administrador) é decidido no serviço com can().
-- No banco:
--  * pedidos e lançamentos só em nome de quem está logado (requested_by);
--  * decisão e cancelamento só em nome de quem está logado, e ninguém decide as
--    próprias férias (CHECK vacation_requests_not_self_decision);
--  * ciclo fechado: pending → approved | rejected | cancelled; approved → cancelled;
--    recusado e cancelado são finais; a decisão gravada não muda;
--  * nenhuma parte pendente ou aprovada se sobrepõe a outra da mesma pessoa;
--  * sem DELETE: o histórico não se apaga.
-- =============================================================================
ALTER TABLE public.vacation_requests ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.vacation_requests TO luumu_app
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
CREATE POLICY own_request_insert ON public.vacation_requests AS RESTRICTIVE FOR INSERT TO luumu_app
  WITH CHECK (requested_by = app.current_user_id());
--> statement-breakpoint
GRANT SELECT, INSERT ON public.vacation_requests TO luumu_app;
--> statement-breakpoint
GRANT UPDATE (status, decision_note, decided_by, decided_at, cancelled_by, cancelled_at, updated_at) ON public.vacation_requests TO luumu_app;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.vacation_requests_guard() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, app
  AS $$
DECLARE
  me uuid := app.current_user_id();
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status IN ('rejected', 'cancelled') AND NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'férias recusadas ou canceladas não mudam de situação';
    END IF;
    IF OLD.status = 'approved' AND NEW.status NOT IN ('approved', 'cancelled') THEN
      RAISE EXCEPTION 'férias aprovadas só podem ser canceladas';
    END IF;
    IF OLD.decided_by IS NOT NULL AND (NEW.decided_by IS DISTINCT FROM OLD.decided_by OR NEW.decided_at IS DISTINCT FROM OLD.decided_at) THEN
      RAISE EXCEPTION 'a decisão sobre as férias não pode ser alterada';
    END IF;
    IF me IS NOT NULL AND OLD.decided_by IS NULL AND NEW.decided_by IS NOT NULL AND NEW.decided_by <> me THEN
      RAISE EXCEPTION 'decisão só em nome próprio';
    END IF;
    IF me IS NOT NULL AND OLD.cancelled_by IS NULL AND NEW.cancelled_by IS NOT NULL AND NEW.cancelled_by <> me THEN
      RAISE EXCEPTION 'cancelamento só em nome próprio';
    END IF;
  ELSIF me IS NOT NULL AND NEW.decided_by IS NOT NULL AND NEW.decided_by <> me THEN
    RAISE EXCEPTION 'lançamento só em nome próprio';
  END IF;

  IF NEW.status IN ('pending', 'approved') THEN
    -- Serializa as gravações da mesma pessoa antes de checar sobreposição.
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.tenant_id::text || ':vacation:' || NEW.user_id::text, 0));
    IF EXISTS (
      SELECT 1 FROM public.vacation_requests v
      WHERE v.tenant_id = NEW.tenant_id AND v.user_id = NEW.user_id AND v.id <> NEW.id
        AND v.status IN ('pending', 'approved')
        AND v.start_date <= NEW.end_date AND NEW.start_date <= v.end_date
    ) THEN
      RAISE EXCEPTION 'as férias se sobrepõem a outro período da pessoa' USING ERRCODE = 'exclusion_violation';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER vacation_requests_guard BEFORE INSERT OR UPDATE ON public.vacation_requests
  FOR EACH ROW EXECUTE FUNCTION app.vacation_requests_guard();
