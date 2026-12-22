import { ActionSheet, SheetState, TapRow } from "@/components/actions";
import { DateField } from "@/components/date-field";
import { MonthNav } from "@/components/month-nav";
import { Transferencias } from "@/components/transferencias";
import {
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
import { useTheme } from "@/theme";
import {
  addMonths,
  centsToInput,
  defaultDateFor,
  formatCents,
  formatDateBR,
  friendlyError,
  monthStartISO,
  nextMonthStart,
  parseDateBR,
  parseMoneyToCents,
  todayISO,
} from "@/utils";
import { Ionicons } from "@expo/vector-icons";
import { Href, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { supabase } from "../../../../lib/supabase";

type Acc = {
  account_id: string;
  name: string;
  opening_cents: number;
  income_cents: number;
  expense_cents: number;
  card_payments_cents: number;
  deposits_cents: number;
  withdrawals_cents: number;
  transfers_in_cents: number;
  transfers_out_cents: number;
  receipts_cents: number;
  loans_in_cents: number;
  loans_out_cents: number;
  closing_cents: number;
};
type Tx = {
  id: string;
  type_id: string;
  category_id: string | null;
  card_id: string | null;
  planned_entry_id: string | null;
  amount_cents: number;
  date: string;
  description: string | null;
  created_at: string;
};
type Mv = {
  id: string;
  reserve_id: string;
  kind: "deposit" | "withdrawal";
  amount_cents: number;
  date: string;
  description: string | null;
  created_at: string;
};
type Tr = {
  id: string;
  from_account_id: string;
  to_account_id: string;
  amount_cents: number;
  date: string;
  description: string | null;
  created_at: string;
};
type Rc = {
  id: string;
  person_id: string;
  amount_cents: number;
  date: string;
  description: string | null;
  created_at: string;
};
type Lm = {
  id: string;
  kind: string;
  mv_date: string;
  created_at: string;
  label: string;
  signed_cents: number;
};
type TType = { id: string; name: string; effect: 1 | -1; archived: boolean };
type Cat = { id: string; name: string; type_id: string; archived: boolean };
type PlannedOpt = {
  planned_entry_id: string;
  description: string;
  planned_date: string;
  planned_cents: number;
  realized_cents: number;
};
type Entry = {
  key: string;
  kind: "tx" | "card" | "reserve" | "transfer" | "receipt" | "loan";
  txId?: string;
  cardId?: string;
  personId?: string;
  date: string;
  created: string;
  label: string;
  sub: string;
  sign: 1 | -1;
  cents: number;
};
type Filter = "all" | "in" | "out";

const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;

function weekday(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d)
    .toLocaleDateString("pt-BR", { weekday: "short" })
    .replace(".", "");
}

function Line({
  left,
  right,
  color,
  bold,
}: {
  left: string;
  right: string;
  color?: string;
  bold?: boolean;
}) {
  const t = useTheme();
  return (
    <View
      style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}
    >
      <Text
        style={{
          color: bold ? t.text : t.textMuted,
          fontWeight: bold ? "700" : "400",
          flex: 1,
        }}
      >
        {left}
      </Text>
      <Text
        style={{ color: color ?? t.text, fontWeight: bold ? "700" : "600" }}
      >
        {right}
      </Text>
    </View>
  );
}

