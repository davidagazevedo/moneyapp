import { addMonths, monthStartISO, todayISO } from "@/utils";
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

export type Agg = { planned: number; done: number; rem: number };
export type AccRow = { id: string; name: string; cents: number };

export type PlanData = {
  months: string[];
  blocks: Record<BlockId, Agg[]>;
  resPlanned: number[];
  resDone: number[];
  resProjected: number[];
  resRem: number[];
  hasBalance: boolean;
  opening: number[];
  final: number[];
  other: number[];
  accRows: AccRow[];
  accAdj: number;
  // saldo atual das reservas e investimentos ativos
  resNow: number;
  // só no mês corrente e só com withReserves ligado; nos demais meses fica 0
  resFinal: number[];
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
  realized_cents: number;
};

function monthsBetween(a: string, b: string): number {
  const [ya, ma] = a.split("-").map(Number);
  const [yb, mb] = b.split("-").map(Number);
  return (yb - ya) * 12 + (mb - ma);
}

// Fonte única dos números do Planejamento e da tabela do Painel
export async function loadPlanningData(
  startMonth: string,
  count: number,
  withBalance: boolean,
  withReserves = false,
): Promise<PlanData> {
  const months = Array.from({ length: count }, (_, k) =>
    addMonths(startMonth, k),
  );
  const end = addMonths(startMonth, count);
  const idx = new Map(months.map((m, i) => [m, i]));
  const at = (iso: string) => idx.get(iso.slice(0, 7) + "-01");
  const mk = (): Agg[] => months.map(() => ({ planned: 0, done: 0, rem: 0 }));
  const blocks: Record<BlockId, Agg[]> = {
    receitas: mk(),
    despesas: mk(),
    cartoes: mk(),
    emprestimos: mk(),
    projetos: mk(),
    reservas: mk(),
  };
  function add(list: Agg[], i: number, planned: number, done: number, k = 1) {
    list[i].planned += k * planned;
    list[i].done += k * done;
    list[i].rem += k * Math.max(planned - done, 0);
  }

  const [tp, pv, pj, iv, rv, py, dp] = await Promise.all([
    supabase.from("transaction_types").select("id,effect"),
    fetchAll<Pv>(
      (a, b) =>
        supabase
          .from("planned_vs_actual")
          .select(
            "planned_entry_id,type_id,planned_date,planned_cents,realized_cents",
          )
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
      .select("due_month,total_cents,paid_cents")
      .eq("card_archived", false)
      .gte("due_month", startMonth)
      .lt("due_month", end),
    supabase
      .from("third_party_receivables")
      .select("due_month,owed_cents,received_cents")
      .gte("due_month", startMonth)
      .lt("due_month", end),
    supabase
      .from("third_party_payables")
      .select("due_month,owed_cents,paid_cents")
      .gte("due_month", startMonth)
      .lt("due_month", end),
    supabase
      .from("planned_deposits_vs_actual")
      .select("month,planned_cents,realized_cents")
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
      add(
        blocks.projetos,
        i,
        p.planned_cents,
        p.realized_cents,
        eff === 1 ? -1 : 1,
      );
    else if (eff === 1)
      add(blocks.receitas, i, p.planned_cents, p.realized_cents);
    else add(blocks.despesas, i, p.planned_cents, p.realized_cents);
  }
  for (const r of rv.data as {
    due_month: string;
    owed_cents: number;
    received_cents: number;
  }[]) {
    const i = at(r.due_month);
    if (i !== undefined)
      add(blocks.receitas, i, r.owed_cents, r.received_cents);
  }
  for (const c of iv.data as {
    due_month: string;
    total_cents: number;
    paid_cents: number;
  }[]) {
    const i = at(c.due_month);
    if (i !== undefined)
      add(blocks.cartoes, i, Math.max(c.total_cents, 0), c.paid_cents);
  }
  for (const y of py.data as {
    due_month: string;
    owed_cents: number;
    paid_cents: number;
  }[]) {
    const i = at(y.due_month);
    if (i !== undefined) add(blocks.emprestimos, i, y.owed_cents, y.paid_cents);
  }
  for (const d of dp.data as {
    month: string;
    planned_cents: number;
    realized_cents: number;
  }[]) {
    const i = at(d.month);
    if (i !== undefined)
      add(blocks.reservas, i, d.planned_cents, d.realized_cents);
  }

  const outs: BlockId[] = [
    "despesas",
    "cartoes",
    "emprestimos",
    "projetos",
    "reservas",
  ];
  const sumOut = (i: number, f: keyof Agg) =>
    outs.reduce((s, id) => s + blocks[id][i][f], 0);
  const resPlanned = months.map(
    (_, i) => blocks.receitas[i].planned - sumOut(i, "planned"),
  );
  const resDone = months.map(
    (_, i) => blocks.receitas[i].done - sumOut(i, "done"),
  );
  const resRem = months.map(
    (_, i) => blocks.receitas[i].rem - sumOut(i, "rem"),
  );
  const resProjected = months.map(
    (_, i) =>
      blocks.receitas[i].done +
      blocks.receitas[i].rem -
      (sumOut(i, "done") + sumOut(i, "rem")),
  );

  const out: PlanData = {
    months,
    blocks,
    resPlanned,
    resDone,
    resProjected,
    resRem,
    hasBalance: false,
    opening: months.map(() => 0),
    final: months.map(() => 0),
    other: months.map(() => 0),
    accRows: [],
    accAdj: 0,
    resNow: 0,
    resFinal: months.map(() => 0),
  };
  if (!withBalance) return out;

  // ---------- saldos ----------
  const cur = monthStartISO(todayISO());
  const last = months[months.length - 1];
  const futureCount = last >= cur ? monthsBetween(cur, last) + 1 : 0;
  if (futureCount > 120) return out;

  const pastIdx = months
    .map((m, i) => (m < cur ? i : -1))
    .filter((i) => i >= 0);
  const [pr, ab, rb, ...past] = await Promise.all([
    futureCount > 0
      ? supabase.rpc("dashboard_projection", { p_months: futureCount })
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from("account_balances")
      .select("account_id,name,balance_cents,archived"),
    supabase.from("reserve_balances").select("balance_cents,archived"),
    ...pastIdx.map((i) =>
      supabase.rpc("dashboard_month_accounts", { p_month: months[i] }),
    ),
  ]);
  const e2 =
    pr.error ?? ab.error ?? rb.error ?? past.find((p) => p.error)?.error;
  if (e2) throw new Error(e2.message);

  const nowRows: AccRow[] = (
    ab.data as {
      account_id: string;
      name: string;
      balance_cents: number;
      archived: boolean;
    }[]
  )
    .filter((a) => !a.archived)
    .map((a) => ({ id: a.account_id, name: a.name, cents: a.balance_cents }));
  const nowBal = nowRows.reduce((s, a) => s + a.cents, 0);
  const resNow = (rb.data as { balance_cents: number; archived: boolean }[])
    .filter((x) => !x.archived)
    .reduce((s, x) => s + x.balance_cents, 0);
  out.resNow = resNow;
  const proj = new Map(
    ((pr.data ?? []) as { month: string; balance_cents: number }[]).map((r) => [
      r.month,
      r.balance_cents,
    ]),
  );

  months.forEach((m, i) => {
    if (m < cur) {
      const rows = (
        (past[pastIdx.indexOf(i)].data ?? []) as {
          account_id: string;
          name: string;
          archived: boolean;
          opening_cents: number;
          closing_cents: number;
        }[]
      ).filter((a) => !a.archived);
      out.opening[i] = rows.reduce((s, a) => s + a.opening_cents, 0);
      out.final[i] = rows.reduce((s, a) => s + a.closing_cents, 0);
      out.other[i] = out.final[i] - (out.opening[i] + resDone[i]);
      if (i === 0)
        out.accRows = rows.map((a) => ({
          id: a.account_id,
          name: a.name,
          cents: a.opening_cents,
        }));
    } else {
      const prev = proj.get(addMonths(m, -1));
      out.opening[i] = m === cur ? nowBal : (prev ?? 0);
      out.final[i] = proj.get(m) ?? 0;
      out.other[i] = out.final[i] - (out.opening[i] + resRem[i]);
      if (i === 0) {
        out.accRows = nowRows;
        out.accAdj = out.opening[0] - nowBal;
      }
    }
  });

  // Reservas como dinheiro disponível: entram no mês corrente e seguem
  // encadeadas nos meses seguintes pelo saldo inicial (sem somar de novo).
  if (withReserves) {
    months.forEach((m, i) => {
      if (m < cur) return;
      out.opening[i] += resNow;
      out.final[i] += resNow;
      if (m === cur) out.resFinal[i] = resNow;
    });
  }

  out.hasBalance = true;
  return out;
}
