"use client";

import { Eye, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Avatar } from "@/design-system/components/avatar";
import { Badge } from "@/design-system/components/badge";
import { Button } from "@/design-system/components/button";
import { EmptyState } from "@/design-system/components/empty-state";
import { Input } from "@/design-system/components/field";
import { useToast } from "@/design-system/components/toast";
import { cn } from "@/design-system/cn";
import { api, ApiError } from "@/lib/api-client";

export type ViewAsPersonView = { id: string; name: string; image: string | null; position: string | null; orgUnit: string | null; roles: string[] };

const normalize = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const ONLY_EMPLOYEE = "Só Colaborador";

/** Escolha de pessoa do "ver como": busca por nome, cargo ou área e filtro por papel. */
export function ViewAsPicker({ people, viewingId }: { people: ViewAsPersonView[]; viewingId: string | null }) {
  const router = useRouter();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<string | null>(null);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const roles = [...new Set(people.flatMap((p) => p.roles))].sort();
  const counts = new Map<string, number>([[ONLY_EMPLOYEE, people.filter((p) => p.roles.length === 0).length], ...roles.map((r) => [r, people.filter((p) => p.roles.includes(r)).length] as [string, number])]);
  const q = normalize(query.trim());
  const rows = people.filter(
    (p) =>
      (!role || (role === ONLY_EMPLOYEE ? p.roles.length === 0 : p.roles.includes(role))) &&
      (!q || normalize([p.name, p.position ?? "", p.orgUnit ?? ""].join(" ")).includes(q)),
  );

  function viewAs(person: ViewAsPersonView) {
    setChoosing(person.id);
    startTransition(async () => {
      try {
        await api("/api/v1/view-as", { method: "POST", body: { userId: person.id } });
        router.push("/inicio");
        router.refresh();
      } catch (e) {
        setChoosing(null);
        toast({ tone: "error", title: e instanceof ApiError ? e.message : "Não foi possível abrir a visão dessa pessoa." });
      }
    });
  }

  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="min-w-0 lg:w-96">
          <Input type="search" aria-label="Buscar pessoa" placeholder="Buscar por nome, cargo ou área" leading={<Search aria-hidden className="size-4" />} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <ul aria-label="Filtrar por papel" className="flex flex-wrap gap-2">
          {[null, ...roles, ONLY_EMPLOYEE].map((r) => (
            <li key={r ?? "todos"}>
              <button
                type="button"
                aria-pressed={role === r}
                onClick={() => setRole(r)}
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-body-sm font-semibold transition-[background-color,color,transform] duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-500",
                  role === r ? "border-purple-500 bg-purple-50 text-purple-700" : "border-line bg-white text-neutral-800 hover:text-purple-700",
                )}
              >
                {r ?? "Todas as pessoas"}
                <span className="text-caption font-medium text-neutral-600">{r ? counts.get(r) : people.length}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      {rows.length === 0 ? (
        <EmptyState compact title="Ninguém encontrado" description="Tente outro nome ou limpe o filtro de papel." />
      ) : (
        <ul aria-label="Pessoas" className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {rows.map((p, i) => {
            const current = p.id === viewingId;
            return (
              <li
                key={p.id}
                className={cn(
                  "group flex animate-fade-in items-center gap-3 rounded-xl border bg-white p-4 transition-[transform,box-shadow,border-color] duration-200 [animation-fill-mode:backwards] hover:-translate-y-0.5 hover:shadow-md",
                  current ? "border-purple-300 ring-2 ring-purple-100" : "border-line",
                )}
                style={{ animationDelay: `${Math.min(i, 12) * 25}ms` }}
              >
                <Avatar name={p.name} src={p.image} className="transition-transform duration-200 group-hover:scale-105" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body-sm font-semibold text-neutral-900">{p.name}</p>
                  <p className="truncate text-caption text-neutral-700">{[p.position, p.orgUnit].filter(Boolean).join(" · ") || "Sem cargo cadastrado"}</p>
                  {p.roles.length ? (
                    <p className="mt-1 flex flex-wrap gap-1">
                      {p.roles.map((r) => (
                        <Badge key={r} tone={r === "Administrador" ? "purple" : r.startsWith("G&G") ? "pink" : r === "Gestor" ? "blue" : "neutral"}>
                          {r}
                        </Badge>
                      ))}
                    </p>
                  ) : null}
                </div>
                {current ? (
                  <Badge tone="purple" size="md">
                    Vendo agora
                  </Badge>
                ) : (
                  <Button size="sm" variant="secondary" loading={pending && choosing === p.id} disabled={pending} aria-label={`Ver como ${p.name}`} onClick={() => viewAs(p)}>
                    <Eye aria-hidden /> Ver como
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
