import {
  ActionSheet,
  SheetAction,
  SheetState,
  TapRow,
} from "@/components/actions";
import { Card, ErrorText, Muted, Title } from "@/components/ui";
import { useTheme } from "@/theme";
import { formatCents, formatDateBR, friendlyError, todayISO } from "@/utils";
import { Href, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { supabase } from "../../lib/supabase";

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

export function ReceberMes({
  month,
  onTotals,
}: {
  month: string;
  // valores líquidos: a receber menos a pagar
  onTotals: (totals: { planned: number; received: number }) => void;
}) {
  const t = useTheme();
  const router = useRouter();
  const [recs, setRecs] = useState<Rec[]>([]);
  const [pays, setPays] = useState<Pay[]>([]);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<SheetState>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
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
    ]).then(([rc, pg]) => {
      if (!alive) return;
      const err = rc.error ?? pg.error;
      if (err) {
        setError(friendlyError(err));
        setRecs([]);
        setPays([]);
        onTotals({ planned: 0, received: 0 });
        return;
      }
      const r = rc.data as Rec[];
      const p = pg.data as Pay[];
      setError("");
      setRecs(r);
      setPays(p);
      onTotals({
        planned:
          r.reduce((s, x) => s + x.owed_cents, 0) -
          p.reduce((s, x) => s + x.owed_cents, 0),
        received:
          r.reduce((s, x) => s + x.received_cents, 0) -
          p.reduce((s, x) => s + x.paid_cents, 0),
      });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  function statusOf(owed: number, got: number, due: string, label: string) {
    if (got === 0)
      return due < todayISO()
        ? { text: "Atrasada", color: t.error }
        : { text: label, color: t.textMuted };
    if (got < owed) return { text: "Em parte", color: t.primary };
    if (got === owed) return { text: "Quitada", color: t.success };
    return { text: "Acima do valor", color: t.error };
  }

  function recActions(r: Rec): SheetAction[] {
    if (r.source === "card")
      return [
        {
          label: "Registrar recebimento",
          icon: "cash-outline",
          onPress: () => router.push(`/receber/${r.person_id}` as Href),
        },
        {
          label: "Abrir cartão",
          icon: "card-outline",
          onPress: () => router.push(`/cartoes/${r.source_id}` as Href),
        },
      ];
    if (r.source === "shared")
      return [
        {
          label: "Abrir despesas compartilhadas",
          icon: "people-circle-outline",
          onPress: () => router.push("/compartilhadas" as Href),
        },
      ];
    return [
      {
        label: "Abrir empréstimo",
        icon: "swap-horizontal-outline",
        onPress: () => router.push(`/emprestimos?open=${r.ref_id}` as Href),
      },
    ];
  }

  if (recs.length === 0 && pays.length === 0 && !error) return null;

  const remaining = recs.reduce(
    (s, r) => s + Math.max(r.owed_cents - r.received_cents, 0),
    0,
  );
  const toPay = pays.reduce(
    (s, r) => s + Math.max(r.owed_cents - r.paid_cents, 0),
    0,
  );

  return (
    <>
      {recs.length > 0 || error ? (
        <Card>
          <Title>A receber de terceiros</Title>
          <Muted>
            Faturas de cartão, despesas compartilhadas e empréstimos que vencem
            neste mês. Ainda falta receber {formatCents(remaining)}. Toque numa
            linha para ver as opções.
          </Muted>
          <ErrorText message={error} />
          {recs.map((r) => {
            const st = statusOf(
              r.owed_cents,
              r.received_cents,
              r.due_date,
              "A receber",
            );
            const sub = `${r.title} · vence ${formatDateBR(r.due_date)}`;
            return (
              <TapRow
                key={`${r.source}-${r.source_id}-${r.person_id}`}
                onPress={() =>
                  setSheet({
                    title: r.person_name,
                    subtitle: `${sub} · ${st.text}`,
                    amount: formatCents(r.owed_cents),
                    actions: recActions(r),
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
                      {r.person_name}
                    </Text>
                    <Muted>{sub}</Muted>
                  </View>
                  <View style={{ alignItems: "flex-end", gap: 2 }}>
                    <Text style={{ color: t.text, fontWeight: "700" }}>
                      {formatCents(r.owed_cents)}
                    </Text>
                    <Text
                      style={{
                        color: st.color,
                        fontSize: 13,
                        fontWeight: "600",
                      }}
                    >
                      {st.text}
                    </Text>
                  </View>
                </View>
                <Muted>Recebido {formatCents(r.received_cents)}</Muted>
              </TapRow>
            );
          })}
        </Card>
      ) : null}

      {pays.length > 0 ? (
        <Card>
          <Title>A pagar (empréstimos que peguei)</Title>
          <Muted>
            Parcelas que vencem neste mês. Ainda falta pagar{" "}
            {formatCents(toPay)}.
          </Muted>
          {pays.map((p) => {
            const st = statusOf(
              p.owed_cents,
              p.paid_cents,
              p.due_date,
              "A pagar",
            );
            const sub = `${p.title} · vence ${formatDateBR(p.due_date)}`;
            return (
              <TapRow
                key={p.installment_id}
                onPress={() =>
                  setSheet({
                    title: p.person_name,
                    subtitle: `${sub} · ${st.text}`,
                    amount: formatCents(p.owed_cents),
                    actions: [
                      {
                        label: "Abrir empréstimo",
                        icon: "swap-horizontal-outline",
                        onPress: () =>
                          router.push(`/emprestimos?open=${p.loan_id}` as Href),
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
                      {p.person_name}
                    </Text>
                    <Muted>{sub}</Muted>
                  </View>
                  <View style={{ alignItems: "flex-end", gap: 2 }}>
                    <Text style={{ color: t.text, fontWeight: "700" }}>
                      {formatCents(p.owed_cents)}
                    </Text>
                    <Text
                      style={{
                        color: st.color,
                        fontSize: 13,
                        fontWeight: "600",
                      }}
                    >
                      {st.text}
                    </Text>
                  </View>
                </View>
                <Muted>Pago {formatCents(p.paid_cents)}</Muted>
              </TapRow>
            );
          })}
        </Card>
      ) : null}

      <ActionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </>
  );
}
