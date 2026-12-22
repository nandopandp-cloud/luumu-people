"use client";

import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Popover } from "radix-ui";
import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { cn } from "../cn";
import { controlBase, controlState } from "./field";

/**
 * Seletor de data — styleguide "05. Date picker". Valor em ISO (aaaa-mm-dd),
 * exibição dd/mm/aaaa. A data pode ser DIGITADA no campo (máscara dd/mm/aaaa;
 * vale ao completar uma data real dentro de min/max) ou escolhida no calendário,
 * que abre ao clicar no campo ou no ícone. Seta para baixo no campo leva à grade,
 * navegável por teclado (setas, PageUp/PageDown troca de mês, Home/End início/fim
 * da semana, Enter seleciona, Esc fecha).
 */
const WEEKDAYS = ["D", "S", "T", "Q", "Q", "S", "S"];
const WEEKDAY_NAMES = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const MONTH = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
const FULL = new Intl.DateTimeFormat("pt-BR", { dateStyle: "full", timeZone: "UTC" });

const toIso = (d: Date) => d.toISOString().slice(0, 10);
const fromIso = (iso: string) => new Date(`${iso}T00:00:00Z`);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
const addMonths = (d: Date, n: number) => {
  const r = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(d.getUTCDate(), last));
  return r;
};
const todayIso = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "25122026" ou "25/12/2026" → máscara dd/mm/aaaa (a barra só entra quando há dígito depois). */
function mask(text: string) {
  const digits = text.replace(/\D/g, "").slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 8)].filter(Boolean).join("/");
}

/** dd/mm/aaaa completo e existente no calendário → ISO; senão null. */
export function parseBrDate(text: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!match) return null;
  const [, d, m, y] = match;
  const iso = `${y}-${m}-${d}`;
  const date = fromIso(iso);
  if (Number.isNaN(date.getTime()) || toIso(date) !== iso || Number(y) < 1900) return null;
  return iso;
}

export function formatIsoDate(iso: string | null | undefined) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

type Props = {
  value: string | null;
  onChange: (iso: string | null) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  invalid?: boolean;
  disabled?: boolean;
  id?: string;
  "aria-describedby"?: string;
};

