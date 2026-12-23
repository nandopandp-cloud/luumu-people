-- =============================================================================
-- 0055 — "Ver como" (docs/view-as.md).
-- Uma concessão individual (view_as_grants) permite navegar na visão de outra pessoa,
-- SOMENTE LEITURA e SEM as conversas. A aplicação abre essas transações como
-- READ ONLY e marca app.view_as = 'on'; aqui, por defesa em profundidade:
--  * a role de runtime só LÊ a própria concessão (conceder/retirar é da CLI, com o dono);
--  * com app.view_as ligado, conversas, participantes, mensagens, curtidas e anexos de
--    conversa ficam invisíveis e intocáveis, mesmo que a aplicação erre.
-- =============================================================================
CREATE OR REPLACE FUNCTION app.viewing_as() RETURNS boolean
  LANGUAGE sql STABLE
  AS $$ SELECT coalesce(current_setting('app.view_as', true), '') = 'on' $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.viewing_as() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.viewing_as() TO luumu_app;
--> statement-breakpoint

ALTER TABLE public.view_as_grants ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.view_as_grants TO luumu_app
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
--> statement-breakpoint
CREATE POLICY own_grant_select ON public.view_as_grants AS RESTRICTIVE FOR SELECT TO luumu_app
  USING (user_id = app.current_user_id());
--> statement-breakpoint
GRANT SELECT ON public.view_as_grants TO luumu_app;
--> statement-breakpoint

CREATE POLICY no_view_as ON public.conversations AS RESTRICTIVE TO luumu_app
  USING (NOT app.viewing_as()) WITH CHECK (NOT app.viewing_as());
--> statement-breakpoint
CREATE POLICY no_view_as ON public.conversation_members AS RESTRICTIVE TO luumu_app
  USING (NOT app.viewing_as()) WITH CHECK (NOT app.viewing_as());
--> statement-breakpoint
CREATE POLICY no_view_as ON public.chat_messages AS RESTRICTIVE TO luumu_app
  USING (NOT app.viewing_as()) WITH CHECK (NOT app.viewing_as());
--> statement-breakpoint
CREATE POLICY no_view_as ON public.chat_message_likes AS RESTRICTIVE TO luumu_app
  USING (NOT app.viewing_as()) WITH CHECK (NOT app.viewing_as());
--> statement-breakpoint
CREATE POLICY no_view_as_chat_attachment ON public.files AS RESTRICTIVE FOR SELECT TO luumu_app
  USING (NOT app.viewing_as() OR purpose <> 'chat_attachment');
