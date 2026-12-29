import { addMonths } from "@/utils";
import { supabase } from "../lib/supabase";

export type BlockId =
  | "receitas"
  | "despesas"
  | "cartoes"
  | "emprestimos"
  | "projetos"
  | "reservas";
export const BLOCK_IDS: BlockId[] = [
  "receitas",
  "despesas",
  "cartoes",
  "emprestimos",
  "projetos",
  "reservas",
];

export type PlanTotals = {
  months: string[];
  blocks: Record<BlockId, number[]>;
  result: number[];
};

type Res<T> = {
  data: T[] | null;
  error: { message: string; code?: string } | null;
};

// O Supabase devolve no máximo 1000 linhas por consulta: lê em páginas
async function fetchAll<T>(
  build: (from: number, to: number) => PromiseLike<Res<T>>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const r = await build(from, from + 999);
    if (r.error) throw new Error(r.error.message);
    const rows = r.data ?? [];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

type Pv = {
  planned_entry_id: string;
  type_id: string;
  planned_date: string;
  planned_cents: number;
};

// Totais orçados por bloco e por mês, com a mesma classificação do Planejamento
export async function loadPlanningTotals(
  startMonth: string,
  count: number,
): Promise<PlanTotals> {
  const months = Array.from({ length: count }, (_, k) =>
    addMonths(startMonth, k),
  );
  const end = addMonths(startMonth, count);
  const idx = new Map(months.map((m, i) => [m, i]));
  const at = (iso: string) => idx.get(iso.slice(0, 7) + "-01");
  const zero = () => months.map(() => 0);
  const blocks: Record<BlockId, number[]> = {
    receitas: zero(),
    despesas: zero(),
    cartoes: zero(),
    emprestimos: zero(),
    projetos: zero(),
    reservas: zero(),
  };

  const [tp, pv, pj, iv, rv, py, dp] = await Promise.all([
    supabase.from("transaction_types").select("id,effect"),
    fetchAll<Pv>(
      (a, b) =>
        supabase
          .from("planned_vs_actual")
          .select("planned_entry_id,type_id,planned_date,planned_cents")
          .gte("planned_date", startMonth)
          .lt("planned_date", end)
          .order("planned_date")
          .order("planned_entry_id")
          .range(a, b) as unknown as PromiseLike<Res<Pv>>,
    ),
    fetchAll<{ id: string }>(
      (a, b) =>
        supabase
          .from("planned_entries")
          .select("id")
          .not("project_id", "is", null)
          .gte("planned_date", startMonth)
          .lt("planned_date", end)
          .order("id")
          .range(a, b) as unknown as PromiseLike<Res<{ id: string }>>,
    ),
    supabase
      .from("card_invoices")
      .select("due_month,total_cents")
      .eq("card_archived", false)
      .gte("due_month", startMonth)
      .lt("due_month", end),
    supabase
      .from("third_party_receivables")
      .select("due_month,owed_cents")
      .gte("due_month", startMonth)
      .lt("due_month", end),
    supabase
      .from("third_party_payables")
      .select("due_month,owed_cents")
      .gte("due_month", startMonth)
      .lt("due_month", end),
    supabase
      .from("planned_deposits_vs_actual")
      .select("month,planned_cents")
      .gte("month", startMonth)
      .lt("month", end),
  ]);
  const err = tp.error ?? iv.error ?? rv.error ?? py.error ?? dp.error;
  if (err) throw new Error(err.message);

  const effect = new Map(
    (tp.data as { id: string; effect: 1 | -1 }[]).map((x) => [x.id, x.effect]),
  );
  const projSet = new Set(pj.map((x) => x.id));

  for (const p of pv) {
    const i = at(p.planned_date);
    if (i === undefined) continue;
    const eff = effect.get(p.type_id);
    if (projSet.has(p.planned_entry_id))
      blocks.projetos[i] += (eff === 1 ? -1 : 1) * p.planned_cents;
    else if (eff === 1) blocks.receitas[i] += p.planned_cents;
    else blocks.despesas[i] += p.planned_cents;
  }
  for (const r of rv.data as { due_month: string; owed_cents: number }[]) {
    const i = at(r.due_month);
    if (i !== undefined) blocks.receitas[i] += r.owed_cents;
  }
  for (const c of iv.data as { due_month: string; total_cents: number }[]) {
    const i = at(c.due_month);
    if (i !== undefined) blocks.cartoes[i] += Math.max(c.total_cents, 0);
  }
  for (const y of py.data as { due_month: string; owed_cents: number }[]) {
    const i = at(y.due_month);
    if (i !== undefined) blocks.emprestimos[i] += y.owed_cents;
  }
  for (const d of dp.data as { month: string; planned_cents: number }[]) {
    const i = at(d.month);
    if (i !== undefined) blocks.reservas[i] += d.planned_cents;
  }

  const result = months.map(
    (_, i) =>
      blocks.receitas[i] -
      (blocks.despesas[i] +
        blocks.cartoes[i] +
        blocks.emprestimos[i] +
        blocks.projetos[i] +
        blocks.reservas[i]),
  );
  return { months, blocks, result };
}
