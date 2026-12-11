import { ActionSheet, SheetState, TapRow } from "@/components/actions";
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
import { Href, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { supabase } from "../../../lib/supabase";

type Account = { id: string; name: string; archived: boolean };
type TType = { id: string; name: string; effect: 1 | -1; archived: boolean };
type Cat = { id: string; name: string; type_id: string; archived: boolean };
type Tx = {
  id: string;
  account_id: string;
  type_id: string;
  category_id: string | null;
  planned_entry_id: string | null;
  card_id: string | null;
  amount_cents: number;
  date: string;
  description: string | null;
};
type Balance = {
  account_id: string;
  name: string;
  archived: boolean;
  balance_cents: number;
};
type PlannedOpt = {
  planned_entry_id: string;
  description: string;
  planned_date: string;
  planned_cents: number;
  realized_cents: number;
};

const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;

export default function Lancamentos() {
  const t = useTheme();
  const router = useRouter();
  const [month, setMonth] = useState(monthStartISO(todayISO()));
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [types, setTypes] = useState<TType[]>([]);
  const [cats, setCats] = useState<Cat[]>([]);
  const [txs, setTxs] = useState<Tx[]>([]);
  const [balances, setBalances] = useState<Balance[]>([]);
  const [options, setOptions] = useState<PlannedOpt[]>([]);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<SheetState>(null);

  // mode: null (fechado) | "new" | id do lançamento em edição
  const [mode, setMode] = useState<string | null>(null);
  const [accountId, setAccountId] = useState("");
  const [typeId, setTypeId] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [plannedId, setPlannedId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(formatDateBR(defaultDateFor(month)));
  const [desc, setDesc] = useState("");

  const load = useCallback(async () => {
    const next = nextMonthStart(month);
    const [ac, tp, ct, tx, bl] = await Promise.all([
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
        .from("transactions")
        .select(
          "id,account_id,type_id,category_id,planned_entry_id,card_id,amount_cents,date,description",
        )
        .gte("date", month)
        .lt("date", next)
        .order("date", { ascending: false })
        .order("created_at", { ascending: false }),
      supabase
        .from("account_balances")
        .select("account_id,name,archived,balance_cents")
        .order("name"),
    ]);
    const err = ac.error ?? tp.error ?? ct.error ?? tx.error ?? bl.error;
    if (err) return setError(friendlyError(err));
    setAccounts(ac.data as Account[]);
    setTypes(tp.data as TType[]);
    setCats(ct.data as Cat[]);
    setTxs(tx.data as Tx[]);
    setBalances(bl.data as Balance[]);
  }, [month]);

  useEffect(() => {
    load();
  }, [load]);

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
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts],
  );
  const catMap = useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats]);

  useEffect(() => {
    if (!accountId && activeAccounts.length) setAccountId(activeAccounts[0].id);
  }, [accountId, activeAccounts]);
  useEffect(() => {
    if (!typeId && activeTypes.length) setTypeId(activeTypes[0].id);
  }, [typeId, activeTypes]);

  // Previstos que este lançamento pode cumprir: mesmo tipo, mês anterior até o mês da data
  const parsedDate = parseDateBR(date);
  useEffect(() => {
    if (mode === null || !typeId || !parsedDate) {
      setOptions([]);
      return;
    }
    const from = addMonths(parsedDate, -1);
    const to = nextMonthStart(parsedDate);
    supabase
      .from("planned_vs_actual")
      .select(
        "planned_entry_id,description,planned_date,planned_cents,realized_cents",
      )
      .eq("type_id", typeId)
      .gte("planned_date", from)
      .lt("planned_date", to)
      .order("planned_date")
      .then(({ data }) => setOptions((data ?? []) as PlannedOpt[]));
  }, [mode, typeId, parsedDate, txs]);

  const visibleOptions = options.filter(
    (o) =>
      o.realized_cents < o.planned_cents || o.planned_entry_id === plannedId,
  );

  const summary = useMemo(() => {
    let inc = 0;
    let out = 0;
    for (const x of txs) {
      const e = typeMap.get(x.type_id)?.effect ?? 1;
      if (e === 1) inc += x.amount_cents;
      else out += x.amount_cents;
    }
    return { inc, out, result: inc - out };
  }, [txs, typeMap]);

  function reset() {
    setMode(null);
    setCategoryId(null);
    setPlannedId(null);
    setAmount("");
    setDesc("");
    setDate(formatDateBR(defaultDateFor(month)));
    setError("");
  }

  function openNew() {
    reset();
    setMode("new");
  }

  function edit(x: Tx) {
    setMode(x.id);
    setAccountId(x.account_id);
    setTypeId(x.type_id);
    setCategoryId(x.category_id);
    setPlannedId(x.planned_entry_id);
    setAmount(centsToInput(x.amount_cents));
    setDate(formatDateBR(x.date));
    setDesc(x.description ?? "");
    setError("");
  }

  function pickType(id: string) {
    setTypeId(id);
    setCategoryId(null);
    setPlannedId(null);
  }

  function pickPlanned(o: PlannedOpt) {
    if (plannedId === o.planned_entry_id) return setPlannedId(null);
    setPlannedId(o.planned_entry_id);
    if (!desc.trim()) setDesc(o.description);
    const rest = o.planned_cents - o.realized_cents;
    if (!amount.trim() && rest > 0) setAmount(centsToInput(rest));
  }

  async function save() {
    setError("");
    if (!accountId) return setError("Escolha a conta.");
    if (!typeId) return setError("Escolha o tipo.");
    const cents = parseMoneyToCents(amount);
    if (cents === null || cents <= 0)
      return setError(
        "Informe um valor maior que zero. Use o formato 1.234,56",
      );
    const iso = parseDateBR(date);
    if (!iso) return setError("Data inválida. Use DD/MM/AAAA.");
    const payload = {
      account_id: accountId,
      type_id: typeId,
      category_id: categoryId,
      planned_entry_id: plannedId,
      amount_cents: cents,
      date: iso,
      description: desc.trim() || null,
    };
    const { error } =
      mode === "new"
        ? await supabase.from("transactions").insert(payload)
        : await supabase.from("transactions").update(payload).eq("id", mode!);
    if (error) return setError(friendlyError(error));
    reset();
    if (monthStartISO(iso) !== month) setMonth(monthStartISO(iso));
    else load();
  }

  async function remove(x: Tx) {
    if (!(await confirmAction("Excluir este lançamento?"))) return;
    const { error } = await supabase
      .from("transactions")
      .delete()
      .eq("id", x.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  const formCard = (
    <Card>
      <Title>{mode === "new" ? "Novo lançamento" : "Editar lançamento"}</Title>

      {activeAccounts.length === 0 ? (
        <Muted>Cadastre uma conta primeiro (menu Cadastros → Contas).</Muted>
      ) : (
        <>
          <Muted>Conta</Muted>
          <View style={wrap}>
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

          <Muted>Tipo</Muted>
          <View style={wrap}>
            {types
              .filter((x) => !x.archived || x.id === typeId)
              .map((x) => (
                <Chip
                  key={x.id}
                  label={`${x.name} ${x.effect === 1 ? "(+)" : "(−)"}`}
                  selected={typeId === x.id}
                  onPress={() => pickType(x.id)}
                />
              ))}
          </View>

          <Muted>Categoria</Muted>
          <View style={wrap}>
            <Chip
              label="Sem categoria"
              selected={categoryId === null}
              onPress={() => setCategoryId(null)}
            />
            {cats
              .filter(
                (c) =>
                  c.type_id === typeId && (!c.archived || c.id === categoryId),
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

          <Field
            label="Valor (R$)"
            value={amount}
            onChangeText={setAmount}
            placeholder="0,00"
            keyboardType="numbers-and-punctuation"
          />
          <Field
            label="Data (DD/MM/AAAA)"
            value={date}
            onChangeText={setDate}
            placeholder="31/12/2027"
            keyboardType="numbers-and-punctuation"
          />
          <Field
            label="Descrição (opcional)"
            value={desc}
            onChangeText={setDesc}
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
                  selected={plannedId === o.planned_entry_id}
                  onPress={() => pickPlanned(o)}
                />
              ))}
            </View>
          )}
        </>
      )}

      <ErrorText message={error} />
      <Btn
        label="Salvar"
        onPress={save}
        disabled={activeAccounts.length === 0}
      />
      <Btn label="Cancelar" variant="outline" onPress={reset} />
    </Card>
  );

  return (
    <Screen>
      <MonthNav month={month} onChange={setMonth} />

      <Card>
        <Title>Saldo das contas</Title>
        {balances.filter((b) => !b.archived).length === 0 ? (
          <Muted>Nenhuma conta cadastrada.</Muted>
        ) : (
          balances
            .filter((b) => !b.archived)
            .map((b) => (
              <Pressable
                key={b.account_id}
                accessibilityRole="button"
                onPress={() => router.push(`/contas/${b.account_id}` as Href)}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  paddingVertical: 8,
                  paddingHorizontal: 4,
                  borderRadius: 8,
                  backgroundColor: pressed ? t.border : "transparent",
                })}
              >
                <Text style={{ flex: 1, color: t.text, fontWeight: "600" }}>
                  {b.name}
                </Text>
                <Text
                  style={{
                    color: b.balance_cents < 0 ? t.error : t.text,
                    fontWeight: "600",
                  }}
                >
                  {formatCents(b.balance_cents)}
                </Text>
                <Ionicons
                  name="chevron-forward"
                  size={18}
                  color={t.textMuted}
                />
              </Pressable>
            ))
        )}
        <Muted>
          Toque numa conta para ver os movimentos e lançar dentro dela. O saldo
          inclui todos os lançamentos, de qualquer data.
        </Muted>
      </Card>

      <Card>
        <Title>Resumo do mês</Title>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: t.textMuted }}>Entradas</Text>
          <Text style={{ color: t.success, fontWeight: "600" }}>
            {formatCents(summary.inc)}
          </Text>
        </View>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: t.textMuted }}>Saídas</Text>
          <Text style={{ color: t.error, fontWeight: "600" }}>
            {formatCents(summary.out)}
          </Text>
        </View>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: t.text, fontWeight: "700" }}>Resultado</Text>
          <Text
            style={{
              color: summary.result < 0 ? t.error : t.text,
              fontWeight: "700",
            }}
          >
            {formatCents(summary.result)}
          </Text>
        </View>
      </Card>

      <Transferencias month={month} onChanged={load} />

      {mode === "new" ? (
        formCard
      ) : (
        <Btn label="+ Novo lançamento" onPress={openNew} />
      )}
      {mode === null || mode === "new" ? (
        <ErrorText message={mode === null ? error : ""} />
      ) : null}

      {txs.length === 0 ? <Muted>Nenhum lançamento neste mês.</Muted> : null}

      <Card>
        <Title>Lançamentos do mês</Title>
        <Muted>Toque num lançamento para ver as opções.</Muted>
        {txs.length === 0 ? <Muted>Nenhum lançamento neste mês.</Muted> : null}
        {txs.map((x) => {
          if (mode === x.id) return <View key={x.id}>{formCard}</View>;
          const tp = typeMap.get(x.type_id);
          const sign = tp?.effect === -1 ? "−" : "+";
          const color = tp?.effect === -1 ? t.error : t.success;
          const isCardPayment = x.card_id !== null;
          const title =
            x.description ||
            catMap.get(x.category_id ?? "")?.name ||
            tp?.name ||
            "Lançamento";
          const sub = `${formatDateBR(x.date)} · ${accMap.get(x.account_id)?.name} · ${tp?.name}${
            x.category_id ? ` · ${catMap.get(x.category_id)?.name}` : ""
          }`;
          return (
            <TapRow
              key={x.id}
              onPress={() =>
                setSheet({
                  title,
                  subtitle: sub,
                  amount: `${sign} ${formatCents(x.amount_cents)}`,
                  actions: isCardPayment
                    ? [
                        {
                          label: "Abrir cartão",
                          icon: "card-outline",
                          onPress: () =>
                            router.push(`/cartoes/${x.card_id}` as Href),
                        },
                      ]
                    : [
                        {
                          label: "Editar",
                          icon: "create-outline",
                          onPress: () => edit(x),
                        },
                        {
                          label: "Excluir",
                          icon: "trash-outline",
                          danger: true,
                          onPress: () => remove(x),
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
                    {title}
                  </Text>
                  <Muted>{sub}</Muted>
                  {isCardPayment ? <Muted>Pagamento de fatura</Muted> : null}
                  {x.planned_entry_id ? (
                    <Muted>Vinculado a um previsto</Muted>
                  ) : null}
                </View>
                <Text style={{ color, fontWeight: "700", fontSize: 16 }}>
                  {sign} {formatCents(x.amount_cents)}
                </Text>
              </View>
            </TapRow>
          );
        })}
      </Card>

      <ActionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </Screen>
  );
}
