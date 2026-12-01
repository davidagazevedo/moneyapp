import { MonthNav } from "@/components/month-nav";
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
  const [error, setError] = useState("");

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
    const [ac, tp, ct, pl, un, iv] = await Promise.all([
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
    ]);
    const err =
      ac.error ?? tp.error ?? ct.error ?? pl.error ?? un.error ?? iv.error;
    if (err) return setError(friendlyError(err));
    setAccounts(ac.data as Account[]);
    setTypes(tp.data as TType[]);
    setCats(ct.data as Cat[]);
    setItems(pl.data as Item[]);
    setUnplanned(un.data as Unplanned[]);
    setInvoices(iv.data as Invoice[]);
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

  const plannedResult = summary.plannedResult - cardTotals.planned;
  const realizedResult = summary.realizedResult - cardTotals.realized;
  const hasAnything = summary.rows.length > 0 || invoices.length > 0;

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

  function statusOf(i: Item) {
    if (i.transactions_count === 0)
      return { text: "Pendente", color: t.textMuted };
    if (i.realized_cents < i.planned_cents)
      return { text: "Parcial", color: t.primary };
    if (i.realized_cents === i.planned_cents)
      return { text: "Realizado", color: t.success };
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
        {hasAnything ? (
          <View
            style={{
              gap: 2,
              borderTopWidth: 1,
              borderTopColor: t.border,
              paddingTop: 8,
            }}
          >
            <Text style={{ color: t.text, fontWeight: "700" }}>Resultado</Text>
            <Muted>
              Previsto {formatCents(plannedResult)} · Realizado{" "}
              {formatCents(realizedResult)}
            </Muted>
          </View>
        ) : null}
        <Muted>
          O realizado de cada previsto e de cada fatura conta no mês dele, mesmo
          que seja pago em outra data.
        </Muted>
      </Card>

      {mode === "new" ? (
        formCard
      ) : (
        <Btn label="+ Novo previsto" onPress={openNew} />
      )}
      {mode === null ? <ErrorText message={error} /> : null}

      {items.length === 0 ? <Muted>Nenhum previsto neste mês.</Muted> : null}

      {items.map((i) => {
        if (mode === i.planned_entry_id)
          return <View key={i.planned_entry_id}>{formCard}</View>;
        const st = statusOf(i);
        const diff = i.realized_cents - i.planned_cents;
        return (
          <Card key={i.planned_entry_id}>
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
                <Muted>
                  {formatDateBR(i.planned_date).slice(0, 5)} ·{" "}
                  {typeMap.get(i.type_id)?.name}
                  {i.category_id ? ` · ${catMap.get(i.category_id)?.name}` : ""}
                  {i.account_id ? ` · ${accMap.get(i.account_id)?.name}` : ""}
                </Muted>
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
            <View style={wrap}>
              <Btn
                small
                variant="outline"
                label="Corrigir"
                onPress={() => edit(i)}
              />
              <Btn
                small
                variant="danger"
                label="Excluir"
                onPress={() => remove(i)}
              />
            </View>
          </Card>
        );
      })}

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
    </Screen>
  );
}
