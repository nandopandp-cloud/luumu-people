"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/design-system/components/button";
import { useToast } from "@/design-system/components/toast";
import { api, ApiError } from "@/lib/api-client";

/** Volta à própria visão e reabre a escolha de pessoa. */
export function ExitViewAsButton() {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      size="sm"
      variant="secondary"
      loading={pending}
      onClick={() =>
        startTransition(async () => {
          try {
            await api("/api/v1/view-as", { method: "DELETE" });
            router.replace("/ver-como");
            router.refresh();
          } catch (e) {
            toast({ tone: "error", title: e instanceof ApiError ? e.message : "Não foi possível sair da visualização." });
          }
        })
      }
    >
      <LogOut aria-hidden /> Sair da visualização
    </Button>
  );
}
