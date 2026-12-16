import { Card, ErrorText, Muted, Screen, Title } from "@/components/ui";
import { useTheme } from "@/theme";
import { formatCents, friendlyError } from "@/utils";
import { Ionicons } from "@expo/vector-icons";
import { Href, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { supabase } from "../../../../lib/supabase";

type Bal = {
  person_id: string;
  name: string;
  archived: boolean;
  owed_due_cents: number;
  owed_future_cents: number;
  received_cents: number;
};

export default function Receber() {
  const t = useTheme();
  const router = useRouter();
  const [items, setItems] = useState<Bal[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    supabase
      .from("person_balances")
      .select(
        "person_id,name,archived,owed_due_cents,owed_future_cents,received_cents",
      )
      .order("name")
      .then(({ data, error }) => {
        if (error) setError(friendlyError(error));
        else setItems(data as Bal[]);
      });
  }, []);

  // pessoa arquivada só aparece se ainda houver saldo
  const shown = useMemo(
    () =>
      items.filter(
        (b) =>
          !b.archived ||
          b.owed_due_cents + b.owed_future_cents - b.received_cents !== 0,
      ),
    [items],
  );

  const totals = useMemo(() => {
    let now = 0;
    let future = 0;
    for (const b of shown) {
      now += b.owed_due_cents - b.received_cents;
      future += b.owed_future_cents;
    }
    return { now, future };
  }, [shown]);

  return (
    <Screen>
      <ErrorText message={error} />

      <Card>
        <Title>A receber de terceiros</Title>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: t.textMuted }}>Para receber agora</Text>
          <Text
            style={{
              color: totals.now > 0 ? t.text : t.success,
              fontWeight: "700",
            }}
          >
            {formatCents(totals.now)}
          </Text>
        </View>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: t.textMuted }}>Faturas futuras</Text>
          <Text style={{ color: t.text, fontWeight: "600" }}>
            {formatCents(totals.future)}
          </Text>
        </View>
        <Muted>
          "Agora" é o que já venceu até este mês menos o que já foi recebido.
          Valor negativo significa que a pessoa pagou adiantado.
        </Muted>
      </Card>

      <Card>
        <Title>Pessoas</Title>
        <Muted>
          Toque numa pessoa para ver as faturas dela e registrar recebimentos.
        </Muted>
        {shown.length === 0 ? (
          <Muted>
            Nenhuma pessoa ainda. Cadastre em Cadastros → Pessoas e lance
            compras de terceiros nos cartões.
          </Muted>
        ) : null}
        {shown.map((b) => {
          const now = b.owed_due_cents - b.received_cents;
          return (
            <Pressable
              key={b.person_id}
              accessibilityRole="button"
              onPress={() => router.push(`/receber/${b.person_id}` as Href)}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                paddingVertical: 10,
                borderTopWidth: 1,
                borderTopColor: t.border,
                backgroundColor: pressed ? t.border : "transparent",
              })}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={{
                    color: b.archived ? t.textMuted : t.text,
                    fontWeight: "700",
                    fontSize: 16,
                  }}
                >
                  {b.name}
                  {b.archived ? " (arquivada)" : ""}
                </Text>
                <Muted>
                  Futuras {formatCents(b.owed_future_cents)} · já recebido{" "}
                  {formatCents(b.received_cents)}
                </Muted>
              </View>
              <Text
                style={{
                  color: now > 0 ? t.text : t.success,
                  fontWeight: "700",
                }}
              >
                {formatCents(now)}
              </Text>
              <Ionicons name="chevron-forward" size={18} color={t.textMuted} />
            </Pressable>
          );
        })}
      </Card>
    </Screen>
  );
}
