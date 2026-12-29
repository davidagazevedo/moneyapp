import { addMonths } from "@/utils";
import { supabase } from "../lib/supabase";

export type Origin =
  | "lancadas"
  | "compartilhadas"
  | "projetos"
  | "cartoes"
  | "emprestimos";
export const ORIGINS: Origin[] = [
  "lancadas",
  "compartilhadas",
  "projetos",
  "cartoes",
  "emprestimos",
];
export const ORIGIN_LABEL: Record<Origin, string> = {
  lancadas: "Despesas lançadas",
  compartilhadas: "Contas compartilhadas",
  projetos: "Projetos",
  cartoes: "Cartões",
  emprestimos: "Empréstimos",
};

export type Cat = {
  key: string;
  name: string;
  monthly: number[];
  origin: Record<Origin, number[]>;
};
export type ExpenseAll = { months: string[]; cats: Cat[] };

type Res<T> = { data: T[] | null; error: { message: string } | null };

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

// Todas as categorias de despesa, mês a mês, a partir de "start"
export async function loadExpenseAll(
  start: string,
  count: number,
): Promise<ExpenseAll> {
  const months = Array.from({ length: count }, (_, k) => addMonths(start, k));
  const end = addMonths(start, count);
  const idx = new Map(months.map((m, i) => [m, i]));
  const at = (iso: string) => idx.get(iso.slice(0, 7) + "-01");

  type Pv = {
    planned_entry_id: string;
    type_id: string;
    category_id: string | null;
    planned_date: string;
    planned_cents: number;
  };
  type Ins = {
    category_id: string | null;
    amount_cents: number;
    due_month: string;
    card_id: string;
  };
  type Cr = {
    category_id: string | null;
    amount_cents: number;
    invoice_month: string;
    card_id: string;
  };

  const [tp, ct, cd, pv, pj, sb, ins, cr, py] = await Promise.all([
    supabase.from("transaction_types").select("id,effect"),
    supabase.from("categories").select("id,name"),
    supabase.from("credit_cards").select("id").eq("archived", false),
    fetchAll<Pv>(
      (a, b) =>
        supabase
          .from("planned_vs_actual")
          .select(
            "planned_entry_id,type_id,category_id,planned_date,planned_cents",
          )
          .gte("planned_date", start)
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
          .gte("planned_date", start)
          .lt("planned_date", end)
          .order("id")
          .range(a, b) as unknown as PromiseLike<Res<{ id: string }>>,
    ),
    fetchAll<{ planned_entry_id: string }>(
      (a, b) =>
        supabase
          .from("shared_bill_items")
          .select("planned_entry_id")
          .not("planned_entry_id", "is", null)
          .gte("due_date", start)
          .lt("due_date", end)
          .order("id")
          .range(a, b) as unknown as PromiseLike<
          Res<{ planned_entry_id: string }>
        >,
    ),
    fetchAll<Ins>(
      (a, b) =>
        supabase
          .from("card_installments")
          .select("category_id,amount_cents,due_month,card_id")
          .gte("due_month", start)
          .lt("due_month", end)
          .order("purchase_id")
          .order("number")
          .range(a, b) as unknown as PromiseLike<Res<Ins>>,
    ),
    fetchAll<Cr>(
      (a, b) =>
        supabase
          .from("card_credits")
          .select("category_id,amount_cents,invoice_month,card_id")
          .gte("invoice_month", start)
          .lt("invoice_month", end)
          .order("id")
          .range(a, b) as unknown as PromiseLike<Res<Cr>>,
    ),
    supabase
      .from("third_party_payables")
      .select("due_month,owed_cents")
      .gte("due_month", start)
      .lt("due_month", end),
  ]);
  const err = tp.error ?? ct.error ?? cd.error ?? py.error;
  if (err) throw new Error(err.message);

  const effect = new Map(
    (tp.data as { id: string; effect: 1 | -1 }[]).map((x) => [x.id, x.effect]),
  );
  const names = new Map(
    (ct.data as { id: string; name: string }[]).map((x) => [x.id, x.name]),
  );
  const activeCards = new Set((cd.data as { id: string }[]).map((x) => x.id));
  const projSet = new Set(pj.map((x) => x.id));
  const sharedSet = new Set(sb.map((x) => x.planned_entry_id));

  const zeros = () => months.map(() => 0);
  const acc = new Map<string, Cat>();
  function add(key: string, name: string, o: Origin, i: number, cents: number) {
    let c = acc.get(key);
    if (!c) {
      c = {
        key,
        name,
        monthly: zeros(),
        origin: {
          lancadas: zeros(),
          compartilhadas: zeros(),
          projetos: zeros(),
          cartoes: zeros(),
          emprestimos: zeros(),
        },
      };
      acc.set(key, c);
    }
    c.monthly[i] += cents;
    c.origin[o][i] += cents;
  }
  const catKey = (id: string | null) => id ?? "none";
  const catName = (id: string | null) =>
    id ? (names.get(id) ?? "Categoria") : "Sem categoria";

  for (const p of pv) {
    const i = at(p.planned_date);
    if (i === undefined || effect.get(p.type_id) !== -1) continue;
    const o: Origin = projSet.has(p.planned_entry_id)
      ? "projetos"
      : sharedSet.has(p.planned_entry_id)
        ? "compartilhadas"
        : "lancadas";
    add(catKey(p.category_id), catName(p.category_id), o, i, p.planned_cents);
  }
  for (const x of ins) {
    const i = at(x.due_month);
    if (i === undefined || !activeCards.has(x.card_id)) continue;
    add(
      catKey(x.category_id),
      catName(x.category_id),
      "cartoes",
      i,
      x.amount_cents,
    );
  }
  for (const x of cr) {
    const i = at(x.invoice_month);
    if (i === undefined || !activeCards.has(x.card_id)) continue;
    add(
      catKey(x.category_id),
      catName(x.category_id),
      "cartoes",
      i,
      -x.amount_cents,
    );
  }
  for (const y of py.data as { due_month: string; owed_cents: number }[]) {
    const i = at(y.due_month);
    if (i !== undefined)
      add("loans", "Empréstimos", "emprestimos", i, y.owed_cents);
  }

  return { months, cats: [...acc.values()] };
}
