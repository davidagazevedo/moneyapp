import { MonthNav } from "@/components/month-nav";
import { Card, ErrorText, Muted, Title } from "@/components/ui";
import { useTheme } from "@/theme";
import {
  formatCents,
  friendlyError,
  monthStartISO,
  nextMonthStart,
  todayISO,
} from "@/utils";
import { Ionicons } from "@expo/vector-icons";
import { Href, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { supabase } from "../../../lib/supabase";

type Acc = {
  account_id: string;
  name: string;
  archived: boolean;
  opening_cents: number;
  income_cents: number;
  expense_cents: number;
  card_payments_cents: number;
  closing_cents: number;
};
type Tx = {
  type_id: string;
  card_id: string | null;
  planned_entry_id: string | null;
  amount_cents: number;
};
type TType = { id: string; effect: 1 | -1 };
type Planned = {
  type_id: string;
  planned_cents: number;
  realized_cents: number;
};
type Inv = { total_cents: number; paid_cents: number };
type Dep = { planned_cents: number; realized_cents: number };
type Rcv = { owed_cents: number; received_cents: number };
type Pay = { owed_cents: number; paid_cents: number };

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

export function Mes() {
  const t = useTheme();
  const router = useRouter();
  const [month, setMonth] = useState(monthStartISO(todayISO()));
  const [accs, setAccs] = useState<Acc[]>([]);
  const [txs, setTxs] = useState<Tx[]>([]);
  const [types, setTypes] = useState<TType[]>([]);
  const [planned, setPlanned] = useState<Planned[]>([]);
  const [invoices, setInvoices] = useState<Inv[]>([]);
  const [deps, setDeps] = useState<Dep[]>([]);
  const [rcv, setRcv] = useState<Rcv[]>([]);
  const [pay, setPay] = useState<Pay[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      const next = nextMonthStart(month);
      const [ac, tx, tp, pl, iv, dp, rv, pv] = await Promise.all([
        supabase.rpc("dashboard_month_accounts", { p_month: month }),
        supabase
          .from("transactions")
          .select("type_id,card_id,planned_entry_id,amount_cents")
          .gte("date", month)
          .lt("date", next),
        supabase.from("transaction_types").select("id,effect"),
        supabase
          .from("planned_vs_actual")
          .select("type_id,planned_cents,realized_cents")
          .gte("planned_date", month)
          .lt("planned_date", next),
        supabase
          .from("card_invoices")
          .select("total_cents,paid_cents")
          .eq("due_month", month)
          .eq("card_archived", false),
        supabase
          .from("planned_deposits_vs_actual")
          .select("planned_cents,realized_cents")
          .eq("month", month),
        supabase
          .from("third_party_receivables")
          .select("owed_cents,received_cents")
          .eq("due_month", month),
        supabase
          .from("third_party_payables")
          .select("owed_cents,paid_cents")
          .eq("due_month", month),
      ]);
      if (!alive) return;
      const err =
        ac.error ??
        tx.error ??
        tp.error ??
        pl.error ??
        iv.error ??
        dp.error ??
        rv.error ??
        pv.error;
      if (err) return setError(friendlyError(err));
      setError("");
      setAccs((ac.data ?? []) as Acc[]);
      setTxs(tx.data as Tx[]);
      setTypes(tp.data as TType[]);
      setPlanned(pl.data as Planned[]);
      setInvoices(iv.data as Inv[]);
      setDeps(dp.data as Dep[]);
      setRcv(rv.data as Rcv[]);
      setPay(pv.data as Pay[]);
    })();
    return () => {
      alive = false;
    };
  }, [month]);

  const typeMap = useMemo(
    () => new Map(types.map((x) => [x.id, x.effect])),
    [types],
  );
  const shown = useMemo(() => accs.filter((a) => !a.archived), [accs]);
  const totals = useMemo(
    () => ({
      opening: shown.reduce((s, a) => s + a.opening_cents, 0),
      closing: shown.reduce((s, a) => s + a.closing_cents, 0),
      income: shown.reduce((s, a) => s + a.income_cents, 0),
      expense: shown.reduce((s, a) => s + a.expense_cents, 0),
      cardPaid: shown.reduce((s, a) => s + a.card_payments_cents, 0),
    }),
    [shown],
  );

  const plan = useMemo(() => {
    let pInc = 0,
      rInc = 0,
      fInc = 0,
      pExp = 0,
      rExp = 0,
      fExp = 0;
    for (const p of planned) {
      const left = Math.max(p.planned_cents - p.realized_cents, 0);
      if (typeMap.get(p.type_id) === 1) {
        pInc += p.planned_cents;
        rInc += p.realized_cents;
        fInc += left;
      } else {
        pExp += p.planned_cents;
        rExp += p.realized_cents;
        fExp += left;
      }
    }
    const pCard = invoices.reduce((s, i) => s + i.total_cents, 0);
    const rCard = invoices.reduce((s, i) => s + i.paid_cents, 0);
    const fCard = invoices.reduce(
      (s, i) => s + Math.max(i.total_cents - i.paid_cents, 0),
      0,
    );
    const pDep = deps.reduce((s, d) => s + d.planned_cents, 0);
    const rDep = deps.reduce((s, d) => s + d.realized_cents, 0);
    const fDep = deps.reduce(
      (s, d) => s + Math.max(d.planned_cents - d.realized_cents, 0),
      0,
    );
    const pRec = rcv.reduce((s, r) => s + r.owed_cents, 0);
    const rRec = rcv.reduce((s, r) => s + r.received_cents, 0);
    const fRec = rcv.reduce(
      (s, r) => s + Math.max(r.owed_cents - r.received_cents, 0),
      0,
    );
    const pPay = pay.reduce((s, r) => s + r.owed_cents, 0);
    const rPay = pay.reduce((s, r) => s + r.paid_cents, 0);
    const fPay = pay.reduce(
      (s, r) => s + Math.max(r.owed_cents - r.paid_cents, 0),
      0,
    );
    let freeInc = 0,
      freeExp = 0;
    for (const x of txs) {
      if (x.planned_entry_id !== null || x.card_id !== null) continue;
      if (typeMap.get(x.type_id) === 1) freeInc += x.amount_cents;
      else freeExp += x.amount_cents;
    }
    return {
      pInc,
      rInc,
      fInc,
      pExp,
      rExp,
      fExp,
      pCard,
      rCard,
      fCard,
      pDep,
      rDep,
      fDep,
      pRec,
      rRec,
      fRec,
      pPay,
      rPay,
      fPay,
      freeInc,
      freeExp,
    };
  }, [planned, invoices, deps, rcv, pay, txs, typeMap]);

  const isFuture = month >= monthStartISO(todayISO());
  const toPay = plan.fExp + plan.fCard + plan.fDep + plan.fPay;
  const projected = totals.closing + plan.fInc + plan.fRec - toPay;

  return (
    <>
      <MonthNav month={month} onChange={setMonth} />
      <ErrorText message={error} />

      <Card>
        <Title>Saldo das contas</Title>
        {shown.length === 0 ? <Muted>Nenhuma conta ativa.</Muted> : null}
        <Line
          left="Saldo total ao fim do mês"
          right={formatCents(totals.closing)}
          bold
          color={totals.closing < 0 ? t.error : t.text}
        />
        <Muted>
          Abertura do mês: {formatCents(totals.opening)}. Toque numa conta para
          ver os movimentos e lançar dentro dela.
        </Muted>
        {shown.map((a) => (
          <Pressable
            key={a.account_id}
            accessibilityRole="button"
            onPress={() => router.push(`/contas/${a.account_id}` as Href)}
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
              {a.name}
            </Text>
            <Text
              style={{
                color: a.closing_cents < 0 ? t.error : t.text,
                fontWeight: "600",
              }}
            >
              {formatCents(a.closing_cents)}
            </Text>
            <Ionicons name="chevron-forward" size={18} color={t.textMuted} />
          </Pressable>
        ))}
      </Card>
      <Card>
        <Title>Movimento das contas no mês</Title>
        <Line
          left="Entradas (receitas)"
          right={formatCents(totals.income)}
          color={t.success}
        />
        <Line
          left="Saídas (despesas)"
          right={formatCents(totals.expense)}
          color={t.error}
        />
        <Line
          left="Pagamentos de fatura"
          right={formatCents(totals.cardPaid)}
          color={t.error}
        />
        <View
          style={{ borderTopWidth: 1, borderTopColor: t.border, paddingTop: 8 }}
        >
          <Line
            left="Resultado"
            right={formatCents(
              totals.income - totals.expense - totals.cardPaid,
            )}
            bold
            color={
              totals.income - totals.expense - totals.cardPaid < 0
                ? t.error
                : t.text
            }
          />
        </View>
        <Muted>
          Soma de todas as contas ativas. Transferências, aportes, recebimentos
          de pessoas e empréstimos ficam de fora.
        </Muted>
      </Card>
      <Card>
        <Title>Previsto x realizado</Title>
        <Line left="Receitas · previsto" right={formatCents(plan.pInc)} />
        <Line
          left="Receitas · realizado"
          right={formatCents(plan.rInc)}
          color={t.success}
        />
        <Line left="Despesas · previsto" right={formatCents(plan.pExp)} />
        <Line
          left="Despesas · realizado"
          right={formatCents(plan.rExp)}
          color={t.error}
        />
        {invoices.length > 0 ? (
          <>
            <Line
              left="Faturas de cartão · previstas"
              right={formatCents(plan.pCard)}
            />
            <Line
              left="Faturas de cartão · pagas"
              right={formatCents(plan.rCard)}
              color={t.error}
            />
          </>
        ) : null}
        {rcv.length > 0 ? (
          <>
            <Line
              left="A receber de terceiros · previsto"
              right={formatCents(plan.pRec)}
            />
            <Line
              left="A receber de terceiros · recebido"
              right={formatCents(plan.rRec)}
              color={t.success}
            />
          </>
        ) : null}
        {pay.length > 0 ? (
          <>
            <Line
              left="Empréstimos a pagar · previstos"
              right={formatCents(plan.pPay)}
            />
            <Line
              left="Empréstimos a pagar · pagos"
              right={formatCents(plan.rPay)}
              color={t.error}
            />
          </>
        ) : null}
        {deps.length > 0 ? (
          <>
            <Line
              left="Aportes em reservas · previstos"
              right={formatCents(plan.pDep)}
            />
            <Line
              left="Aportes em reservas · realizados"
              right={formatCents(plan.rDep)}
            />
          </>
        ) : null}
        {plan.freeInc > 0 || plan.freeExp > 0 ? (
          <Muted>
            Lançado sem previsão: receitas {formatCents(plan.freeInc)} ·
            despesas {formatCents(plan.freeExp)}.
          </Muted>
        ) : null}
      </Card>

      {isFuture ? (
        <Card>
          <Title>Ainda falta neste mês</Title>
          <Line
            left="Falta receber"
            right={formatCents(plan.fInc)}
            color={t.success}
            bold
          />
          {rcv.length > 0 ? (
            <Line
              left="Falta receber de terceiros e empréstimos"
              right={formatCents(plan.fRec)}
              color={t.success}
              bold
            />
          ) : null}
          <Line
            left="Falta pagar (despesas)"
            right={formatCents(plan.fExp)}
            color={t.error}
            bold
          />
          <Line
            left="Falta pagar (faturas)"
            right={formatCents(plan.fCard)}
            color={t.error}
            bold
          />
          {pay.length > 0 ? (
            <Line
              left="Falta pagar (empréstimos)"
              right={formatCents(plan.fPay)}
              color={t.error}
              bold
            />
          ) : null}
          <Line
            left="Falta aportar em reservas"
            right={formatCents(plan.fDep)}
            bold
          />
          <View
            style={{
              borderTopWidth: 1,
              borderTopColor: t.border,
              paddingTop: 8,
            }}
          >
            <Line
              left="Saldo projetado ao fim do mês"
              right={formatCents(projected)}
              bold
              color={projected < 0 ? t.error : t.text}
            />
          </View>
          <Muted>
            Saldo atual das contas mais o que falta receber, menos o que falta
            pagar e aportar.
          </Muted>
        </Card>
      ) : null}
    </>
  );
}
