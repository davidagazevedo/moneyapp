import {
  ActionSheet,
  SheetAction,
  SheetState,
  TapRow,
} from "@/components/actions";
import { AlertaSaldo } from "@/components/alerta-saldo";
import { DateField } from "@/components/date-field";
import { MonthNav } from "@/components/month-nav";
import {
  Ajuda,
  Btn,
  Card,
  Chip,
  confirmAction,
  ErrorText,
  Field,
  Muted,
  Screen,
  Title,
} from "@/components/ui";
import { Agg, BLOCK_IDS, loadPlanningData, PlanData } from "@/planning-data";
import { useTheme } from "@/theme";
import {
  addMonths,
  addMonthsKeepDay,
  centsToInput,
  defaultDateFor,
  formatCents,
  formatDateBR,
  friendlyError,
  monthLabel,
  monthStartISO,
  nextMonthStart,
  parseDateBR,
  parseMoneyToCents,
  todayISO,
} from "@/utils";
import { Ionicons } from "@expo/vector-icons";
import { Href, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { supabase } from "../../../lib/supabase";

type Account = { id: string; name: string; archived: boolean };
type TType = { id: string; name: string; effect: 1 | -1; archived: boolean };
type Cat = { id: string; name: string; type_id: string; archived: boolean };
type Pv = {
  planned_entry_id: string;
  type_id: string;
  category_id: string | null;
  account_id: string | null;
  description: string;
  planned_date: string;
  planned_cents: number;
  realized_cents: number;
  transactions_count: number;
  series_id: string | null;
  card_purchase_id: string | null;
  original_cents: number;
};
type Inv = {
  card_id: string;
  card_name: string;
  due_date: string;
  total_cents: number;
  paid_cents: number;
};
type Rec = {
  source: "card" | "shared" | "loan";
  source_id: string;
  ref_id: string;
  person_id: string;
  person_name: string;
  title: string;
  due_date: string;
  owed_cents: number;
  received_cents: number;
};
type Pay = {
  loan_id: string;
  installment_id: string;
  person_name: string;
  title: string;
  due_date: string;
  owed_cents: number;
  paid_cents: number;
};
type Dep = {
  planned_deposit_id: string;
  reserve_id: string;
  description: string;
  planned_date: string;
  planned_cents: number;
  realized_cents: number;
};
type Item = {
  key: string;
  pid?: string;
  title: string;
  sub: string;
  date: string;
  planned: number;
  done: number;
  neg?: boolean;
  doneLabel: string;
  actions: SheetAction[];
};
type Block = { id: string; title: string; items: Item[] };

const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;
const ZERO: Agg = { planned: 0, done: 0, rem: 0 };
const TEAL = "#14B8A6";

function uuid4(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export default function Planejamento() {
  const t = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ month?: string; block?: string }>();
  const curMonth = monthStartISO(todayISO());
  const [month, setMonth] = useState(
    params.month && /^\d{4}-\d{2}-01$/.test(params.month)
      ? params.month
      : curMonth,
  );
  const [withRes, setWithRes] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [types, setTypes] = useState<TType[]>([]);
  const [cats, setCats] = useState<Cat[]>([]);
  const [pvs, setPvs] = useState<Pv[]>([]);
  const [projMap, setProjMap] = useState<Map<string, string>>(new Map());
  const [projNames, setProjNames] = useState<Map<string, string>>(new Map());
  const [sharedSet, setSharedSet] = useState<Set<string>>(new Set());
  const [invs, setInvs] = useState<Inv[]>([]);
  const [recs, setRecs] = useState<Rec[]>([]);
  const [pays, setPays] = useState<Pay[]>([]);
  const [deps, setDeps] = useState<Dep[]>([]);
  const [resNames, setResNames] = useState<Map<string, string>>(new Map());
  const [resBalance, setResBalance] = useState(0);
  const [data, setData] = useState<PlanData | null>(null);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<SheetState>(null);
  const [open, setOpen] = useState<Record<string, boolean>>(
    params.block ? { [params.block]: true } : {},
  );

  // formulário de previsto. mode: null | "new" | id em edição
  const [mode, setMode] = useState<string | null>(null);
  const [desc, setDesc] = useState("");
  const [typeId, setTypeId] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(formatDateBR(defaultDateFor(month)));
  const [repeat, setRepeat] = useState("1");
  const [seriesId, setSeriesId] = useState<string | null>(null);
  const [scope, setScope] = useState<"one" | "following">("one");

  // lançar na conta (baixa de um previsto)
  const [launch, setLaunch] = useState<Pv | null>(null);
  const [lAcc, setLAcc] = useState("");
  const [lAmount, setLAmount] = useState("");
  const [lDate, setLDate] = useState(formatDateBR(todayISO()));
  const [lDesc, setLDesc] = useState("");

  const load = useCallback(async () => {
    const next = nextMonthStart(month);
    const [ac, tp, ct, pl, pe, pj, sb, iv, rv, pv, dp, rs, rb] =
      await Promise.all([
        supabase.from("accounts").select("id,name,archived").order("name"),
        supabase
          .from("transaction_types")
          .select("id,name,effect,archived")
          .order("name"),
        supabase
          .from("categories")
          .select("id,name,type_id,archived")
          .order("name"),
        supabase
          .from("planned_vs_actual")
          .select(
            "planned_entry_id,type_id,category_id,account_id,description,planned_date,planned_cents,realized_cents,transactions_count,series_id,card_purchase_id,original_cents",
          )
          .gte("planned_date", month)
          .lt("planned_date", next)
          .order("planned_date")
          .order("description"),
        supabase
          .from("planned_entries")
          .select("id,project_id")
          .not("project_id", "is", null)
          .gte("planned_date", month)
          .lt("planned_date", next),
        supabase.from("projects").select("id,name"),
        supabase
          .from("shared_bill_items")
          .select("planned_entry_id")
          .not("planned_entry_id", "is", null)
          .gte("due_date", month)
          .lt("due_date", next),
        supabase
          .from("card_invoices")
          .select("card_id,card_name,due_date,total_cents,paid_cents")
          .eq("due_month", month)
          .eq("card_archived", false)
          .order("due_date"),
        supabase
          .from("third_party_receivables")
          .select(
            "source,source_id,ref_id,person_id,person_name,title,due_date,owed_cents,received_cents",
          )
          .eq("due_month", month)
          .order("due_date")
          .order("person_name"),
        supabase
          .from("third_party_payables")
          .select(
            "loan_id,installment_id,person_name,title,due_date,owed_cents,paid_cents",
          )
          .eq("due_month", month)
          .order("due_date"),
        supabase
          .from("planned_deposits_vs_actual")
          .select(
            "planned_deposit_id,reserve_id,description,planned_date,planned_cents,realized_cents",
          )
          .eq("month", month)
          .order("planned_date"),
        supabase.from("reserves").select("id,name"),
        supabase.from("reserve_balances").select("balance_cents,archived"),
      ]);
    const err =
      ac.error ??
      tp.error ??
      ct.error ??
      pl.error ??
      pe.error ??
      pj.error ??
      sb.error ??
      iv.error ??
      rv.error ??
      pv.error ??
      dp.error ??
      rs.error ??
      rb.error;
    if (err) return setError(friendlyError(err));
    setAccounts(ac.data as Account[]);
    setTypes(tp.data as TType[]);
    setCats(ct.data as Cat[]);
    setPvs(pl.data as Pv[]);
    setProjMap(
      new Map(
        (pe.data as { id: string; project_id: string }[]).map((x) => [
          x.id,
          x.project_id,
        ]),
      ),
    );
    setProjNames(
      new Map(
        (pj.data as { id: string; name: string }[]).map((x) => [x.id, x.name]),
      ),
    );
    setSharedSet(
      new Set(
        (sb.data as { planned_entry_id: string }[]).map(
          (x) => x.planned_entry_id,
        ),
      ),
    );
    setInvs(iv.data as Inv[]);
    setRecs(rv.data as Rec[]);
    setPays(pv.data as Pay[]);
    setDeps(dp.data as Dep[]);
    setResNames(
      new Map(
        (rs.data as { id: string; name: string }[]).map((x) => [x.id, x.name]),
      ),
    );
    setResBalance(
      (rb.data as { balance_cents: number; archived: boolean }[])
        .filter((x) => !x.archived)
        .reduce((s, x) => s + x.balance_cents, 0),
    );

    // totais, resultado e saldos: mesma função usada pela tabela do Painel
    try {
      setData(await loadPlanningData(month, 1, true, withRes));
    } catch (e) {
      setData(null);
      setError(friendlyError({ message: String((e as Error).message ?? e) }));
    }
  }, [month, withRes]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (params.month && /^\d{4}-\d{2}-01$/.test(params.month))
      setMonth(params.month);
    if (params.block)
      setOpen((o) => ({ ...o, [params.block as string]: true }));
  }, [params.month, params.block]);

  useEffect(() => {
    if (mode === null) setDate(formatDateBR(defaultDateFor(month)));
  }, [month]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.archived),
    [accounts],
  );
  const activeTypes = useMemo(() => types.filter((x) => !x.archived), [types]);
  const typeMap = useMemo(() => new Map(types.map((x) => [x.id, x])), [types]);
  const accMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a.name])),
    [accounts],
  );
  const catMap = useMemo(
    () => new Map(cats.map((c) => [c.id, c.name])),
    [cats],
  );

  useEffect(() => {
    if (!typeId && activeTypes.length) setTypeId(activeTypes[0].id);
  }, [typeId, activeTypes]);

  // ---------- formulário de previsto ----------
  function resetForm() {
    setMode(null);
    setDesc("");
    setCategoryId(null);
    setAccountId(null);
    setAmount("");
    setRepeat("1");
    setSeriesId(null);
    setScope("one");
    setDate(formatDateBR(defaultDateFor(month)));
    setError("");
  }

  function openNew() {
    resetForm();
    setLaunch(null);
    setMode("new");
  }

  function edit(p: Pv) {
    setLaunch(null);
    setSeriesId(p.series_id);
    setScope("one");
    setMode(p.planned_entry_id);
    setDesc(p.description);
    setTypeId(p.type_id);
    setCategoryId(p.category_id);
    setAccountId(p.account_id);
    setAmount(centsToInput(p.planned_cents));
    setDate(formatDateBR(p.planned_date));
    setRepeat("1");
    setError("");
  }

  async function save() {
    setError("");
    if (!desc.trim()) return setError("Informe a descrição do previsto.");
    if (!typeId) return setError("Escolha o tipo.");
    const cents = parseMoneyToCents(amount);
    if (cents === null || cents <= 0)
      return setError(
        "Informe um valor maior que zero. Use o formato 1.234,56",
      );
    const iso = parseDateBR(date);
    if (!iso) return setError("Data inválida. Use DD/MM/AAAA.");
    const base = {
      type_id: typeId,
      category_id: categoryId,
      account_id: accountId,
      description: desc.trim(),
      amount_cents: cents,
    };
    let result;
    if (mode === "new") {
      const n = parseInt(repeat, 10);
      if (!Number.isInteger(n) || n < 1 || n > 120)
        return setError("Repetição deve ser entre 1 e 120 meses.");
      const sid = n > 1 ? uuid4() : null;
      const rows = Array.from({ length: n }, (_, k) => ({
        ...base,
        planned_date: addMonthsKeepDay(iso, k),
        series_id: sid,
      }));
      result = await supabase.from("planned_entries").insert(rows);
    } else if (scope === "following" && seriesId) {
      result = await supabase.rpc("update_planned_series", {
        p_id: mode,
        p_category: categoryId,
        p_account: accountId,
        p_description: desc.trim(),
        p_amount: cents,
        p_date: iso,
        p_following: true,
      });
    } else {
      result = await supabase
        .from("planned_entries")
        .update({ ...base, planned_date: iso })
        .eq("id", mode!);
    }
    if (result.error) return setError(friendlyError(result.error));
    resetForm();
    if (monthStartISO(iso) !== month) setMonth(monthStartISO(iso));
    else load();
  }

  async function removeOne(p: Pv) {
    const msg = `Excluir o previsto "${p.description}"? Os lançamentos já feitos nele serão mantidos, apenas desvinculados.`;
    if (!(await confirmAction(msg))) return;
    const { error } = await supabase
      .from("planned_entries")
      .delete()
      .eq("id", p.planned_entry_id);
    if (error) setError(friendlyError(error));
    else load();
  }

  async function removeFollowing(p: Pv) {
    const msg = `Excluir "${p.description}" e todos os seguintes da série? Os que já têm lançamento na conta são mantidos.`;
    if (!(await confirmAction(msg))) return;
    const { error } = await supabase.rpc("delete_planned_series", {
      p_id: p.planned_entry_id,
    });
    if (error) setError(friendlyError(error));
    else load();
  }

  function remove(p: Pv) {
    if (!p.series_id) {
      removeOne(p);
      return;
    }
    setSheet({
      title: "Excluir previsto",
      subtitle: `"${p.description}" faz parte de uma série de meses`,
      actions: [
        {
          label: "Excluir só este",
          icon: "trash-outline",
          danger: true,
          onPress: () => removeOne(p),
        },
        {
          label: "Excluir este e os seguintes",
          icon: "trash-outline",
          danger: true,
          onPress: () => removeFollowing(p),
        },
      ],
    });
  }

  // ---------- lançar na conta ----------
  function openLaunch(p: Pv) {
    resetForm();
    setError("");
    setLAcc(p.account_id ?? activeAccounts[0]?.id ?? "");
    setLAmount(centsToInput(Math.max(p.planned_cents - p.realized_cents, 0)));
    setLDate(formatDateBR(todayISO()));
    setLDesc(p.description);
    setLaunch(p);
  }

  async function saveLaunch() {
    if (!launch) return;
    setError("");
    if (!lAcc) return setError("Escolha a conta.");
    const cents = parseMoneyToCents(lAmount);
    if (cents === null || cents <= 0)
      return setError(
        "Informe um valor maior que zero. Use o formato 1.234,56",
      );
    const iso = parseDateBR(lDate);
    if (!iso) return setError("Data inválida. Use DD/MM/AAAA.");
    const { error } = await supabase.from("transactions").insert({
      account_id: lAcc,
      type_id: launch.type_id,
      category_id: launch.category_id,
      planned_entry_id: launch.planned_entry_id,
      amount_cents: cents,
      date: iso,
      description: lDesc.trim() || null,
    });
    if (error) return setError(friendlyError(error));
    setLaunch(null);
    load();
  }

  async function unlinkCard(p: Pv) {
    const msg = `Desfazer o pagamento no cartão de "${p.description}"? A parcela volta a ficar a pagar.`;
    if (!(await confirmAction(msg))) return;
    const { error } = await supabase.rpc("unlink_planned_card", {
      p_entries: [p.planned_entry_id],
    });
    if (error) setError(friendlyError(error));
    else load();
  }

  // ---------- itens de cada bloco ----------
  function go(href: string): () => void {
    return () => router.push(href as Href);
  }

  function plannedItem(p: Pv): Item {
    const tp = typeMap.get(p.type_id);
    const projectId = projMap.get(p.planned_entry_id);
    const shared = sharedSet.has(p.planned_entry_id);
    const onCard = !!p.card_purchase_id;
    const rem = onCard ? 0 : p.planned_cents - p.realized_cents;
    const acts: SheetAction[] = [];
    if (rem > 0)
      acts.push({
        label: "Lançar na conta",
        icon: "cash-outline",
        onPress: () => openLaunch(p),
      });
    if (shared) {
      acts.push({
        label: "Abrir despesas compartilhadas",
        icon: "people-circle-outline",
        onPress: go("/compartilhadas"),
      });
    } else {
      acts.push({
        label: "Corrigir",
        icon: "create-outline",
        onPress: () => edit(p),
      });
      acts.push({
        label: "Excluir",
        icon: "trash-outline",
        danger: true,
        onPress: () => remove(p),
      });
    }
    if (onCard)
      acts.push({
        label: "Desfazer pagamento no cartão",
        icon: "arrow-undo-outline",
        onPress: () => unlinkCard(p),
      });
    if (projectId)
      acts.push({
        label: "Abrir projeto",
        icon: "bulb-outline",
        onPress: go(`/projetos/${projectId}`),
      });
    const projName = projectId ? projNames.get(projectId) : null;
    return {
      key: `p-${p.planned_entry_id}`,
      pid: p.planned_entry_id,
      title: p.description,
      sub: `${formatDateBR(p.planned_date).slice(0, 5)} · ${tp?.name ?? ""}${
        p.category_id ? ` · ${catMap.get(p.category_id) ?? ""}` : ""
      }${p.account_id ? ` · ${accMap.get(p.account_id) ?? ""}` : ""}${shared ? " · compartilhada" : ""}${
        projName ? ` · ${projName}` : ""
      }`,
      date: p.planned_date,
      planned: onCard ? p.original_cents : p.planned_cents,
      done: onCard ? p.original_cents : p.realized_cents,
      neg: !!projectId && tp?.effect === 1,
      doneLabel: onCard ? "Pago no cartão" : "Lançado",
      actions: acts,
    };
  }

  const incomePlanned: Item[] = [];
  const expensePlanned: Item[] = [];
  const projectPlanned: Item[] = [];
  for (const p of pvs) {
    const it = plannedItem(p);
    if (projMap.has(p.planned_entry_id)) projectPlanned.push(it);
    else if (typeMap.get(p.type_id)?.effect === 1) incomePlanned.push(it);
    else expensePlanned.push(it);
  }

  const recItems: Item[] = recs.map((r) => {
    const what =
      r.source === "card"
        ? "cartão"
        : r.source === "shared"
          ? "compartilhada"
          : "empréstimo";
    const acts: SheetAction[] = [
      {
        label: "Registrar recebimento",
        icon: "cash-outline",
        onPress: go(`/receber/${r.person_id}`),
      },
    ];
    if (r.source === "card")
      acts.push({
        label: "Abrir cartão",
        icon: "card-outline",
        onPress: go(`/cartoes/${r.source_id}`),
      });
    if (r.source === "shared")
      acts.push({
        label: "Abrir despesas compartilhadas",
        icon: "people-circle-outline",
        onPress: go("/compartilhadas"),
      });
    if (r.source === "loan")
      acts.push({
        label: "Abrir empréstimo",
        icon: "swap-horizontal-outline",
        onPress: go(`/emprestimos?open=${r.ref_id}`),
      });
    return {
      key: `r-${r.source}-${r.source_id}-${r.person_id}`,
      title: `${r.person_name} · ${r.title}`,
      sub: `${formatDateBR(r.due_date).slice(0, 5)} · a receber (${what})`,
      date: r.due_date,
      planned: r.owed_cents,
      done: r.received_cents,
      doneLabel: "Recebido",
      actions: acts,
    };
  });

  const cardItems: Item[] = invs.map((v) => ({
    key: `c-${v.card_id}-${v.due_date}`,
    title: `Fatura ${v.card_name}`,
    sub: `vence ${formatDateBR(v.due_date)}`,
    date: v.due_date,
    planned: Math.max(v.total_cents, 0),
    done: v.paid_cents,
    doneLabel: "Paga",
    actions: [
      {
        label: "Abrir cartão para pagar a fatura",
        icon: "card-outline",
        onPress: go(`/cartoes/${v.card_id}`),
      },
    ],
  }));

  const payItems: Item[] = pays.map((p) => ({
    key: `y-${p.installment_id}`,
    title: `${p.person_name} · ${p.title}`,
    sub: `vence ${formatDateBR(p.due_date)} · empréstimo a pagar`,
    date: p.due_date,
    planned: p.owed_cents,
    done: p.paid_cents,
    doneLabel: "Pago",
    actions: [
      {
        label: "Abrir empréstimo",
        icon: "swap-horizontal-outline",
        onPress: go(`/emprestimos?open=${p.loan_id}`),
      },
    ],
  }));

  const depItems: Item[] = deps.map((d) => ({
    key: `d-${d.planned_deposit_id}`,
    title: `${d.description} · ${resNames.get(d.reserve_id) ?? "Reserva"}`,
    sub: `${formatDateBR(d.planned_date).slice(0, 5)} · aporte previsto`,
    date: d.planned_date,
    planned: d.planned_cents,
    done: d.realized_cents,
    doneLabel: "Aportado",
    actions: [
      {
        label: "Abrir Reservas",
        icon: "trending-up-outline",
        onPress: go("/reservas"),
      },
    ],
  }));

  const byDate = (a: Item, b: Item) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
  const income = [...incomePlanned, ...recItems].sort(byDate);

  const blocks: Block[] = [
    { id: "receitas", title: "1 · Receitas", items: income },
    { id: "despesas", title: "2 · Despesas", items: expensePlanned },
    { id: "cartoes", title: "3 · Cartões", items: cardItems.sort(byDate) },
    {
      id: "emprestimos",
      title: "4 · Empréstimos a pagar",
      items: payItems.sort(byDate),
    },
    { id: "projetos", title: "5 · Projetos", items: projectPlanned },
    { id: "reservas", title: "6 · Reservas", items: depItems },
  ];

  // ---------- totais: vêm da função única (a mesma da tabela do Painel) ----------
  const agg = (id: string): Agg =>
    data?.blocks[id as (typeof BLOCK_IDS)[number]]?.[0] ?? ZERO;
  const R = agg("receitas");
  const resPlanned = data?.resPlanned[0] ?? 0;
  const resDone = data?.resDone[0] ?? 0;
  const resProjected = data?.resProjected[0] ?? 0;
  const resRem = data?.resRem[0] ?? 0;
  const Dplanned = R.planned - resPlanned;
  const Drem = R.rem - resRem;
  const bal = data?.hasBalance
    ? { opening: data.opening[0], final: data.final[0], other: data.other[0] }
    : null;
  const accRows = data?.accRows ?? [];
  const accAdj = data?.accAdj ?? 0;
  const isCur = month === curMonth;
  const resShown = withRes && data ? data.resNow : 0;
  const showResBalance = withRes && isCur && !!data;

  // ---------- ajuda (notas) ----------
  const reservasNote =
    withRes && isCur
      ? "6 · Reservas: o saldo atual aparece como dinheiro disponível. Os aportes previstos continuam descontados no saldo final."
      : `6 · Reservas: aportes previstos. Saldo atual em reservas: ${formatCents(resBalance)} (não entra no resultado).`;

  const pageHelp: string[] = [
    "Visão do que vai acontecer. Itens lançados ficam em verde. O acompanhamento do dia a dia é na conta bancária.",
    "1 · Receitas: inclui só a parte que terceiros me devem (cartões, contas compartilhadas e empréstimos que fiz).",
    "2 · Despesas: contas compartilhadas entram pelo total. A parte dos outros está em Receitas.",
    "3 · Cartões: total de cada fatura. A parte de terceiros está em Receitas.",
    "5 · Projetos: parcelas dos projetos contratados que vencem neste mês. Elas abatem o saldo como qualquer despesa planejada e não aparecem em Despesas. Entradas de projeto reduzem o total.",
    reservasNote,
    "Saldo inicial: o que ainda deve entrar e sair até o início do mês aparece como “Movimento previsto” no detalhe do item 0, sem divisão por conta.",
  ];

  const resultHelp: string[] = [];
  if (bal && isCur) {
    resultHelp.push(
      `O saldo projetado ao fim do mês é o saldo inicial de ${monthLabel(addMonths(month, 1))}.`,
    );
    if (withRes && data)
      resultHelp.push(
        `O saldo das reservas (${formatCents(data.resNow)}) está somado ao saldo final e aparece no bloco 6.`,
      );
  } else if (bal) {
    resultHelp.push("O saldo final do mês é o saldo inicial do mês seguinte.");
  }

  function statusOf(it: Item) {
    if (it.planned > 0 && it.done >= it.planned)
      return { text: it.doneLabel, color: t.success, done: true };
    if (it.done > 0) return { text: "Parcial", color: t.primary, done: false };
    if (it.date < todayISO())
      return { text: "Atrasado", color: t.error, done: false };
    return { text: "Previsto", color: t.textMuted, done: false };
  }

  // ---------- formulários ----------
  const repeatN = parseInt(repeat, 10);
  const firstIso = parseDateBR(date);
  const repeatPreview =
    mode === "new" && firstIso && repeatN > 1 && repeatN <= 120
      ? `Serão criados ${repeatN} previstos, de ${formatDateBR(firstIso)} até ${formatDateBR(addMonthsKeepDay(firstIso, repeatN - 1))}.`
      : "";

  const formCard = (
    <Card>
      <Title>{mode === "new" ? "Novo previsto" : "Corrigir previsto"}</Title>
      <Field
        label="Descrição"
        value={desc}
        onChangeText={setDesc}
        placeholder="Ex.: Aluguel"
      />
      <Muted>Tipo</Muted>
      {mode === "new" ? (
        <View style={wrap}>
          {activeTypes.map((x) => (
            <Chip
              key={x.id}
              label={`${x.name} ${x.effect === 1 ? "(+)" : "(−)"}`}
              selected={typeId === x.id}
              onPress={() => {
                setTypeId(x.id);
                setCategoryId(null);
              }}
            />
          ))}
        </View>
      ) : (
        <Muted>
          {typeMap.get(typeId)?.name} (o tipo não pode ser alterado depois de
          criado)
        </Muted>
      )}
      <Muted>Categoria</Muted>
      <View style={wrap}>
        <Chip
          label="Sem categoria"
          selected={categoryId === null}
          onPress={() => setCategoryId(null)}
        />
        {cats
          .filter(
            (c) => c.type_id === typeId && (!c.archived || c.id === categoryId),
          )
          .map((c) => (
            <Chip
              key={c.id}
              label={c.name}
              selected={categoryId === c.id}
              onPress={() => setCategoryId(c.id)}
            />
          ))}
      </View>
      <Muted>Conta (opcional)</Muted>
      <View style={wrap}>
        <Chip
          label="Sem conta"
          selected={accountId === null}
          onPress={() => setAccountId(null)}
        />
        {accounts
          .filter((a) => !a.archived || a.id === accountId)
          .map((a) => (
            <Chip
              key={a.id}
              label={a.name}
              selected={accountId === a.id}
              onPress={() => setAccountId(a.id)}
            />
          ))}
      </View>
      <Field
        label="Valor previsto (R$)"
        value={amount}
        onChangeText={setAmount}
        placeholder="0,00"
        keyboardType="numbers-and-punctuation"
      />
      <DateField label="Data prevista" value={date} onChange={setDate} />
      {mode !== "new" && seriesId ? (
        <>
          <Muted>
            Este previsto faz parte de uma série de meses. Aplicar a correção
            em:
          </Muted>
          <View style={wrap}>
            <Chip
              label="Somente este"
              selected={scope === "one"}
              onPress={() => setScope("one")}
            />
            <Chip
              label="Este e os seguintes"
              selected={scope === "following"}
              onPress={() => setScope("following")}
            />
          </View>
          {scope === "following" ? (
            <Muted>
              Os meses seguintes recebem a mesma descrição, categoria, conta,
              valor e dia. Os que já têm lançamento na conta não mudam.
            </Muted>
          ) : null}
        </>
      ) : null}
      {mode === "new" ? (
        <>
          <Field
            label="Repetir por quantos meses? (1 = só este)"
            value={repeat}
            onChangeText={setRepeat}
            keyboardType="number-pad"
          />
          {repeatPreview ? <Muted>{repeatPreview}</Muted> : null}
        </>
      ) : null}
      <ErrorText message={error} />
      <Btn label="Salvar" onPress={save} />
      <Btn label="Cancelar" variant="outline" onPress={resetForm} />
    </Card>
  );

  const launchForm = launch ? (
    <View
      style={{
        gap: 12,
        borderTopWidth: 1,
        borderTopColor: t.border,
        paddingTop: 12,
      }}
    >
      <Title help="O lançamento fica vinculado ao previsto e dá baixa nele. Valor menor deixa o previsto como parcial.">
        Lançar{" "}
        {typeMap.get(launch.type_id)?.effect === 1 ? "receita" : "despesa"} na
        conta
      </Title>
      <Muted>Conta</Muted>
      {activeAccounts.length === 0 ? (
        <Muted>Cadastre uma conta primeiro.</Muted>
      ) : (
        <View style={wrap}>
          {activeAccounts.map((a) => (
            <Chip
              key={a.id}
              label={a.name}
              selected={lAcc === a.id}
              onPress={() => setLAcc(a.id)}
            />
          ))}
        </View>
      )}
      <Field
        label="Valor (R$)"
        value={lAmount}
        onChangeText={setLAmount}
        keyboardType="numbers-and-punctuation"
      />
      <DateField label="Data" value={lDate} onChange={setLDate} />
      <Field
        label="Descrição (opcional)"
        value={lDesc}
        onChangeText={setLDesc}
      />
      <ErrorText message={error} />
      <Btn
        label="Confirmar lançamento"
        onPress={saveLaunch}
        disabled={activeAccounts.length === 0}
      />
      <Btn
        label="Cancelar"
        variant="outline"
        onPress={() => {
          setLaunch(null);
          setError("");
        }}
      />
    </View>
  ) : null;

  function renderItem(it: Item) {
    if (it.pid && mode === it.pid) return <View key={it.key}>{formCard}</View>;
    const st = statusOf(it);
    const k = it.neg ? "− " : "";
    return (
      <View key={it.key}>
        <View
          style={
            st.done
              ? {
                  backgroundColor: t.success + "1A",
                  borderLeftWidth: 4,
                  borderLeftColor: t.success,
                  borderRadius: 8,
                  paddingLeft: 8,
                  marginTop: 4,
                }
              : undefined
          }
        >
          <TapRow
            onPress={() =>
              setSheet({
                title: it.title,
                subtitle: `${it.sub} · ${st.text}`,
                amount: `${k}${formatCents(it.planned)}${it.done > 0 ? ` · lançado ${formatCents(it.done)}` : ""}`,
                actions: it.actions,
              })
            }
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={{
                    color: st.done ? t.success : t.text,
                    fontWeight: "600",
                  }}
                >
                  {it.title}
                </Text>
                <Muted>{it.sub}</Muted>
              </View>
              <View style={{ alignItems: "flex-end", gap: 2 }}>
                <Text
                  style={{
                    color: st.done ? t.success : t.text,
                    fontWeight: "700",
                  }}
                >
                  {k}
                  {formatCents(it.planned)}
                </Text>
                <Text
                  style={{ color: st.color, fontSize: 13, fontWeight: "600" }}
                >
                  {st.text}
                </Text>
              </View>
            </View>
          </TapRow>
        </View>
        {launch && it.pid === launch.planned_entry_id ? launchForm : null}
      </View>
    );
  }

  const nothingAtAll = blocks.every((b) => b.items.length === 0);

  return (
    <Screen>
      <AlertaSaldo />
      <MonthNav month={month} onChange={setMonth} />

      <Ajuda label="Como ler esta tela">{pageHelp}</Ajuda>

      {mode === "new" ? (
        formCard
      ) : (
        <Btn label="+ Novo previsto" onPress={openNew} />
      )}
      {mode === null && launch === null ? <ErrorText message={error} /> : null}

      {nothingAtAll ? (
        <Muted>Nada previsto para {monthLabel(month)}.</Muted>
      ) : null}

      {month >= curMonth ? (
        <View style={wrap}>
          <Chip
            label="Incluir reservas no saldo"
            selected={withRes}
            onPress={() => setWithRes((v) => !v)}
          />
        </View>
      ) : null}

      {bal ? (
        <Card>
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              setOpen((o) => ({ ...o, saldo: !(o.saldo ?? false) }))
            }
            style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: t.text, fontWeight: "700", fontSize: 16 }}>
                0 ·{" "}
                {isCur ? "Saldo atual das contas" : "Saldo inicial das contas"}
              </Text>
              <Muted>
                {isCur
                  ? "Saldo atual das contas ativas (hoje)."
                  : month < curMonth
                    ? "Saldo das contas ativas no começo do mês."
                    : `Saldo final projetado de ${monthLabel(addMonths(month, -1))}.`}{" "}
                {accRows.length} {accRows.length === 1 ? "conta" : "contas"}
                {withRes && month >= curMonth ? " e reservas." : "."}
              </Muted>
            </View>
            <Text
              style={{
                color: bal.opening < 0 ? t.error : t.text,
                fontWeight: "700",
                fontSize: 16,
              }}
            >
              {formatCents(bal.opening)}
            </Text>
            <Ionicons
              name={open.saldo ? "chevron-up" : "chevron-down"}
              size={18}
              color={t.textMuted}
            />
          </Pressable>
          {open.saldo ? (
            <View style={{ gap: 2 }}>
              {accRows.length === 0 ? (
                <Muted>Nenhuma conta ativa.</Muted>
              ) : null}
              {accRows.map((a) => (
                <TapRow key={a.id} onPress={go(`/contas/${a.id}`)}>
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      gap: 12,
                    }}
                  >
                    <Text style={{ color: t.text, fontWeight: "600" }}>
                      {a.name}
                    </Text>
                    <Text
                      style={{
                        color: a.cents < 0 ? t.error : t.text,
                        fontWeight: "700",
                      }}
                    >
                      {formatCents(a.cents)}
                    </Text>
                  </View>
                </TapRow>
              ))}
              {withRes && data && month >= curMonth ? (
                <View
                  style={{
                    borderTopWidth: 1,
                    borderTopColor: t.border,
                    paddingVertical: 10,
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      gap: 12,
                    }}
                  >
                    <Text style={{ color: t.textMuted, flex: 1 }}>
                      {isCur
                        ? "Reservas e investimentos (disponível)"
                        : "Reservas (já somadas no mês atual)"}
                    </Text>
                    <Text style={{ color: t.text, fontWeight: "700" }}>
                      {formatCents(data.resNow)}
                    </Text>
                  </View>
                </View>
              ) : null}
              {accAdj !== 0 ? (
                <View
                  style={{
                    borderTopWidth: 1,
                    borderTopColor: t.border,
                    paddingVertical: 10,
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      gap: 12,
                    }}
                  >
                    <Text style={{ color: t.textMuted, flex: 1 }}>
                      Movimento previsto até o início do mês
                    </Text>
                    <Text
                      style={{
                        color: accAdj < 0 ? t.error : t.success,
                        fontWeight: "700",
                      }}
                    >
                      {formatCents(accAdj)}
                    </Text>
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}
        </Card>
      ) : null}

      {blocks.map((b) => {
        const s0 = agg(b.id);
        const resCard = b.id === "reservas" && showResBalance;
        const s = resCard ? { ...s0, planned: data!.resNow } : s0;
        const isOpen = open[b.id] ?? false;
        return (
          <Card key={b.id}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setOpen((o) => ({ ...o, [b.id]: !isOpen }))}
              style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={{ color: t.text, fontWeight: "700", fontSize: 16 }}
                >
                  {b.title}
                </Text>
                <Muted>
                  {b.items.length} {b.items.length === 1 ? "item" : "itens"} ·
                  lançado {formatCents(s.done)} · falta {formatCents(s.rem)}
                </Muted>
              </View>
              <Text
                style={{
                  color: resCard
                    ? TEAL
                    : b.id === "receitas"
                      ? t.success
                      : t.text,
                  fontWeight: "700",
                  fontSize: 16,
                }}
              >
                {formatCents(s.planned)}
              </Text>
              <Ionicons
                name={isOpen ? "chevron-up" : "chevron-down"}
                size={18}
                color={t.textMuted}
              />
            </Pressable>
            {isOpen ? (
              <View style={{ gap: 6 }}>
                {resCard ? (
                  <TapRow onPress={go("/reservas")}>
                    <View
                      style={{
                        flexDirection: "row",
                        justifyContent: "space-between",
                        gap: 12,
                      }}
                    >
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={{ color: TEAL, fontWeight: "700" }}>
                          Saldo atual em reservas e investimentos
                        </Text>
                        <Muted>
                          Disponível: somado ao saldo das contas pelo
                          interruptor
                        </Muted>
                      </View>
                      <Text style={{ color: TEAL, fontWeight: "700" }}>
                        {formatCents(data!.resNow)}
                      </Text>
                    </View>
                  </TapRow>
                ) : null}
                {b.items.length === 0 && !resCard ? (
                  <Muted>Nenhum item neste mês.</Muted>
                ) : null}
                {b.items.map(renderItem)}
              </View>
            ) : null}
          </Card>
        );
      })}

      <Card>
        <Title help={resultHelp.length > 0 ? resultHelp : undefined}>
          7 · Resultado e saldo final
        </Title>
        {bal && isCur ? (
          <>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <Text style={{ color: t.textMuted }}>
                0 · Saldo atual das contas
              </Text>
              <Text style={{ color: t.text, fontWeight: "600" }}>
                {formatCents(bal.opening - resShown)}
              </Text>
            </View>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <Text style={{ color: t.textMuted }}>
                (+) Falta receber (bloco 1)
              </Text>
              <Text style={{ color: t.success, fontWeight: "600" }}>
                {formatCents(R.rem)}
              </Text>
            </View>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <Text style={{ color: t.textMuted }}>
                (−) Falta pagar (blocos 2 a 6)
              </Text>
              <Text style={{ color: t.error, fontWeight: "600" }}>
                − {formatCents(Drem)}
              </Text>
            </View>
            {bal.other !== 0 ? (
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <Text style={{ color: t.textMuted, flex: 1 }}>
                  Outros movimentos
                </Text>
                <Text style={{ color: t.text, fontWeight: "600" }}>
                  {formatCents(bal.other)}
                </Text>
              </View>
            ) : null}
            <View
              style={{
                borderTopWidth: 1,
                borderTopColor: t.border,
                paddingTop: 8,
                gap: 6,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                }}
              >
                <Text
                  style={{ color: t.text, fontWeight: "700", fontSize: 16 }}
                >
                  Saldo projetado ao fim do mês
                </Text>
                <Text
                  style={{
                    color: bal.final < 0 ? t.error : t.text,
                    fontWeight: "700",
                    fontSize: 16,
                  }}
                >
                  {formatCents(bal.final)}
                </Text>
              </View>
            </View>
            <View
              style={{
                borderTopWidth: 1,
                borderTopColor: t.border,
                paddingTop: 8,
                gap: 6,
              }}
            >
              <Muted>Resultado do mês inteiro (informativo)</Muted>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                }}
              >
                <Text style={{ color: t.textMuted }}>Orçado</Text>
                <Text
                  style={{
                    color: resPlanned < 0 ? t.error : t.text,
                    fontWeight: "600",
                  }}
                >
                  {formatCents(resPlanned)}
                </Text>
              </View>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                }}
              >
                <Text style={{ color: t.textMuted }}>Realizado</Text>
                <Text
                  style={{
                    color: resDone < 0 ? t.error : t.success,
                    fontWeight: "600",
                  }}
                >
                  {formatCents(resDone)}
                </Text>
              </View>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                }}
              >
                <Text style={{ color: t.textMuted }}>Projetado</Text>
                <Text
                  style={{
                    color: resProjected < 0 ? t.error : t.text,
                    fontWeight: "600",
                  }}
                >
                  {formatCents(resProjected)}
                </Text>
              </View>
            </View>
          </>
        ) : (
          <>
            {bal ? (
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                }}
              >
                <Text style={{ color: t.textMuted }}>0 · Saldo inicial</Text>
                <Text style={{ color: t.text, fontWeight: "600" }}>
                  {formatCents(bal.opening)}
                </Text>
              </View>
            ) : null}
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <Text style={{ color: t.textMuted }}>1 · Receitas orçadas</Text>
              <Text style={{ color: t.success, fontWeight: "600" }}>
                {formatCents(R.planned)}
              </Text>
            </View>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <Text style={{ color: t.textMuted }}>
                2 a 6 · Despesas orçadas
              </Text>
              <Text style={{ color: t.error, fontWeight: "600" }}>
                − {formatCents(Dplanned)}
              </Text>
            </View>
            <View
              style={{
                borderTopWidth: 1,
                borderTopColor: t.border,
                paddingTop: 8,
                gap: 6,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                }}
              >
                <Text style={{ color: t.text, fontWeight: "700" }}>
                  Resultado orçado
                </Text>
                <Text
                  style={{
                    color: resPlanned < 0 ? t.error : t.text,
                    fontWeight: "700",
                  }}
                >
                  {formatCents(resPlanned)}
                </Text>
              </View>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                }}
              >
                <Text style={{ color: t.text, fontWeight: "700" }}>
                  Resultado realizado
                </Text>
                <Text
                  style={{
                    color: resDone < 0 ? t.error : t.success,
                    fontWeight: "700",
                  }}
                >
                  {formatCents(resDone)}
                </Text>
              </View>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                }}
              >
                <Text style={{ color: t.text, fontWeight: "700" }}>
                  Resultado projetado
                </Text>
                <Text
                  style={{
                    color: resProjected < 0 ? t.error : t.text,
                    fontWeight: "700",
                  }}
                >
                  {formatCents(resProjected)}
                </Text>
              </View>
            </View>
            {bal ? (
              <View
                style={{
                  borderTopWidth: 1,
                  borderTopColor: t.border,
                  paddingTop: 8,
                  gap: 6,
                }}
              >
                {bal.other !== 0 ? (
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      gap: 12,
                    }}
                  >
                    <Text style={{ color: t.textMuted, flex: 1 }}>
                      Movimentos fora do planejamento
                    </Text>
                    <Text style={{ color: t.text, fontWeight: "600" }}>
                      {formatCents(bal.other)}
                    </Text>
                  </View>
                ) : null}
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                  }}
                >
                  <Text
                    style={{ color: t.text, fontWeight: "700", fontSize: 16 }}
                  >
                    Saldo final do mês
                  </Text>
                  <Text
                    style={{
                      color: bal.final < 0 ? t.error : t.text,
                      fontWeight: "700",
                      fontSize: 16,
                    }}
                  >
                    {formatCents(bal.final)}
                  </Text>
                </View>
              </View>
            ) : null}
          </>
        )}
      </Card>

      <ActionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </Screen>
  );
}
