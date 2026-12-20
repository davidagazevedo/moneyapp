import { ActionSheet, SheetState, TapRow } from "@/components/actions";
import { MonthNav } from "@/components/month-nav";
import { ReceberMes } from "@/components/receber-mes";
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
  addMonthsKeepDay,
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
import { Href, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { supabase } from "../../../lib/supabase";

type Account = { id: string; name: string; archived: boolean };
type TType = { id: string; name: string; effect: 1 | -1; archived: boolean };
type Cat = { id: string; name: string; type_id: string; archived: boolean };
type Item = {
  planned_entry_id: string;
  type_id: string;
  category_id: string | null;
  account_id: string | null;
  description: string;
  planned_date: string;
  planned_cents: number;
  realized_cents: number;
  transactions_count: number;
};
type Unplanned = {
  id: string;
  type_id: string;
  amount_cents: number;
  date: string;
  description: string | null;
};
type Invoice = {
  card_id: string;
  card_name: string;
  due_date: string;
  closing_date: string;
  total_cents: number;
  paid_cents: number;
};
type Deposit = {
  planned_deposit_id: string;
  reserve_id: string;
  account_id: string | null;
  description: string;
  planned_date: string;
  planned_cents: number;
  realized_cents: number;
  movements_count: number;
};
type FreeDeposit = {
  id: string;
  reserve_id: string;
  amount_cents: number;
  date: string;
  description: string | null;
};
type Reserve = { id: string; name: string };

const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;

export default function Planejamento() {
  const t = useTheme();
  const router = useRouter();
  const [month, setMonth] = useState(monthStartISO(todayISO()));
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [types, setTypes] = useState<TType[]>([]);
  const [cats, setCats] = useState<Cat[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [unplanned, setUnplanned] = useState<Unplanned[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [deposits, setDeposits] = useState<Deposit[]>([]);
  const [freeDeposits, setFreeDeposits] = useState<FreeDeposit[]>([]);
  const [reserves, setReserves] = useState<Reserve[]>([]);
  const [error, setError] = useState("");
  const [rec, setRec] = useState({ planned: 0, received: 0 });
  const [sheet, setSheet] = useState<SheetState>(null);

  // mode: null (fechado) | "new" | id do previsto em edição
  const [mode, setMode] = useState<string | null>(null);
  const [desc, setDesc] = useState("");
  const [typeId, setTypeId] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(formatDateBR(defaultDateFor(month)));
  const [repeat, setRepeat] = useState("1");

  const load = useCallback(async () => {
    const next = nextMonthStart(month);
    const [ac, tp, ct, pl, un, iv, dp, fd, rs] = await Promise.all([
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
          "planned_entry_id,type_id,category_id,account_id,description,planned_date,planned_cents,realized_cents,transactions_count",
        )
        .gte("planned_date", month)
        .lt("planned_date", next)
        .order("planned_date")
        .order("description"),
      supabase
        .from("transactions")
        .select("id,type_id,amount_cents,date,description")
        .is("planned_entry_id", null)
        .is("card_id", null)
        .gte("date", month)
        .lt("date", next)
        .order("date"),
      supabase
        .from("card_invoices")
        .select(
          "card_id,card_name,due_date,closing_date,total_cents,paid_cents",
        )
        .eq("due_month", month)
        .eq("card_archived", false)
        .order("due_date")
        .order("card_name"),
      supabase
        .from("planned_deposits_vs_actual")
        .select(
          "planned_deposit_id,reserve_id,account_id,description,planned_date,planned_cents,realized_cents,movements_count",
        )
        .gte("planned_date", month)
        .lt("planned_date", next)
        .order("planned_date"),
      supabase
        .from("reserve_movements")
        .select("id,reserve_id,amount_cents,date,description")
        .eq("kind", "deposit")
        .is("planned_deposit_id", null)
        .gte("date", month)
        .lt("date", next)
        .order("date"),
      supabase.from("reserves").select("id,name"),
    ]);
    const err =
      ac.error ??
      tp.error ??
      ct.error ??
      pl.error ??
      un.error ??
      iv.error ??
      dp.error ??
      fd.error ??
      rs.error;
    if (err) return setError(friendlyError(err));
    setAccounts(ac.data as Account[]);
    setTypes(tp.data as TType[]);
    setCats(ct.data as Cat[]);
    setItems(pl.data as Item[]);
    setUnplanned(un.data as Unplanned[]);
    setInvoices(iv.data as Invoice[]);
    setDeposits(dp.data as Deposit[]);
    setFreeDeposits(fd.data as FreeDeposit[]);
    setReserves(rs.data as Reserve[]);
  }, [month]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (mode === null) setDate(formatDateBR(defaultDateFor(month)));
  }, [month]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeTypes = useMemo(() => types.filter((x) => !x.archived), [types]);
  const typeMap = useMemo(() => new Map(types.map((x) => [x.id, x])), [types]);
  const accMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts],
  );
  const catMap = useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats]);
  const resMap = useMemo(
    () => new Map(reserves.map((r) => [r.id, r.name])),
    [reserves],
  );

  useEffect(() => {
    if (!typeId && activeTypes.length) setTypeId(activeTypes[0].id);
  }, [typeId, activeTypes]);

  // Faturas de cartão do mês (sempre saída)
  const cardTotals = useMemo(
    () => ({
      planned: invoices.reduce((s, i) => s + i.total_cents, 0),
      realized: invoices.reduce((s, i) => s + i.paid_cents, 0),
    }),
    [invoices],
  );

  // Aportes em reservas do mês (saem da conta, mas não são despesa)
  const depTotals = useMemo(
    () => ({
      planned: deposits.reduce((s, d) => s + d.planned_cents, 0),
      realized:
        deposits.reduce((s, d) => s + d.realized_cents, 0) +
        freeDeposits.reduce((s, d) => s + d.amount_cents, 0),
    }),
    [deposits, freeDeposits],
  );

  // Previsto x realizado por tipo. O realizado de cada previsto conta no mês do previsto.
  const summary = useMemo(() => {
    const m = new Map<string, { planned: number; realized: number }>();
    const get = (id: string) => m.get(id) ?? { planned: 0, realized: 0 };
    for (const i of items) {
      const v = get(i.type_id);
      m.set(i.type_id, {
        planned: v.planned + i.planned_cents,
        realized: v.realized + i.realized_cents,
      });
    }
    for (const u of unplanned) {
      const v = get(u.type_id);
      m.set(u.type_id, {
        planned: v.planned,
        realized: v.realized + u.amount_cents,
      });
    }
    let plannedResult = 0;
    let realizedResult = 0;
    for (const [id, v] of m) {
      const e = typeMap.get(id)?.effect ?? 1;
      plannedResult += e * v.planned;
      realizedResult += e * v.realized;
    }
    return { rows: [...m.entries()], plannedResult, realizedResult };
  }, [items, unplanned, typeMap]);

  const plannedResult =
    summary.plannedResult -
    cardTotals.planned -
    depTotals.planned +
    rec.planned;
  const realizedResult =
    summary.realizedResult -
    cardTotals.realized -
    depTotals.realized +
    rec.received;
  const hasDeposits = deposits.length > 0 || freeDeposits.length > 0;
  const hasAnything =
    summary.rows.length > 0 || invoices.length > 0 || hasDeposits;

  function reset() {
    setMode(null);
    setDesc("");
    setCategoryId(null);
    setAccountId(null);
    setAmount("");
    setRepeat("1");
    setDate(formatDateBR(defaultDateFor(month)));
    setError("");
  }

  function openNew() {
    reset();
    setMode("new");
  }

  function edit(i: Item) {
    setMode(i.planned_entry_id);
    setDesc(i.description);
    setTypeId(i.type_id);
    setCategoryId(i.category_id);
    setAccountId(i.account_id);
    setAmount(centsToInput(i.planned_cents));
    setDate(formatDateBR(i.planned_date));
    setRepeat("1");
    setError("");
  }

  function pickType(id: string) {
    setTypeId(id);
    setCategoryId(null);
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
      const rows = Array.from({ length: n }, (_, k) => ({
        ...base,
        planned_date: addMonthsKeepDay(iso, k),
      }));
      result = await supabase.from("planned_entries").insert(rows);
    } else {
      result = await supabase
        .from("planned_entries")
        .update({ ...base, planned_date: iso })
        .eq("id", mode!);
    }
    if (result.error) return setError(friendlyError(result.error));
    reset();
    if (monthStartISO(iso) !== month) setMonth(monthStartISO(iso));
    else load();
  }

  async function remove(i: Item) {
    const msg = `Excluir o previsto "${i.description}"? Os lançamentos já feitos nele serão mantidos, apenas desvinculados.`;
    if (!(await confirmAction(msg))) return;
    const { error } = await supabase
      .from("planned_entries")
      .delete()
      .eq("id", i.planned_entry_id);
    if (error) setError(friendlyError(error));
    else load();
  }

  function statusOf(planned: number, realized: number, count: number) {
    if (count === 0) return { text: "Pendente", color: t.textMuted };
    if (realized < planned) return { text: "Parcial", color: t.primary };
    if (realized === planned) return { text: "Realizado", color: t.success };
    return { text: "Acima do previsto", color: t.error };
  }

  function invoiceStatus(inv: Invoice) {
    const remaining = inv.total_cents - inv.paid_cents;
    if (inv.paid_cents === 0)
      return inv.due_date < todayISO()
        ? { text: "Vencida", color: t.error }
        : { text: "Em aberto", color: t.textMuted };
    if (remaining > 0) return { text: "Paga em parte", color: t.primary };
    if (remaining === 0) return { text: "Paga", color: t.success };
    return { text: "Paga a maior", color: t.error };
  }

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
              onPress={() => pickType(x.id)}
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
      <Field
        label="Data prevista (DD/MM/AAAA)"
        value={date}
        onChangeText={setDate}
        placeholder="05/01/2027"
        keyboardType="numbers-and-punctuation"
      />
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
      <Btn label="Cancelar" variant="outline" onPress={reset} />
    </Card>
  );

  return (
    <Screen>
      <MonthNav month={month} onChange={setMonth} />

      <Card>
        <Title>Previsto x realizado</Title>
        {rec.planned !== 0 || rec.received !== 0 ? (
          <View style={{ gap: 2 }}>
            <Text style={{ color: t.text, fontWeight: "600" }}>
              Terceiros e empréstimos (a receber − a pagar)
            </Text>
            <Muted>
              Previsto {formatCents(rec.planned)} · Recebido{" "}
              {formatCents(rec.received)}
            </Muted>
          </View>
        ) : null}
        {!hasAnything ? (
          <Muted>Nada previsto nem lançado neste mês.</Muted>
        ) : null}
        {summary.rows.map(([id, v]) => (
          <View key={id} style={{ gap: 2 }}>
            <Text style={{ color: t.text, fontWeight: "600" }}>
              {typeMap.get(id)?.name}{" "}
              {typeMap.get(id)?.effect === 1 ? "(+)" : "(−)"}
            </Text>
            <Muted>
              Previsto {formatCents(v.planned)} · Realizado{" "}
              {formatCents(v.realized)}
            </Muted>
          </View>
        ))}
        {invoices.length > 0 ? (
          <View style={{ gap: 2 }}>
            <Text style={{ color: t.text, fontWeight: "600" }}>
              Faturas de cartão (−)
            </Text>
            <Muted>
              Previsto {formatCents(cardTotals.planned)} · Realizado{" "}
              {formatCents(cardTotals.realized)}
            </Muted>
          </View>
        ) : null}
        {hasDeposits ? (
          <View style={{ gap: 2 }}>
            <Text style={{ color: t.text, fontWeight: "600" }}>
              Aportes em reservas (−)
            </Text>
            <Muted>
              Previsto {formatCents(depTotals.planned)} · Realizado{" "}
              {formatCents(depTotals.realized)}
            </Muted>
          </View>
        ) : null}
        {hasAnything ? (
          <View
            style={{
              gap: 2,
              borderTopWidth: 1,
              borderTopColor: t.border,
              paddingTop: 8,
            }}
          >
            <Text style={{ color: t.text, fontWeight: "700" }}>
              Resultado (sobra do mês)
            </Text>
            <Muted>
              Previsto {formatCents(plannedResult)} · Realizado{" "}
              {formatCents(realizedResult)}
            </Muted>
          </View>
        ) : null}
        <Muted>
          O realizado de cada previsto, fatura e aporte previsto conta no mês
          dele, mesmo que seja pago em outra data. Aportes em reservas não são
          despesa: o dinheiro continua seu.
        </Muted>
      </Card>

      {mode === "new" ? (
        formCard
      ) : (
        <Btn label="+ Novo previsto" onPress={openNew} />
      )}
      {mode === null ? <ErrorText message={error} /> : null}

      <Card>
        <Title>Previstos do mês</Title>
        <Muted>Toque num item para ver as opções.</Muted>
        {items.length === 0 ? <Muted>Nenhum previsto neste mês.</Muted> : null}
        {items.map((i) => {
          if (mode === i.planned_entry_id)
            return <View key={i.planned_entry_id}>{formCard}</View>;
          const st = statusOf(
            i.planned_cents,
            i.realized_cents,
            i.transactions_count,
          );
          const diff = i.realized_cents - i.planned_cents;
          const sub = `${formatDateBR(i.planned_date).slice(0, 5)} · ${typeMap.get(i.type_id)?.name}${
            i.category_id ? ` · ${catMap.get(i.category_id)?.name}` : ""
          }${i.account_id ? ` · ${accMap.get(i.account_id)?.name}` : ""}`;
          return (
            <TapRow
              key={i.planned_entry_id}
              onPress={() =>
                setSheet({
                  title: i.description,
                  subtitle: `${sub} · ${st.text}`,
                  amount: `Previsto ${formatCents(i.planned_cents)}`,
                  actions: [
                    {
                      label: "Corrigir",
                      icon: "create-outline",
                      onPress: () => edit(i),
                    },
                    {
                      label: "Excluir",
                      icon: "trash-outline",
                      danger: true,
                      onPress: () => remove(i),
                    },
                  ],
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
                    style={{ color: t.text, fontWeight: "700", fontSize: 16 }}
                  >
                    {i.description}
                  </Text>
                  <Muted>{sub}</Muted>
                </View>
                <Text style={{ color: st.color, fontWeight: "700" }}>
                  {st.text}
                </Text>
              </View>
              <Muted>
                Previsto {formatCents(i.planned_cents)} · Realizado{" "}
                {formatCents(i.realized_cents)}
                {i.transactions_count > 0
                  ? ` · Diferença ${diff > 0 ? "+" : diff < 0 ? "−" : ""}${formatCents(Math.abs(diff))}`
                  : ""}
              </Muted>
            </TapRow>
          );
        })}
      </Card>

      {invoices.length > 0 ? (
        <Card>
          <Title>Faturas de cartão</Title>
          {invoices.map((inv) => {
            const st = invoiceStatus(inv);
            const diff = inv.paid_cents - inv.total_cents;
            const sub = `Fecha ${formatDateBR(inv.closing_date).slice(0, 5)} · vence ${formatDateBR(inv.due_date)}`;
            return (
              <TapRow
                key={`${inv.card_id}-${inv.due_date}`}
                onPress={() =>
                  setSheet({
                    title: `Fatura ${inv.card_name}`,
                    subtitle: `${sub} · ${st.text}`,
                    amount: formatCents(inv.total_cents),
                    actions: [
                      {
                        label: "Abrir cartão",
                        icon: "card-outline",
                        onPress: () =>
                          router.push(`/cartoes/${inv.card_id}` as Href),
                      },
                    ],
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
                      style={{ color: t.text, fontWeight: "700", fontSize: 16 }}
                    >
                      Fatura {inv.card_name}
                    </Text>
                    <Muted>{sub}</Muted>
                  </View>
                  <Text style={{ color: st.color, fontWeight: "700" }}>
                    {st.text}
                  </Text>
                </View>
                <Muted>
                  Previsto {formatCents(inv.total_cents)} · Pago{" "}
                  {formatCents(inv.paid_cents)}
                  {inv.paid_cents > 0
                    ? ` · Diferença ${diff > 0 ? "+" : diff < 0 ? "−" : ""}${formatCents(Math.abs(diff))}`
                    : ""}
                </Muted>
              </TapRow>
            );
          })}
        </Card>
      ) : null}

      {deposits.length > 0 ? (
        <Card>
          <Title>Aportes em reservas</Title>
          {deposits.map((d) => {
            const st = statusOf(
              d.planned_cents,
              d.realized_cents,
              d.movements_count,
            );
            const diff = d.realized_cents - d.planned_cents;
            const sub = `${formatDateBR(d.planned_date).slice(0, 5)} · ${resMap.get(d.reserve_id) ?? "Reserva"}${
              d.account_id ? ` · ${accMap.get(d.account_id)?.name ?? ""}` : ""
            }`;
            return (
              <TapRow
                key={d.planned_deposit_id}
                onPress={() =>
                  setSheet({
                    title: d.description,
                    subtitle: `${sub} · ${st.text}`,
                    amount: `Previsto ${formatCents(d.planned_cents)}`,
                    actions: [
                      {
                        label: "Abrir Reservas",
                        icon: "trending-up-outline",
                        onPress: () => router.push("/reservas" as Href),
                      },
                    ],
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
                      style={{ color: t.text, fontWeight: "700", fontSize: 16 }}
                    >
                      {d.description}
                    </Text>
                    <Muted>{sub}</Muted>
                  </View>
                  <Text style={{ color: st.color, fontWeight: "700" }}>
                    {st.text}
                  </Text>
                </View>
                <Muted>
                  Previsto {formatCents(d.planned_cents)} · Realizado{" "}
                  {formatCents(d.realized_cents)}
                  {d.movements_count > 0
                    ? ` · Diferença ${diff > 0 ? "+" : diff < 0 ? "−" : ""}${formatCents(Math.abs(diff))}`
                    : ""}
                </Muted>
              </TapRow>
            );
          })}
        </Card>
      ) : null}

      {invoices.length > 0 ? <Title>Faturas de cartão</Title> : null}
      {invoices.map((inv) => {
        const st = invoiceStatus(inv);
        const diff = inv.paid_cents - inv.total_cents;
        return (
          <Card key={`${inv.card_id}-${inv.due_date}`}>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={{ color: t.text, fontWeight: "700", fontSize: 16 }}
                >
                  Fatura {inv.card_name}
                </Text>
                <Muted>
                  Fecha {formatDateBR(inv.closing_date).slice(0, 5)} · vence{" "}
                  {formatDateBR(inv.due_date)}
                </Muted>
              </View>
              <Text style={{ color: st.color, fontWeight: "700" }}>
                {st.text}
              </Text>
            </View>
            <Muted>
              Previsto {formatCents(inv.total_cents)} · Pago{" "}
              {formatCents(inv.paid_cents)}
              {inv.paid_cents > 0
                ? ` · Diferença ${diff > 0 ? "+" : diff < 0 ? "−" : ""}${formatCents(Math.abs(diff))}`
                : ""}
            </Muted>
            <View style={wrap}>
              <Btn
                small
                variant="outline"
                label="Abrir cartão"
                onPress={() => router.push(`/cartoes/${inv.card_id}` as Href)}
              />
            </View>
          </Card>
        );
      })}

      {deposits.length > 0 ? <Title>Aportes em reservas</Title> : null}
      {deposits.map((d) => {
        const st = statusOf(
          d.planned_cents,
          d.realized_cents,
          d.movements_count,
        );
        const diff = d.realized_cents - d.planned_cents;
        return (
          <Card key={d.planned_deposit_id}>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={{ color: t.text, fontWeight: "700", fontSize: 16 }}
                >
                  {d.description}
                </Text>
                <Muted>
                  {formatDateBR(d.planned_date).slice(0, 5)} ·{" "}
                  {resMap.get(d.reserve_id) ?? "Reserva"}
                  {d.account_id
                    ? ` · ${accMap.get(d.account_id)?.name ?? ""}`
                    : ""}
                </Muted>
              </View>
              <Text style={{ color: st.color, fontWeight: "700" }}>
                {st.text}
              </Text>
            </View>
            <Muted>
              Previsto {formatCents(d.planned_cents)} · Realizado{" "}
              {formatCents(d.realized_cents)}
              {d.movements_count > 0
                ? ` · Diferença ${diff > 0 ? "+" : diff < 0 ? "−" : ""}${formatCents(Math.abs(diff))}`
                : ""}
            </Muted>
            <View style={wrap}>
              <Btn
                small
                variant="outline"
                label="Abrir reservas"
                onPress={() => router.push("/reservas" as Href)}
              />
            </View>
          </Card>
        );
      })}

      <ReceberMes month={month} onTotals={setRec} />
      {freeDeposits.length > 0 ? (
        <Card>
          <Title>Aportes sem previsão</Title>
          {freeDeposits.map((d) => (
            <View
              key={d.id}
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <Text style={{ color: t.text, flex: 1 }}>
                {formatDateBR(d.date).slice(0, 5)} ·{" "}
                {resMap.get(d.reserve_id) ?? "Reserva"}
                {d.description ? ` · ${d.description}` : ""}
              </Text>
              <Text style={{ color: t.text, fontWeight: "600" }}>
                {formatCents(d.amount_cents)}
              </Text>
            </View>
          ))}
        </Card>
      ) : null}

      {unplanned.length > 0 ? (
        <Card>
          <Title>Lançado sem previsão</Title>
          {unplanned.map((u) => {
            const tp = typeMap.get(u.type_id);
            return (
              <View
                key={u.id}
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <Text style={{ color: t.text, flex: 1 }}>
                  {formatDateBR(u.date).slice(0, 5)} ·{" "}
                  {u.description || tp?.name}
                </Text>
                <Text
                  style={{
                    color: tp?.effect === -1 ? t.error : t.success,
                    fontWeight: "600",
                  }}
                >
                  {tp?.effect === -1 ? "−" : "+"} {formatCents(u.amount_cents)}
                </Text>
              </View>
            );
          })}
        </Card>
      ) : null}

      <ActionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </Screen>
  );
}
