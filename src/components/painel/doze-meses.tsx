import { Btn, Card, ErrorText, Field, Muted, Title } from "@/components/ui";
import { useTheme } from "@/theme";
import {
  centsToInput,
  formatCents,
  formatDateBR,
  friendlyError,
  monthLabel,
  nextMonthStart,
  parseMoneyToCents,
} from "@/utils";
import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { supabase } from "../../../lib/supabase";

type Row = {
  month: string;
  planned_income_cents: number;
  planned_expense_cents: number;
  planned_card_cents: number;
  planned_deposits_cents: number;
  planned_receivable_cents: number;
  income_cents: number;
  expense_cents: number;
  card_cents: number;
  deposits_cents: number;
  receivable_cents: number;
  result_cents: number;
  balance_cents: number;
};
type PItem = {
  planned_entry_id: string;
  type_id: string;
  description: string;
  planned_date: string;
  planned_cents: number;
  realized_cents: number;
  transactions_count: number;
};
type InvItem = {
  card_name: string;
  due_date: string;
  total_cents: number;
  paid_cents: number;
};
type DepItem = {
  planned_deposit_id: string;
  reserve_id: string;
  description: string;
  planned_date: string;
  planned_cents: number;
  realized_cents: number;
};
type RecItem = {
  card_id: string;
  person_id: string;
  person_name: string;
  card_name: string;
  due_date: string;
  owed_cents: number;
  received_cents: number;
};
type Detail = {
  items: PItem[];
  invoices: InvItem[];
  deposits: DepItem[];
  receivables: RecItem[];
};
type TType = { id: string; effect: 1 | -1 };