export default function ContaBancaria() {
  const t = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [month, setMonth] = useState(monthStartISO(todayISO()));
  const [filter, setFilter] = useState<Filter>("all");
  const [tick, setTick] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [acc, setAcc] = useState<Acc | null>(null);
  const [txs, setTxs] = useState<Tx[]>([]);
  const [mvs, setMvs] = useState<Mv[]>([]);
  const [trs, setTrs] = useState<Tr[]>([]);
  const [rcs, setRcs] = useState<Rc[]>([]);
  const [lms, setLms] = useState<Lm[]>([]);
  const [types, setTypes] = useState<TType[]>([]);
  const [cats, setCats] = useState<Cat[]>([]);
  const [reserves, setReserves] = useState<{ id: string; name: string }[]>([]);
  const [accounts, setAccounts] = useState<{ id: string; name: string }[]>([]);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [options, setOptions] = useState<PlannedOpt[]>([]);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<SheetState>(null);
  const [openDays, setOpenDays] = useState<Record<string, boolean>>({});

  // mode: null (fechado) | "new" | id do lançamento em edição
  const [mode, setMode] = useState<string | null>(null);
  const [fType, setFType] = useState("");
  const [fCat, setFCat] = useState<string | null>(null);
  const [fPlanned, setFPlanned] = useState<string | null>(null);
  const [fAmount, setFAmount] = useState("");
  const [fDate, setFDate] = useState(formatDateBR(defaultDateFor(month)));
  const [fDesc, setFDesc] = useState("");

  const reload = () => setTick((n) => n + 1);

  useEffect(() => {
    setLoaded(false);
    setFilter("all");
    setMode(null);
    setSheet(null);
    setOpenDays({});
    setError("");
  }, [id]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const next = nextMonthStart(month);
      const [ex, tx, mv, tr, tp, ct, rs, ac, rc, pe, lm] = await Promise.all([
        supabase.rpc("dashboard_month_accounts", { p_month: month }),
        supabase
          .from("transactions")
          .select(
            "id,type_id,category_id,card_id,planned_entry_id,amount_cents,date,description,created_at",
          )
          .eq("account_id", id)
          .gte("date", month)
          .lt("date", next),
        supabase
          .from("reserve_movements")
          .select("id,reserve_id,kind,amount_cents,date,description,created_at")
          .eq("account_id", id)
          .in("kind", ["deposit", "withdrawal"])
          .gte("date", month)
          .lt("date", next),
        supabase
          .from("transfers")
          .select(
            "id,from_account_id,to_account_id,amount_cents,date,description,created_at",
          )
          .or(`from_account_id.eq.${id},to_account_id.eq.${id}`)
          .gte("date", month)
          .lt("date", next),
        supabase
          .from("transaction_types")
          .select("id,name,effect,archived")
          .order("name"),
        supabase
          .from("categories")
          .select("id,name,type_id,archived")
          .order("name"),
        supabase.from("reserves").select("id,name"),
        supabase.from("accounts").select("id,name"),
        supabase
          .from("person_receipts")
          .select("id,person_id,amount_cents,date,description,created_at")
          .eq("account_id", id)
          .gte("date", month)
          .lt("date", next),
        supabase.from("people").select("id,name"),
        supabase.rpc("account_loan_movements", {
          p_account: id,
          p_month: month,
        }),
      ]);
      if (!alive) return;
      const err =
        ex.error ??
        tx.error ??
        mv.error ??
        tr.error ??
        tp.error ??
        ct.error ??
        rs.error ??
        ac.error ??
        rc.error ??
        pe.error ??
        lm.error;
      if (err) {
        setError(friendlyError(err));
        setLoaded(true);
        return;
      }
      setAcc(
        ((ex.data ?? []) as Acc[]).find((a) => a.account_id === id) ?? null,
      );
      setTxs(tx.data as Tx[]);
      setMvs(mv.data as Mv[]);
      setTrs(tr.data as Tr[]);
      setTypes(tp.data as TType[]);
      setCats(ct.data as Cat[]);
      setReserves(rs.data as { id: string; name: string }[]);
      setAccounts(ac.data as { id: string; name: string }[]);
      setRcs(rc.data as Rc[]);
      setPeople(pe.data as { id: string; name: string }[]);
      setLms((lm.data ?? []) as Lm[]);
      setLoaded(true);
    })();
    return () => {
      alive = false;
    };
  }, [id, month, tick]);

  const typeMap = useMemo(() => new Map(types.map((x) => [x.id, x])), [types]);
  const catMap = useMemo(
    () => new Map(cats.map((c) => [c.id, c.name])),
    [cats],
  );
  const resMap = useMemo(
    () => new Map(reserves.map((r) => [r.id, r.name])),
    [reserves],
  );
  const accMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a.name])),
    [accounts],
  );
  const peopleMap = useMemo(
    () => new Map(people.map((p) => [p.id, p.name])),
    [people],
  );
  const txMap = useMemo(() => new Map(txs.map((x) => [x.id, x])), [txs]);

  // Previstos que este lançamento pode cumprir: mesmo tipo, mês anterior até o mês da data
  const parsedDate = parseDateBR(fDate);
  useEffect(() => {
    if (mode === null || !fType || !parsedDate) {
      setOptions([]);
      return;
    }
    supabase
      .from("planned_vs_actual")
      .select(
        "planned_entry_id,description,planned_date,planned_cents,realized_cents",
      )
      .eq("type_id", fType)
      .gte("planned_date", addMonths(parsedDate, -1))
      .lt("planned_date", nextMonthStart(parsedDate))
      .order("planned_date")
      .then(({ data }) => setOptions((data ?? []) as PlannedOpt[]));
  }, [mode, fType, parsedDate, tick]);

  const visibleOptions = options.filter(
    (o) =>
      o.realized_cents < o.planned_cents || o.planned_entry_id === fPlanned,
  );

  // Lista em ordem de data, com o saldo depois de cada movimento
  const list = useMemo(() => {
    const entries: Entry[] = [];
    for (const x of txs) {
      const tp = typeMap.get(x.type_id);
      entries.push({
        key: `t-${x.id}`,
        kind: x.card_id ? "card" : "tx",
        txId: x.card_id ? undefined : x.id,
        cardId: x.card_id ?? undefined,
        date: x.date,
        created: x.created_at,
        label:
          x.description ||
          (x.category_id ? catMap.get(x.category_id) : undefined) ||
          tp?.name ||
          "Lançamento",
        sub: x.card_id
          ? "Pagamento de fatura"
          : `${tp?.name ?? ""}${x.category_id ? ` · ${catMap.get(x.category_id) ?? ""}` : ""}${
              x.planned_entry_id ? " · cumpre um previsto" : ""
            }`,
        sign: tp?.effect === -1 ? -1 : 1,
        cents: x.amount_cents,
      });
    }
    for (const m of mvs) {
      entries.push({
        key: `m-${m.id}`,
        kind: "reserve",
        date: m.date,
        created: m.created_at,
        label: `${m.kind === "deposit" ? "Aporte" : "Resgate"} · ${resMap.get(m.reserve_id) ?? "Reserva"}`,
        sub: m.description || "Reserva (não é despesa)",
        sign: m.kind === "deposit" ? -1 : 1,
        cents: m.amount_cents,
      });
    }
    for (const x of trs) {
      const out = x.from_account_id === id;
      const other =
        accMap.get(out ? x.to_account_id : x.from_account_id) ?? "outra conta";
      entries.push({
        key: `r-${x.id}`,
        kind: "transfer",
        date: x.date,
        created: x.created_at,
        label: out
          ? `Transferência para ${other}`
          : `Transferência de ${other}`,
        sub: x.description || "Transferência (edite no bloco abaixo)",
        sign: out ? -1 : 1,
        cents: x.amount_cents,
      });
    }
    for (const x of rcs) {
      entries.push({
        key: `p-${x.id}`,
        kind: "receipt",
        personId: x.person_id,
        date: x.date,
        created: x.created_at,
        label: `Recebimento de ${peopleMap.get(x.person_id) ?? "pessoa"}`,
        sub: x.description || "Reembolso (não é receita)",
        sign: 1,
        cents: x.amount_cents,
      });
    }
    for (const x of lms) {
      entries.push({
        key: `l-${x.kind}-${x.id}`,
        kind: "loan",
        date: x.mv_date,
        created: x.created_at,
        label: x.label,
        sub: "Empréstimo (não é receita nem despesa)",
        sign: x.signed_cents >= 0 ? 1 : -1,
        cents: Math.abs(x.signed_cents),
      });
    }
    entries.sort((a, b) =>
      a.date !== b.date
        ? a.date < b.date
          ? -1
          : 1
        : a.created < b.created
          ? -1
          : a.created > b.created
            ? 1
            : 0,
    );
    let balance = acc?.opening_cents ?? 0;
    return entries.map((e) => {
      balance += e.sign * e.cents;
      return { ...e, balance };
    });
  }, [
    txs,
    mvs,
    trs,
    rcs,
    lms,
    typeMap,
    catMap,
    resMap,
    accMap,
    peopleMap,
    acc,
    id,
  ]);

  // Agrupa por dia: mais recente primeiro. Totais usam todos os movimentos do dia.
  const days = useMemo(() => {
    const map = new Map<string, typeof list>();
    for (const e of list) {
      const arr = map.get(e.date) ?? [];
      arr.push(e);
      map.set(e.date, arr);
    }
    return [...map.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([date, all]) => ({
        date,
        all,
        ins: all.filter((e) => e.sign === 1).reduce((s, e) => s + e.cents, 0),
        outs: all.filter((e) => e.sign === -1).reduce((s, e) => s + e.cents, 0),
        endBalance: all[all.length - 1].balance,
        shown: all.filter((e) =>
          filter === "all"
            ? true
            : filter === "in"
              ? e.sign === 1
              : e.sign === -1,
        ),
      }))
      .filter((d) => d.shown.length > 0);
  }, [list, filter]);

  // ---------- painel de ações ----------
  function openSheet(e: Entry) {
    const base = {
      title: e.label,
      subtitle: `${formatDateBR(e.date)} · ${e.sub}`,
      amount: `${e.sign === 1 ? "+" : "−"} ${formatCents(e.cents)}`,
    };
    if (e.txId) {
      const txId = e.txId;
      setSheet({
        ...base,
        actions: [
          {
            label: "Editar",
            icon: "create-outline",
            onPress: () => edit(txId),
          },
          {
            label: "Excluir",
            icon: "trash-outline",
            danger: true,
            onPress: () => remove(txId),
          },
        ],
      });
    } else if (e.cardId) {
      const cardId = e.cardId;
      setSheet({
        ...base,
        actions: [
          {
            label: "Abrir cartão",
            icon: "card-outline",
            onPress: () => router.push(`/cartoes/${cardId}` as Href),
          },
        ],
      });
    } else if (e.kind === "reserve") {
      setSheet({
        ...base,
        actions: [
          {
            label: "Abrir Reservas",
            icon: "trending-up-outline",
            onPress: () => router.push("/reservas" as Href),
          },
        ],
      });
    } else if (e.kind === "receipt" && e.personId) {
      const personId = e.personId;
      setSheet({
        ...base,
        actions: [
          {
            label: "Abrir pessoa (editar ou excluir)",
            icon: "people-outline",
            onPress: () => router.push(`/receber/${personId}` as Href),
          },
        ],
      });
    }
  }

  // ---------- formulário de lançamento ----------
  function resetForm() {
    setMode(null);
    setFCat(null);
    setFPlanned(null);
    setFAmount("");
    setFDesc("");
    setFDate(formatDateBR(defaultDateFor(month)));
    setError("");
  }

  function openNew(effect: 1 | -1) {
    resetForm();
    const first = types.find((x) => x.effect === effect && !x.archived);
    if (!first) {
      setError(
        effect === 1
          ? "Cadastre antes um tipo que soma (receita) em Cadastros → Tipos."
          : "Cadastre antes um tipo que subtrai (despesa) em Cadastros → Tipos.",
      );
      return;
    }
    setFType(first.id);
    setMode("new");
  }

  function edit(txId: string) {
    const x = txMap.get(txId);
    if (!x) return;
    setOpenDays((d) => ({ ...d, [x.date]: true }));
    setMode(x.id);
    setFType(x.type_id);
    setFCat(x.category_id);
    setFPlanned(x.planned_entry_id);
    setFAmount(centsToInput(x.amount_cents));
    setFDate(formatDateBR(x.date));
    setFDesc(x.description ?? "");
    setError("");
  }

  function pickPlanned(o: PlannedOpt) {
    if (fPlanned === o.planned_entry_id) return setFPlanned(null);
    setFPlanned(o.planned_entry_id);
    if (!fDesc.trim()) setFDesc(o.description);
    const rest = o.planned_cents - o.realized_cents;
    if (!fAmount.trim() && rest > 0) setFAmount(centsToInput(rest));
  }

  async function save() {
    setError("");
    if (!fType) return setError("Escolha o tipo.");
    const cents = parseMoneyToCents(fAmount);
    if (cents === null || cents <= 0)
      return setError(
        "Informe um valor maior que zero. Use o formato 1.234,56",
      );
    const iso = parseDateBR(fDate);
    if (!iso) return setError("Data inválida. Use DD/MM/AAAA.");
    const payload = {
      account_id: id,
      type_id: fType,
      category_id: fCat,
      planned_entry_id: fPlanned,
      amount_cents: cents,
      date: iso,
      description: fDesc.trim() || null,
    };
    const { error } =
      mode === "new"
        ? await supabase.from("transactions").insert(payload)
        : await supabase.from("transactions").update(payload).eq("id", mode!);
    if (error) return setError(friendlyError(error));
    resetForm();
    // o dia lançado abre sozinho
    setOpenDays((d) => ({ ...d, [iso]: true }));
    if (monthStartISO(iso) !== month) setMonth(monthStartISO(iso));
    else reload();
  }

  async function remove(txId: string) {
    if (!(await confirmAction("Excluir este lançamento?"))) return;
    const { error } = await supabase
      .from("transactions")
      .delete()
      .eq("id", txId);
    if (error) setError(friendlyError(error));
    else reload();
  }

  if (!loaded) {
    return (
      <Screen>
        <Muted>Carregando...</Muted>
      </Screen>
    );
  }
  if (!acc) {
    return (
      <Screen>
        <Muted>{error || "Conta não encontrada."}</Muted>
      </Screen>
    );
  }

  const curType = typeMap.get(fType);
  const formCard = (
    <Card>
      <Title>
        {mode === "new"
          ? curType?.effect === 1
            ? "Nova receita"
            : "Nova despesa"
          : "Editar lançamento"}{" "}
        em {acc.name}
      </Title>

      <Muted>Tipo</Muted>
      <View style={wrap}>
        {types
          .filter((x) => !x.archived || x.id === fType)
          .map((x) => (
            <Chip
              key={x.id}
              label={`${x.name} ${x.effect === 1 ? "(+)" : "(−)"}`}
              selected={fType === x.id}
              onPress={() => {
                setFType(x.id);
                setFCat(null);
                setFPlanned(null);
              }}
            />
          ))}
      </View>

      <Muted>Categoria</Muted>
      <View style={wrap}>
        <Chip
          label="Sem categoria"
          selected={fCat === null}
          onPress={() => setFCat(null)}
        />
        {cats
          .filter((c) => c.type_id === fType && (!c.archived || c.id === fCat))
          .map((c) => (
            <Chip
              key={c.id}
              label={c.name}
              selected={fCat === c.id}
              onPress={() => setFCat(c.id)}
            />
          ))}
      </View>

      <Field
        label="Valor (R$)"
        value={fAmount}
        onChangeText={setFAmount}
        placeholder="0,00"
        keyboardType="numbers-and-punctuation"
      />
      <DateField label="Data" value={fDate} onChange={setFDate} />
      <Field
        label="Descrição (opcional)"
        value={fDesc}
        onChangeText={setFDesc}
        placeholder="Ex.: Mercado do mês"
      />

      <Muted>Cumpre qual previsto? (opcional)</Muted>
      {visibleOptions.length === 0 ? (
        <Muted>Nenhum previsto pendente deste tipo no período.</Muted>
      ) : (
        <View style={wrap}>
          {visibleOptions.map((o) => (
            <Chip
              key={o.planned_entry_id}
              label={`${formatDateBR(o.planned_date).slice(0, 5)} · ${o.description} · ${formatCents(o.planned_cents - o.realized_cents)}`}
              selected={fPlanned === o.planned_entry_id}
              onPress={() => pickPlanned(o)}
            />
          ))}
        </View>
      )}

      <ErrorText message={error} />
      <Btn label="Salvar" onPress={save} />
      <Btn label="Cancelar" variant="outline" onPress={resetForm} />
    </Card>
  );

  return (
    <Screen>
      <MonthNav month={month} onChange={setMonth} />

      <Card>
        <Title>{acc.name}</Title>
        <Line left="Saldo de abertura" right={formatCents(acc.opening_cents)} />
        <Line
          left="(+) Entradas"
          right={formatCents(acc.income_cents)}
          color={t.success}
        />
        <Line
          left="(−) Saídas"
          right={formatCents(acc.expense_cents)}
          color={t.error}
        />
        <Line
          left="(−) Pagamentos de fatura"
          right={formatCents(acc.card_payments_cents)}
          color={t.error}
        />
        <Line
          left="(−) Aportes em reservas"
          right={formatCents(acc.deposits_cents)}
        />
        <Line
          left="(+) Resgates de reservas"
          right={formatCents(acc.withdrawals_cents)}
        />
        <Line
          left="(+) Transferências recebidas"
          right={formatCents(acc.transfers_in_cents)}
        />
        <Line
          left="(−) Transferências enviadas"
          right={formatCents(acc.transfers_out_cents)}
        />
        <Line
          left="(+) Recebimentos de pessoas"
          right={formatCents(acc.receipts_cents)}
        />
        <Line
          left="(+) Empréstimos recebidos"
          right={formatCents(acc.loans_in_cents)}
        />
        <Line
          left="(−) Empréstimos concedidos e parcelas pagas"
          right={formatCents(acc.loans_out_cents)}
        />
        <View
          style={{ borderTopWidth: 1, borderTopColor: t.border, paddingTop: 8 }}
        >
          <Line
            left="Saldo final do mês"
            right={formatCents(acc.closing_cents)}
            bold
            color={acc.closing_cents < 0 ? t.error : t.text}
          />
        </View>
        <Muted>
          Aportes, resgates, transferências, recebimentos de pessoas e
          empréstimos não contam como receita nem despesa.
        </Muted>
      </Card>

      {mode === "new" ? (
        formCard
      ) : (
        <View style={wrap}>
          <Btn label="+ Receita" onPress={() => openNew(1)} />
          <Btn
            label="+ Despesa"
            variant="outline"
            onPress={() => openNew(-1)}
          />
        </View>
      )}
      {mode === null ? <ErrorText message={error} /> : null}

      <View style={wrap}>
        <Chip
          label="Todos"
          selected={filter === "all"}
          onPress={() => setFilter("all")}
        />
        <Chip
          label="Entradas"
          selected={filter === "in"}
          onPress={() => setFilter("in")}
        />
        <Chip
          label="Saídas"
          selected={filter === "out"}
          onPress={() => setFilter("out")}
        />
      </View>

      <Card>
        <Title>Movimentos por dia</Title>
        <Muted>
          Toque num dia para ver os movimentos dele. O dia mais recente fica no
          topo.
        </Muted>
        {days.length === 0 ? (
          <Muted>Nenhum movimento neste filtro.</Muted>
        ) : null}
        {days.map((d) => {
          const isOpen = openDays[d.date] ?? false;
          return (
            <View
              key={d.date}
              style={{ borderTopWidth: 1, borderTopColor: t.border }}
            >
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  setOpenDays((o) => ({ ...o, [d.date]: !isOpen }))
                }
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  paddingVertical: 10,
                  backgroundColor: pressed ? t.border : "transparent",
                })}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text
                    style={{ color: t.text, fontWeight: "700", fontSize: 16 }}
                  >
                    {formatDateBR(d.date).slice(0, 5)} · {weekday(d.date)}
                  </Text>
                  <Text style={{ fontSize: 14 }}>
                    <Text style={{ color: t.success, fontWeight: "600" }}>
                      Entradas {formatCents(d.ins)}
                    </Text>
                    <Text style={{ color: t.textMuted }}> · </Text>
                    <Text style={{ color: t.error, fontWeight: "600" }}>
                      Saídas {formatCents(d.outs)}
                    </Text>
                  </Text>
                  <Muted>
                    Saldo no fim do dia: {formatCents(d.endBalance)}
                  </Muted>
                </View>
                <Ionicons
                  name={isOpen ? "chevron-up" : "chevron-down"}
                  size={18}
                  color={t.textMuted}
                />
              </Pressable>

              {isOpen ? (
                <View style={{ paddingLeft: 8 }}>
                  {d.shown.map((e) => {
                    if (e.txId && mode === e.txId)
                      return <View key={e.key}>{formCard}</View>;
                    const content = (
                      <>
                        <View
                          style={{
                            flexDirection: "row",
                            justifyContent: "space-between",
                            gap: 12,
                          }}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={{ color: t.text, fontWeight: "600" }}>
                              {e.label}
                            </Text>
                            <Muted>{e.sub}</Muted>
                          </View>
                          <Text
                            style={{
                              color: e.sign === 1 ? t.success : t.error,
                              fontWeight: "700",
                            }}
                          >
                            {e.sign === 1 ? "+" : "−"} {formatCents(e.cents)}
                          </Text>
                        </View>
                        {filter === "all" ? (
                          <Muted>
                            Saldo após o movimento: {formatCents(e.balance)}
                          </Muted>
                        ) : null}
                      </>
                    );
                    const tappable =
                      !!e.txId ||
                      !!e.cardId ||
                      e.kind === "reserve" ||
                      e.kind === "receipt";
                    return tappable ? (
                      <TapRow key={e.key} onPress={() => openSheet(e)}>
                        {content}
                      </TapRow>
                    ) : (
                      <View
                        key={e.key}
                        style={{
                          gap: 2,
                          borderTopWidth: 1,
                          borderTopColor: t.border,
                          paddingVertical: 10,
                        }}
                      >
                        {content}
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </View>
          );
        })}
        {list.length > 0 ? (
          <Muted>
            O saldo após cada movimento só é mostrado no filtro "Todos", porque
            depende da sequência completa. Os totais do dia somam todos os
            movimentos, inclusive transferências, aportes e empréstimos.
          </Muted>
        ) : null}
      </Card>

      <Transferencias month={month} accountId={id} onChanged={reload} />

      <ActionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </Screen>
  );
}
