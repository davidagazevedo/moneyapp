import { MonthNav } from "@/components/month-nav";
import { Card, ErrorText, Muted, Title } from "@/components/ui";
import { useTheme } from "@/theme";
import {
    formatCents,
    formatDateBR,
    friendlyError,
    monthStartISO,
    nextMonthStart,
    todayISO,
} from "@/utils";
import { Ionicons } from "@expo/vector-icons";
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
  deposits_cents: number;
  withdrawals_cents: number;
  transfers_in_cents: number;
  transfers_out_cents: number;
  closing_cents: number;
};
type Tx = {
  id: string;
  account_id: string;
  type_id: string;
  card_id: string | null;
  planned_entry_id: string | null;
  amount_cents: number;
  date: string;
  description: string | null;
};
type Mv = {
  id: string;
  reserve_id: string;
  kind: "deposit" | "withdrawal";
  account_id: string;
  amount_cents: number;
  date: string;
  description: string | null;
};
type Tr = {
  id: string;
  from_account_id: string;
  to_account_id: string;
  amount_cents: number;
  date: string;
  description: string | null;
};
type TType = { id: string; name: string; effect: 1 | -1 };
type Planned = {
  type_id: string;
  planned_cents: number;
  realized_cents: number;
};
type Inv = { total_cents: number; paid_cents: number };
type Dep = { planned_cents: number; realized_cents: number };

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
  const [month, setMonth] = useState(monthStartISO(todayISO()));
  const [accs, setAccs] = useState<Acc[]>([]);
  const [txs, setTxs] = useState<Tx[]>([]);
  const [mvs, setMvs] = useState<Mv[]>([]);
  const [types, setTypes] = useState<TType[]>([]);
  const [reserves, setReserves] = useState<{ id: string; name: string }[]>([]);
  const [planned, setPlanned] = useState<Planned[]>([]);
  const [invoices, setInvoices] = useState<Inv[]>([]);
  const [deps, setDeps] = useState<Dep[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [trs, setTrs] = useState<Tr[]>([]);

  useEffect(() => {
    let alive = true;
    setOpen(null);
    (async () => {
      const next = nextMonthStart(month);
      const [ac, tx, mv, tp, rs, pl, iv, dp, tf] = await Promise.all([
        supabase.rpc("dashboard_month_accounts", { p_month: month }),
        supabase
          .from("transactions")
          .select(
            "id,account_id,type_id,card_id,planned_entry_id,amount_cents,date,description",
          )
          .gte("date", month)
          .lt("date", next)
          .order("date"),
        supabase
          .from("reserve_movements")
          .select("id,reserve_id,kind,account_id,amount_cents,date,description")
          .in("kind", ["deposit", "withdrawal"])
          .not("account_id", "is", null)
          .gte("date", month)
          .lt("date", next)
          .order("date"),
        supabase.from("transaction_types").select("id,name,effect"),
        supabase.from("reserves").select("id,name"),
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
          .from("transfers")
          .select(
            "id,from_account_id,to_account_id,amount_cents,date,description",
          )
          .gte("date", month)
          .lt("date", next)
          .order("date"),
      ]);
      if (!alive) return;
      const err =
        ac.error ??
        tx.error ??
        mv.error ??
        tp.error ??
        rs.error ??
        pl.error ??
        iv.error ??
        dp.error ??
        tf.error;
      if (err) return setError(friendlyError(err));
      setError("");
      setAccs((ac.data ?? []) as Acc[]);
      setTxs(tx.data as Tx[]);
      setMvs(mv.data as Mv[]);
      setTrs(tf.data as Tr[]);
      setTypes(tp.data as TType[]);
      setReserves(rs.data as { id: string; name: string }[]);
      setPlanned(pl.data as Planned[]);
      setInvoices(iv.data as Inv[]);
      setDeps(dp.data as Dep[]);
    })();
    return () => {
      alive = false;
    };
  }, [month]);

  const typeMap = useMemo(() => new Map(types.map((x) => [x.id, x])), [types]);
  const resMap = useMemo(
    () => new Map(reserves.map((r) => [r.id, r.name])),
    [reserves],
  );
  const shown = useMemo(() => accs.filter((a) => !a.archived), [accs]);
  const totals = useMemo(
    () => ({
      opening: shown.reduce((s, a) => s + a.opening_cents, 0),
      closing: shown.reduce((s, a) => s + a.closing_cents, 0),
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
      if (typeMap.get(p.type_id)?.effect === 1) {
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
    let freeInc = 0,
      freeExp = 0;
    for (const x of txs) {
      if (x.planned_entry_id !== null || x.card_id !== null) continue;
      if (typeMap.get(x.type_id)?.effect === 1) freeInc += x.amount_cents;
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
      freeInc,
      freeExp,
    };
  }, [planned, invoices, deps, txs, typeMap]);

  const isFuture = month >= monthStartISO(todayISO());
  const toPay = plan.fExp + plan.fCard + plan.fDep;
  const projected = totals.closing + plan.fInc - toPay;

  function movements(accountId: string) {
    const list: {
      key: string;
      date: string;
      label: string;
      sub: string;
      sign: 1 | -1;
      cents: number;
    }[] = [];
    for (const x of txs) {
      if (x.account_id !== accountId) continue;
      const tp = typeMap.get(x.type_id);
      list.push({
        key: x.id,
        date: x.date,
        label: x.description || tp?.name || "Lançamento",
        sub: x.card_id ? "Pagamento de fatura" : (tp?.name ?? ""),
        sign: tp?.effect === -1 ? -1 : 1,
        cents: x.amount_cents,
      });
    }
    for (const m of mvs) {
      if (m.account_id !== accountId) continue;
      list.push({
        key: m.id,
        date: m.date,
        label: `${m.kind === "deposit" ? "Aporte" : "Resgate"} · ${resMap.get(m.reserve_id) ?? "Reserva"}`,
        sub: "Reserva (não é despesa)",
        sign: m.kind === "deposit" ? -1 : 1,
        cents: m.amount_cents,
      });
    }
    for (const x of trs) {
      if (x.from_account_id !== accountId && x.to_account_id !== accountId)
        continue;
      const out = x.from_account_id === accountId;
      const other =
        accs.find(
          (a) => a.account_id === (out ? x.to_account_id : x.from_account_id),
        )?.name ?? "outra conta";
      list.push({
        key: x.id,
        date: x.date,
        label: out
          ? `Transferência para ${other}`
          : `Transferência de ${other}`,
        sub: x.description || "Transferência entre contas (não é despesa)",
        sign: out ? -1 : 1,
        cents: x.amount_cents,
      });
    }

    return list.sort((a, b) =>
      a.date < b.date ? -1 : a.date > b.date ? 1 : 0,
    );
  }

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
          ver o extrato.
        </Muted>
      </Card>

      {shown.map((a) => {
        const isOpen = open === a.account_id;
        const list = isOpen ? movements(a.account_id) : [];
        return (
          <Card key={a.account_id}>
            <Pressable
              onPress={() => setOpen(isOpen ? null : a.account_id)}
              style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
            >
              <Text
                style={{
                  flex: 1,
                  color: t.text,
                  fontWeight: "700",
                  fontSize: 16,
                }}
              >
                {a.name}
              </Text>
              <Text
                style={{
                  color: a.closing_cents < 0 ? t.error : t.text,
                  fontWeight: "700",
                }}
              >
                {formatCents(a.closing_cents)}
              </Text>
              <Ionicons
                name={isOpen ? "chevron-up" : "chevron-down"}
                size={18}
                color={t.textMuted}
              />
            </Pressable>

            {isOpen ? (
              <View style={{ gap: 8 }}>
                <Line
                  left="Saldo de abertura"
                  right={formatCents(a.opening_cents)}
                />
                <Line
                  left="(+) Entradas"
                  right={formatCents(a.income_cents)}
                  color={t.success}
                />
                <Line
                  left="(−) Saídas"
                  right={formatCents(a.expense_cents)}
                  color={t.error}
                />
                <Line
                  left="(−) Pagamentos de fatura"
                  right={formatCents(a.card_payments_cents)}
                  color={t.error}
                />
                <Line
                  left="(−) Aportes em reservas"
                  right={formatCents(a.deposits_cents)}
                />
                <Line
                  left="(+) Resgates de reservas"
                  right={formatCents(a.withdrawals_cents)}
                />
                <Line
                  left="(+) Transferências recebidas"
                  right={formatCents(a.transfers_in_cents)}
                />
                <Line
                  left="(−) Transferências enviadas"
                  right={formatCents(a.transfers_out_cents)}
                />
                <View
                  style={{
                    borderTopWidth: 1,
                    borderTopColor: t.border,
                    paddingTop: 8,
                  }}
                >
                  <Line
                    left="Saldo final"
                    right={formatCents(a.closing_cents)}
                    bold
                    color={a.closing_cents < 0 ? t.error : t.text}
                  />
                </View>

                <Text
                  style={{ color: t.text, fontWeight: "700", marginTop: 4 }}
                >
                  Movimentos do mês
                </Text>
                {list.length === 0 ? (
                  <Muted>Nenhum movimento neste mês.</Muted>
                ) : null}
                {list.map((m) => (
                  <View
                    key={m.key}
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      gap: 12,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: t.text }}>
                        {formatDateBR(m.date).slice(0, 5)} · {m.label}
                      </Text>
                      <Muted>{m.sub}</Muted>
                    </View>
                    <Text
                      style={{
                        color: m.sign === 1 ? t.success : t.error,
                        fontWeight: "600",
                      }}
                    >
                      {m.sign === 1 ? "+" : "−"} {formatCents(m.cents)}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </Card>
        );
      })}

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