export function Doze({
  margin,
  onSaveMargin,
}: {
  margin: number;
  onSaveMargin: (cents: number) => Promise<string>;
}) {
  const t = useTheme();
  const [rows, setRows] = useState<Row[]>([]);
  const [types, setTypes] = useState<TType[]>([]);
  const [reserves, setReserves] = useState<{ id: string; name: string }[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, Detail>>({});
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [mValue, setMValue] = useState("");
  const [mError, setMError] = useState("");

  useEffect(() => {
    (async () => {
      const [pj, tp, rs] = await Promise.all([
        supabase.rpc("dashboard_projection", { p_months: 12 }),
        supabase.from("transaction_types").select("id,effect"),
        supabase.from("reserves").select("id,name"),
      ]);
      const err = pj.error ?? tp.error ?? rs.error;
      if (err) return setError(friendlyError(err));
      setRows((pj.data ?? []) as Row[]);
      setTypes(tp.data as TType[]);
      setReserves(rs.data as { id: string; name: string }[]);
    })();
  }, []);

  const typeMap = useMemo(
    () => new Map(types.map((x) => [x.id, x.effect])),
    [types],
  );
  const resMap = useMemo(
    () => new Map(reserves.map((r) => [r.id, r.name])),
    [reserves],
  );

  const stats = useMemo(() => {
    if (rows.length === 0) return null;
    let min = rows[0];
    for (const r of rows) if (r.balance_cents < min.balance_cents) min = r;
    const below = rows.filter((r) => r.balance_cents < margin).length;
    return { min, below };
  }, [rows, margin]);

  const toggle = useCallback(
    async (m: string) => {
      if (open === m) return setOpen(null);
      setOpen(m);
      if (details[m]) return;
      const next = nextMonthStart(m);
      const [pl, iv, dp, rc] = await Promise.all([
        supabase
          .from("planned_vs_actual")
          .select(
            "planned_entry_id,type_id,description,planned_date,planned_cents,realized_cents,transactions_count",
          )
          .gte("planned_date", m)
          .lt("planned_date", next)
          .order("planned_date")
          .order("description"),
        supabase
          .from("card_invoices")
          .select("card_name,due_date,total_cents,paid_cents")
          .eq("due_month", m)
          .eq("card_archived", false)
          .order("due_date"),
        supabase
          .from("planned_deposits_vs_actual")
          .select(
            "planned_deposit_id,reserve_id,description,planned_date,planned_cents,realized_cents",
          )
          .eq("month", m)
          .order("planned_date"),
        supabase
                    .from("third_party_flows")
          .select(
            "card_id,person_id,person_name,card_name,due_date,owed_cents,received_cents",
          )
          .eq("due_month", m)
          .order("due_date")
          .order("person_name"),
      ]);
      const err = pl.error ?? iv.error ?? dp.error ?? rc.error;
      if (err) return setError(friendlyError(err));
      setDetails((d) => ({
        ...d,
        [m]: {
          items: pl.data as PItem[],
          invoices: iv.data as InvItem[],
          deposits: dp.data as DepItem[],
          receivables: rc.data as RecItem[],
        },
      }));
    },
    [open, details],
  );

  async function saveMargin() {
    setMError("");
    const cents = mValue.trim() === "" ? 0 : parseMoneyToCents(mValue);
    if (cents === null || cents < 0)
      return setMError("Margem inválida. Use o formato 1.234,56");
    const msg = await onSaveMargin(cents);
    if (msg) return setMError(msg);
    setEditing(false);
  }

  function itemLine(
    key: string,
    date: string,
    label: string,
    planned: number,
    realized: number,
    started: boolean,
  ) {
    return (
      <View
        key={key}
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.text }}>
            {formatDateBR(date).slice(0, 5)} · {label}
          </Text>
          {started ? <Muted>Realizado {formatCents(realized)}</Muted> : null}
        </View>
        <Text style={{ color: t.text, fontWeight: "600" }}>
          {formatCents(planned)}
        </Text>
      </View>
    );
  }

  return (
    <>
      <ErrorText message={error} />

      <Card>
        <Title>Margem de segurança</Title>
        {editing ? (
          <>
            <Field
              label="Saldo mínimo que você aceita ter (R$)"
              value={mValue}
              onChangeText={setMValue}
              keyboardType="numbers-and-punctuation"
              placeholder="2.000,00"
            />
            <ErrorText message={mError} />
            <Btn label="Salvar" onPress={saveMargin} />
            <Btn
              label="Cancelar"
              variant="outline"
              onPress={() => {
                setEditing(false);
                setMError("");
              }}
            />
          </>
        ) : (
          <>
            <Text style={{ color: t.text, fontWeight: "700", fontSize: 18 }}>
              {formatCents(margin)}
            </Text>
            <Muted>
              Usada para marcar os meses críticos e a linha tracejada dos
              gráficos.
            </Muted>
            <Btn
              small
              variant="outline"
              label="Alterar margem"
              onPress={() => {
                setMValue(centsToInput(margin));
                setMError("");
                setEditing(true);
              }}
            />
          </>
        )}
      </Card>

      {stats ? (
        <Card>
          <Text
            style={{
              color: stats.below === 0 ? t.success : t.error,
              fontWeight: "800",
              fontSize: 18,
            }}
          >
            {stats.below === 0
              ? "Nenhum mês abaixo da margem"
              : `${stats.below} ${stats.below === 1 ? "mês abaixo" : "meses abaixo"} da margem`}
          </Text>
          <Muted>
            Menor saldo: {formatCents(stats.min.balance_cents)} em{" "}
            {monthLabel(stats.min.month)}.
          </Muted>
          <Muted>
            Cada mês mostra o que ainda falta realizar, inclusive o que
            terceiros devem pagar das faturas. O saldo parte do que há hoje nas
            contas ativas. Reservas ficam de fora.
          </Muted>
        </Card>
      ) : null}

      {rows.map((r) => {
        const isOpen = open === r.month;
        const d = details[r.month];
        const spend = r.expense_cents + r.card_cents;
        const bad =
          r.balance_cents < 0
            ? "Saldo negativo"
            : r.balance_cents < margin
              ? "Abaixo da margem"
              : "";
                const hasRec = r.receivable_cents !== 0 || r.planned_receivable_cents !== 0;
        const differs =
          r.planned_income_cents !== r.income_cents ||
          r.planned_expense_cents !== r.expense_cents ||
          r.planned_card_cents !== r.card_cents ||
          r.planned_deposits_cents !== r.deposits_cents ||
          r.planned_receivable_cents !== r.receivable_cents;
        const incomes =
          d?.items.filter((i) => typeMap.get(i.type_id) === 1) ?? [];
        const expenses =
          d?.items.filter((i) => typeMap.get(i.type_id) !== 1) ?? [];
        return (
          <Card key={r.month}>
            <Pressable onPress={() => toggle(r.month)} style={{ gap: 8 }}>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
              >
                <View style={{ flex: 1 }}>
                  <Text
                    style={{ color: t.text, fontWeight: "700", fontSize: 16 }}
                  >
                    {monthLabel(r.month)}
                  </Text>
                  {bad ? (
                    <Text
                      style={{
                        color: t.error,
                        fontSize: 13,
                        fontWeight: "600",
                      }}
                    >
                      {bad}
                    </Text>
                  ) : null}
                </View>
                <View style={{ alignItems: "flex-end" }}>
                  <Text
                    style={{
                      color: r.balance_cents < margin ? t.error : t.success,
                      fontWeight: "700",
                    }}
                  >
                    {formatCents(r.balance_cents)}
                  </Text>
                  <Muted>saldo ao fim do mês</Muted>
                </View>
                <Ionicons
                  name={isOpen ? "chevron-up" : "chevron-down"}
                  size={18}
                  color={t.textMuted}
                />
              </View>
              <View style={{ gap: 4 }}>
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                  }}
                >
                  <Text style={{ color: t.textMuted }}>Receitas</Text>
                  <Text style={{ color: t.success, fontWeight: "600" }}>
                    {formatCents(r.income_cents)}
                  </Text>
                </View>
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                  }}
                >
                  <Text style={{ color: t.textMuted }}>
                    Despesas (com faturas)
                  </Text>
                  <Text style={{ color: t.error, fontWeight: "600" }}>
                    {formatCents(spend)}
                  </Text>
                </View>
                {hasRec ? (
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                    }}
                  >
                    <Text style={{ color: t.textMuted }}>
                      A receber de terceiros
                    </Text>
                    <Text style={{ color: t.success, fontWeight: "600" }}>
                      {formatCents(r.receivable_cents)}
                    </Text>
                  </View>
                ) : null}
                {r.deposits_cents > 0 ? (
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                    }}
                  >
                    <Text style={{ color: t.textMuted }}>
                      Aportes em reservas
                    </Text>
                    <Text style={{ color: t.text, fontWeight: "600" }}>
                      {formatCents(r.deposits_cents)}
                    </Text>
                  </View>
                ) : null}
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                  }}
                >
                  <Text style={{ color: t.text, fontWeight: "700" }}>
                    Resultado do mês
                  </Text>
                  <Text
                    style={{
                      color: r.result_cents < 0 ? t.error : t.text,
                      fontWeight: "700",
                    }}
                  >
                    {formatCents(r.result_cents)}
                  </Text>
                </View>
              </View>
              {differs ? (
                <Muted>
                  Previsto original: receitas{" "}
                  {formatCents(r.planned_income_cents)} · despesas{" "}
                  {formatCents(r.planned_expense_cents + r.planned_card_cents)}
                  {r.planned_receivable_cents > 0
                    ? ` · a receber ${formatCents(r.planned_receivable_cents)}`
                    : ""}
                  {r.planned_deposits_cents > 0
                    ? ` · aportes ${formatCents(r.planned_deposits_cents)}`
                    : ""}
                </Muted>
              ) : null}
            </Pressable>

            {isOpen ? (
              <View
                style={{
                  gap: 10,
                  borderTopWidth: 1,
                  borderTopColor: t.border,
                  paddingTop: 10,
                }}
              >
                {!d ? <Muted>Carregando...</Muted> : null}
                {d ? (
                  <>
                    <Text style={{ color: t.text, fontWeight: "700" }}>
                      Receitas planejadas
                    </Text>
                    {incomes.length === 0 ? (
                      <Muted>Nenhuma receita planejada.</Muted>
                    ) : null}
                    {incomes.map((i) =>
                      itemLine(
                        i.planned_entry_id,
                        i.planned_date,
                        i.description,
                        i.planned_cents,
                        i.realized_cents,
                        i.transactions_count > 0,
                      ),
                    )}

                    <Text
                      style={{ color: t.text, fontWeight: "700", marginTop: 4 }}
                    >
                      Despesas planejadas
                    </Text>
                    {expenses.length === 0 ? (
                      <Muted>Nenhuma despesa planejada.</Muted>
                    ) : null}
                    {expenses.map((i) =>
                      itemLine(
                        i.planned_entry_id,
                        i.planned_date,
                        i.description,
                        i.planned_cents,
                        i.realized_cents,
                        i.transactions_count > 0,
                      ),
                    )}

                    {d.invoices.length > 0 ? (
                      <>
                        <Text
                          style={{
                            color: t.text,
                            fontWeight: "700",
                            marginTop: 4,
                          }}
                        >
                          Faturas de cartão
                        </Text>
                        {d.invoices.map((v) =>
                          itemLine(
                            `${v.card_name}-${v.due_date}`,
                            v.due_date,
                            `Fatura ${v.card_name}`,
                            v.total_cents,
                            v.paid_cents,
                            v.paid_cents > 0,
                          ),
                        )}
                      </>
                    ) : null}

                    {d.receivables.length > 0 ? (
                      <>
                        <Text
                          style={{
                            color: t.text,
                            fontWeight: "700",
                            marginTop: 4,
                          }}
                        >
                          A receber de terceiros
                        </Text>
                        {d.receivables.map((v) =>
                          itemLine(
                            `${v.card_id}-${v.person_id}-${v.due_date}`,
                            v.due_date,
                            `${v.person_name} · ${v.card_name}`
                            v.owed_cents,
                            v.received_cents,
                            v.received_cents > 0,
                          ),
                        )}
                      </>
                    ) : null}

                    {d.deposits.length > 0 ? (
                      <>
                        <Text
                          style={{
                            color: t.text,
                            fontWeight: "700",
                            marginTop: 4,
                          }}
                        >
                          Aportes em reservas
                        </Text>
                        {d.deposits.map((p) =>
                          itemLine(
                            p.planned_deposit_id,
                            p.planned_date,
                            `${p.description} · ${resMap.get(p.reserve_id) ?? "Reserva"}`,
                            p.planned_cents,
                            p.realized_cents,
                            p.realized_cents > 0,
                          ),
                        )}
                      </>
                    ) : null}
                  </>
                ) : null}
              </View>
            ) : null}
          </Card>
        );
      })}
    </>
  );
}
