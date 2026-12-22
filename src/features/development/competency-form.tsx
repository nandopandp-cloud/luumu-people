"use client";

import { MoreVertical, Pencil, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, IconButton } from "@/design-system/components/button";
import { Modal } from "@/design-system/components/dialog";
import { Alert } from "@/design-system/components/feedback";
import { Field, Input, Textarea } from "@/design-system/components/field";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/design-system/components/menu";
import { Select } from "@/design-system/components/select";
import { useToast } from "@/design-system/components/toast";
import { api, ApiError } from "@/lib/api-client";
import { CATEGORY_LABEL, DANGER_ITEM } from "./labels";

/** `userId`: a pessoa acompanhada, quando a liderança cria a partir da visão dela. */
export function NewCompetencyButton({ trigger, userId }: { trigger?: React.ReactNode; userId?: string } = {}) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("comportamental");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Nova competência"
      description="Ela passa a valer para toda a empresa, com nível esperado padrão de 70%."
      trigger={
        trigger ?? (
          <Button>
            <Plus aria-hidden /> Nova competência
          </Button>
        )
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          startTransition(async () => {
            try {
              await api("/api/v1/development/competencies", { method: "POST", body: { userId, name, category, description: description.trim() || null } });
              setOpen(false);
              setName("");
              setDescription("");
              router.refresh();
              toast({ tone: "success", title: "Competência criada!" });
            } catch (err) {
              setError(err instanceof ApiError ? err.message : "Não foi possível criar.");
            }
          });
        }}
      >
        {error ? <Alert tone="error" title={error} /> : null}
        <Field label="Nome">{({ id }) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />}</Field>
        <Field label="Categoria">
          {({ id }) => (
            <Select id={id} value={category} onChange={(e) => setCategory(e.target.value)}>
              {Object.entries(CATEGORY_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Descrição">{({ id }) => <Textarea id={id} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />}</Field>
        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancelar
          </Button>
          <Button type="submit" loading={pending}>
            Criar
          </Button>
        </div>
      </form>
    </Modal>
  );
}

type EditableCompetency = { id: string; name: string; description: string | null; category: string };

/** Edição de uma competência do catálogo (o servidor confere quem pode). */
export function EditCompetencyDialog({ competency, onOpenChange }: { competency: EditableCompetency; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState(competency.name);
  const [category, setCategory] = useState(competency.category);
  const [description, setDescription] = useState(competency.description ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <Modal open onOpenChange={onOpenChange} title="Editar competência" description="A mudança vale para toda a empresa; as avaliações já feitas continuam.">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          startTransition(async () => {
            try {
              await api(`/api/v1/development/competencies/${competency.id}`, { method: "PATCH", body: { name, category, description: description.trim() || null } });
              onOpenChange(false);
              router.refresh();
              toast({ tone: "success", title: "Competência atualizada!" });
            } catch (err) {
              setError(err instanceof ApiError ? err.message : "Não foi possível salvar.");
            }
          });
        }}
      >
        {error ? <Alert tone="error" title={error} /> : null}
        <Field label="Nome">{({ id }) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} />}</Field>
        <Field label="Categoria">
          {({ id }) => (
            <Select id={id} value={category} onChange={(e) => setCategory(e.target.value)}>
              {Object.entries(CATEGORY_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Descrição">{({ id }) => <Textarea id={id} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />}</Field>
        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" loading={pending}>
            Salvar
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Remoção (arquivamento) de uma competência do catálogo, com confirmação. */
export function RemoveCompetencyDialog({ competency, onOpenChange }: { competency: { id: string; name: string }; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <Modal
      open
      onOpenChange={onOpenChange}
      title={`Remover "${competency.name}"?`}
      description="Ela sai do catálogo, das listas e do mapa de competências de toda a empresa. As avaliações já feitas ficam no histórico."
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          startTransition(async () => {
            try {
              await api(`/api/v1/development/competencies/${competency.id}`, { method: "DELETE" });
              onOpenChange(false);
              router.refresh();
              toast({ tone: "success", title: "Competência removida." });
            } catch (err) {
              setError(err instanceof ApiError ? err.message : "Não foi possível remover.");
            }
          });
        }}
      >
        {error ? <Alert tone="error" title={error} /> : null}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Voltar
          </Button>
          <Button type="submit" variant="destructive" loading={pending}>
            Remover
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Menu de um card do catálogo (G&G/Admin): editar ou remover. */
export function CompetencyCardMenu({ competency }: { competency: EditableCompetency }) {
  const [mode, setMode] = useState<"edit" | "remove" | null>(null);
  const close = (open: boolean) => !open && setMode(null);
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <IconButton label={`Opções de ${competency.name}`} variant="plain" size="sm" className="shrink-0 text-neutral-600">
            <MoreVertical />
          </IconButton>
        </MenuTrigger>
        <MenuContent align="end">
          <MenuItem onSelect={() => setMode("edit")}>
            <Pencil aria-hidden /> Editar
          </MenuItem>
          <MenuItem onSelect={() => setMode("remove")} className={DANGER_ITEM}>
            <Trash2 aria-hidden /> Remover
          </MenuItem>
        </MenuContent>
      </Menu>
      {mode === "edit" ? <EditCompetencyDialog competency={competency} onOpenChange={close} /> : null}
      {mode === "remove" ? <RemoveCompetencyDialog competency={competency} onOpenChange={close} /> : null}
    </>
  );
}