export function DatePicker({ value, onChange, min, max, placeholder = "dd/mm/aaaa", invalid, disabled, id, ...aria }: Props) {
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState<string>(value ?? todayIso());
  const [text, setText] = useState(formatIsoDate(value));
  const gridRef = useRef<HTMLTableElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  /** Aberto pelo campo: o foco fica no texto (para digitar); pelo ícone, vai para a grade. */
  const keepFocusInInput = useRef(false);

  const focusedDate = fromIso(focused);
  const monthStart = new Date(Date.UTC(focusedDate.getUTCFullYear(), focusedDate.getUTCMonth(), 1));
  const gridStart = addDays(monthStart, -monthStart.getUTCDay());
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const weeks = Array.from({ length: 6 }, (_, w) => days.slice(w * 7, w * 7 + 7)).filter((week) => week.some((d) => d.getUTCMonth() === monthStart.getUTCMonth()));
  const outOfRange = (iso: string) => (min !== undefined && iso < min) || (max !== undefined && iso > max);

  // Valor trocado por fora (limpar formulário, calendário): o texto acompanha.
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    if (parseBrDate(text) !== value) setText(formatIsoDate(value));
  }

  const typed = parseBrDate(text);
  const textInvalid = text.length === 10 && (!typed || outOfRange(typed));

  function focusGrid(iso = focused) {
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-date="${iso}"]`)?.focus();
  }

  // Navegação por teclado na grade: o foco acompanha o dia logo após a renderização
  // (antes do próximo Enter), só quando o foco já está na grade.
  useEffect(() => {
    if (open && gridRef.current?.contains(document.activeElement)) focusGrid(focused);
  });

  function openFromInput() {
    if (open || disabled) return;
    keepFocusInInput.current = true;
    setFocused(value ?? todayIso());
    setOpen(true);
  }

  function select(iso: string) {
    if (outOfRange(iso)) return;
    onChange(iso);
    setText(formatIsoDate(iso));
    setOpen(false);
  }

  function onType(raw: string) {
    const next = mask(raw);
    setText(next);
    if (!next) {
      if (value !== null) onChange(null);
      return;
    }
    const iso = parseBrDate(next);
    if (iso && !outOfRange(iso)) {
      setFocused(iso);
      if (iso !== value) onChange(iso);
    }
  }

  /** Saiu do componente (nem campo nem calendário): texto incompleto ou inválido volta ao valor. */
  function onBlur(event: FocusEvent) {
    const next = event.relatedTarget as Node | null;
    if (next && (wrapperRef.current?.contains(next) || contentRef.current?.contains(next))) return;
    setOpen(false);
    if (parseBrDate(text) !== value) setText(formatIsoDate(value));
  }

  function onInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        keepFocusInInput.current = false;
        setFocused(value ?? todayIso());
        setOpen(true);
      } else focusGrid();
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === "Enter" && open) {
      event.preventDefault();
      setOpen(false);
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    const moves: Record<string, () => Date> = {
      ArrowLeft: () => addDays(focusedDate, -1),
      ArrowRight: () => addDays(focusedDate, 1),
      ArrowUp: () => addDays(focusedDate, -7),
      ArrowDown: () => addDays(focusedDate, 7),
      PageUp: () => addMonths(focusedDate, -1),
      PageDown: () => addMonths(focusedDate, 1),
      Home: () => addDays(focusedDate, -focusedDate.getUTCDay()),
      End: () => addDays(focusedDate, 6 - focusedDate.getUTCDay()),
    };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      setFocused(toIso(move()));
    }
  }

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (next) setFocused(value ?? todayIso());
        setOpen(next);
      }}
    >
      <Popover.Anchor asChild>
        <div ref={wrapperRef} className="relative flex items-center">
          <Popover.Trigger asChild disabled={disabled}>
            <button
              type="button"
              aria-label={value ? `Abrir calendário (${FULL.format(fromIso(value))})` : "Abrir calendário"}
              onClick={() => {
                keepFocusInInput.current = false;
              }}
              className="absolute left-1.5 flex size-8 items-center justify-center rounded-full text-neutral-500 hover:bg-purple-50 hover:text-purple-600 focus-visible:outline-2 focus-visible:outline-purple-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <CalendarDays aria-hidden className="size-[18px]" />
            </button>
          </Popover.Trigger>
          <input
            ref={inputRef}
            id={id}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={10}
            placeholder={placeholder}
            value={text}
            disabled={disabled}
            aria-invalid={invalid || textInvalid || undefined}
            onChange={(e) => onType(e.target.value)}
            onClick={openFromInput}
            onKeyDown={onInputKeyDown}
            onBlur={onBlur}
            className={cn(controlBase, controlState(invalid || textInvalid), "h-11 pl-11 pr-3.5 tabular-nums")}
            {...aria}
          />
        </div>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          ref={contentRef}
          align="start"
          sideOffset={6}
          className="z-50 w-[300px] rounded-lg border border-line bg-white p-4 shadow-lg"
          aria-label="Escolher data"
          onOpenAutoFocus={(e) => {
            // Pelo ícone, o foco vai direto para o dia selecionado (ou hoje); pelo campo, continua no texto.
            e.preventDefault();
            if (!keepFocusInInput.current) focusGrid();
          }}
          onCloseAutoFocus={(e) => {
            // Aberto pelo campo: o foco volta ao texto, não ao ícone.
            if (keepFocusInInput.current) {
              e.preventDefault();
              inputRef.current?.focus();
            }
          }}
          onInteractOutside={(e) => {
            // Clicar no próprio campo não fecha o calendário.
            if (wrapperRef.current?.contains(e.target as Node)) e.preventDefault();
          }}
          onBlur={onBlur}
        >
          <div className="mb-3 flex items-center justify-between">
            <button type="button" onClick={() => setFocused(toIso(addMonths(focusedDate, -1)))} className="rounded-full p-1.5 text-neutral-700 hover:bg-purple-50" aria-label="Mês anterior">
              <ChevronLeft className="size-4" aria-hidden />
            </button>
            <p className="text-body-sm font-semibold text-neutral-900" aria-live="polite">
              {capitalize(MONTH.format(monthStart))}
            </p>
            <button type="button" onClick={() => setFocused(toIso(addMonths(focusedDate, 1)))} className="rounded-full p-1.5 text-neutral-700 hover:bg-purple-50" aria-label="Próximo mês">
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>
          <table ref={gridRef} role="grid" className="w-full border-collapse text-center" onKeyDown={onKeyDown}>
            <thead>
              <tr>
                {WEEKDAYS.map((d, i) => (
                  <th key={i} scope="col" abbr={WEEKDAY_NAMES[i]} className="pb-2 text-caption font-medium text-neutral-500">
                    {d}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((week, w) => (
                <tr key={w}>
                  {week.map((d) => {
                    const iso = toIso(d);
                    const inMonth = d.getUTCMonth() === monthStart.getUTCMonth();
                    const isSelected = iso === value;
                    const isToday = iso === todayIso();
                    const disabledDay = outOfRange(iso);
                    return (
                      <td key={iso} className="p-0.5" role="gridcell" aria-selected={isSelected}>
                        <button
                          type="button"
                          data-date={iso}
                          tabIndex={iso === focused ? 0 : -1}
                          disabled={disabledDay}
                          aria-current={isToday ? "date" : undefined}
                          aria-label={FULL.format(d)}
                          onClick={() => select(iso)}
                          className={cn(
                            "mx-auto flex size-9 items-center justify-center rounded-full text-body-sm transition-colors focus-visible:outline-2 focus-visible:outline-purple-500",
                            inMonth ? "text-neutral-800" : "text-neutral-400",
                            isSelected ? "bg-purple-500 font-semibold text-white" : "hover:bg-purple-50",
                            isToday && !isSelected && "font-semibold text-purple-600 ring-1 ring-purple-300",
                            disabledDay && "cursor-not-allowed opacity-40 hover:bg-transparent",
                          )}
                        >
                          {d.getUTCDate()}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 flex justify-between border-t border-line pt-3">
            <button
              type="button"
              className="text-caption font-medium text-neutral-600 hover:underline"
              onClick={() => {
                onChange(null);
                setText("");
                setOpen(false);
              }}
            >
              Limpar
            </button>
            <button type="button" className="text-caption font-medium text-purple-600 hover:underline" onClick={() => select(todayIso())}>
              Hoje
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
