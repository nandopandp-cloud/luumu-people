-- =============================================================================
-- 0051 — Etapas de aprovação de férias (docs/vacations.md).
-- O pedido sobe pela gestão até a Gerência ou acima; Head, Diretoria e C-level têm o
-- pedido aprovado na hora (auto_approved). QUEM aprova cada etapa é decidido no
-- serviço (hierarquia atual + nível do cargo). No banco:
--  * etapas só em nome de quem está logado, em ordem, só em pedidos em análise e
--    nunca nas próprias férias; sem UPDATE/DELETE (histórico imutável);
--  * pending → approved só com a etapa final registrada por quem decidiu;
--  * pedido nasce em análise, salvo o aprovado na hora, que é sempre o próprio.
-- =============================================================================
ALTER TABLE public.vacation_approvals ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.vacation_approvals TO luumu_app
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
CREATE POLICY own_approval_insert ON public.vacation_approvals AS RESTRICTIVE FOR INSERT TO luumu_app
  WITH CHECK (approved_by = app.current_user_id());
--> statement-breakpoint
GRANT SELECT, INSERT ON public.vacation_approvals TO luumu_app;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.vacation_approvals_guard() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, app
  AS $$
DECLARE
  me uuid := app.current_user_id();
  req record;
BEGIN
  -- Serializa as etapas do mesmo pedido antes de checar a ordem.
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.tenant_id::text || ':vacation-approval:' || NEW.request_id::text, 0));
  SELECT v.user_id, v.status, v.source INTO req
  FROM public.vacation_requests v WHERE v.tenant_id = NEW.tenant_id AND v.id = NEW.request_id;
  IF NOT FOUND OR req.source <> 'request' THEN
    RAISE EXCEPTION 'só pedidos de férias têm etapas de aprovação';
  END IF;
  IF req.status <> 'pending' THEN
    RAISE EXCEPTION 'só pedidos em análise recebem aprovação';
  END IF;
  IF NEW.approved_by = req.user_id OR NEW.step_owner_id = req.user_id THEN
    RAISE EXCEPTION 'ninguém aprova as próprias férias';
  END IF;
  IF me IS NOT NULL AND NEW.approved_by <> me THEN
    RAISE EXCEPTION 'aprovação só em nome próprio';
  END IF;
  IF NEW.step <> (SELECT count(*) + 1 FROM public.vacation_approvals a WHERE a.tenant_id = NEW.tenant_id AND a.request_id = NEW.request_id) THEN
    RAISE EXCEPTION 'etapa de aprovação fora de ordem';
  END IF;
  NEW.created_at := now();
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER vacation_approvals_guard BEFORE INSERT ON public.vacation_approvals
  FOR EACH ROW EXECUTE FUNCTION app.vacation_approvals_guard();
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
    -- A aprovação final de um pedido é a última etapa registrada, por quem decidiu.
    IF OLD.status = 'pending' AND NEW.status = 'approved' AND NOT EXISTS (
      SELECT 1 FROM public.vacation_approvals a
      WHERE a.tenant_id = NEW.tenant_id AND a.request_id = NEW.id AND a.approved_by = NEW.decided_by
    ) THEN
      RAISE EXCEPTION 'aprovação de férias sem a etapa registrada';
    END IF;
  ELSE
    IF me IS NOT NULL AND NEW.decided_by IS NOT NULL AND NEW.decided_by <> me THEN
      RAISE EXCEPTION 'lançamento só em nome próprio';
    END IF;
    -- Pedido nasce em análise; só o de Head/Diretoria/C-level nasce aprovado, e em nome próprio.
    IF me IS NOT NULL AND NEW.source = 'request' AND NEW.status <> 'pending' AND NOT NEW.auto_approved THEN
      RAISE EXCEPTION 'pedido de férias nasce em análise';
    END IF;
    IF me IS NOT NULL AND NEW.auto_approved AND (NEW.user_id <> me OR NEW.requested_by <> me) THEN
      RAISE EXCEPTION 'aprovação automática só no próprio pedido';
    END IF;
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
