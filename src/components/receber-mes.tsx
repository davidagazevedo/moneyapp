import { ActionSheet, SheetState, TapRow } from "@/components/actions";
import { Card, ErrorText, Muted, Title } from "@/components/ui";
import { useTheme } from "@/theme";
import { formatCents, formatDateBR, friendlyError, todayISO } from "@/utils";
import { Href, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { supabase } from "../../lib/supabase";

type Row = {
  card_id: string;
  card_name: string;
  person_id: string;
  person_name: string;
  due_date: string;
  owed_cents: number;
  received_cents: number;
};

export function ReceberMes({
  month,
  onTotals,
}: {
  month: string;
  onTotals: (totals: { planned: number; received: number }) => void;
}) {
  const t = useTheme();
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<SheetState>(null);

  useEffect(() => {
    let alive = true;
    supabase
      .from("card_person_invoices")
      .select(
        "card_id,card_name,person_id,person_name,due_date,owed_cents,received_cents",
      )
      .eq("due_month", month)
      .order("due_date")
      .order("person_name")
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) {
          setError(friendlyError(error));
          setRows([]);
          onTotals({ planned: 0, received: 0 });
          return;
        }
        const list = data as Row[];
        setError("");
        setRows(list);
        onTotals({
          planned: list.reduce((s, r) => s + r.owed_cents, 0),
          received: list.reduce((s, r) => s + r.received_cents, 0),
        });
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  function statusOf(r: Row) {
    if (r.received_cents === 0)
      return r.due_date < todayISO()
        ? { text: "Atrasada", color: t.error }
        : { text: "A receber", color: t.textMuted };
    if (r.received_cents < r.owed_cents)
      return { text: "Recebido em parte", color: t.primary };
    if (r.received_cents === r.owed_cents)
      return { text: "Recebido", color: t.success };
    return { text: "Recebido a maior", color: t.error };
  }

  if (rows.length === 0 && !error) return null;

  const remaining = rows.reduce(
    (s, r) => s + Math.max(r.owed_cents - r.received_cents, 0),
    0,
  );

  return (
    <Card>
      <Title>A receber de terceiros</Title>
      <Muted>
        Parte de terceiros nas faturas que vencem neste mês. Ainda falta receber{" "}
        {formatCents(remaining)}. Toque numa linha para ver as opções.
      </Muted>
      <ErrorText message={error} />
      {rows.map((r) => {
        const st = statusOf(r);
        const sub = `Fatura ${r.card_name} · vence ${formatDateBR(r.due_date)}`;
        return (
          <TapRow
            key={`${r.card_id}-${r.person_id}-${r.due_date}`}
            onPress={() =>
              setSheet({
                title: r.person_name,
                subtitle: `${sub} · ${st.text}`,
                amount: formatCents(r.owed_cents),
                actions: [
                  {
                    label: "Registrar recebimento",
                    icon: "cash-outline",
                    onPress: () =>
                      router.push(`/receber/${r.person_id}` as Href),
                  },
                  {
                    label: "Abrir cartão",
                    icon: "card-outline",
                    onPress: () => router.push(`/cartoes/${r.card_id}` as Href),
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
                  {r.person_name}
                </Text>
                <Muted>{sub}</Muted>
              </View>
              <View style={{ alignItems: "flex-end", gap: 2 }}>
                <Text style={{ color: t.text, fontWeight: "700" }}>
                  {formatCents(r.owed_cents)}
                </Text>
                <Text
                  style={{ color: st.color, fontSize: 13, fontWeight: "600" }}
                >
                  {st.text}
                </Text>
              </View>
            </View>
            <Muted>Recebido {formatCents(r.received_cents)}</Muted>
          </TapRow>
        );
      })}
      <ActionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </Card>
  );
}
