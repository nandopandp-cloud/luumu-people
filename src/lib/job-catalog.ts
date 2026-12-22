/** Cargos e níveis aceitos no cadastro de colaborador (lista fixa, em ordem). */
export const POSITION_NAMES = ["Assistente", "Analista", "Product Owner", "Product Manager", "Coordenador", "Gerente"] as const;
export const JOB_LEVEL_NAMES = ["Estagiário", "Júnior", "Pleno", "Sênior", "Liderança", "Coordenador", "Gerente"] as const;
export type PositionName = (typeof POSITION_NAMES)[number];
export type JobLevelName = (typeof JOB_LEVEL_NAMES)[number];
/** Cargos de gestão (marcados como gerenciais no cadastro de cargos). */
export const MANAGERIAL_POSITIONS: readonly PositionName[] = ["Coordenador", "Gerente"];

/**
 * Níveis de senioridade de cada cargo de produto. Cargos fora deste mapa aceitam
 * qualquer nível da lista (regra anterior, mantida).
 */
export const POSITION_LEVELS: Partial<Record<PositionName, readonly JobLevelName[]>> = {
  "Product Owner": ["Júnior", "Pleno", "Sênior"],
  "Product Manager": ["Júnior", "Pleno", "Sênior"],
};

/** Níveis aceitos para o cargo (todos, se o cargo não restringe). */
export function levelsForPosition(position: string | null | undefined): readonly JobLevelName[] {
  return (position && POSITION_LEVELS[position as PositionName]) || JOB_LEVEL_NAMES;
}

/** O nível combina com o cargo? Cargos sem restrição aceitam qualquer nível. */
export function isLevelAllowed(position: string | null | undefined, level: string | null | undefined): boolean {
  if (!position || !level) return true;
  return levelsForPosition(position).includes(level as JobLevelName);
}
