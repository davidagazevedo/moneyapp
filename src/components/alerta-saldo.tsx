import { loadPlanningData } from "@/planning-data";
import { useTheme } from "@/theme";
import { formatCents, monthStartISO, todayISO } from "@/utils";
import { Ionicons } from "@expo/vector-icons";
import { Href, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";

type Neg = { month: string; value: number };

function shortMonth(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  const s = new Date(y, m - 1, 1)
    .toLocaleDateString("pt-BR", { month: "short" })
    .replace(".", "");
  const name = s.charAt(0).toUpperCase() + s.slice(1);
  return y === new Date().getFullYear()
    ? name
    : `${name} ${String(y).slice(2)}`;
}

export function AlertaSaldo() {
  const t = useTheme();
  const router = useRouter();
  const [negs, setNegs] = useState<Neg[]>([]);
  const [months, setMonths] = useState<string[]>([]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      // mês atual + 3 seguintes, sem reservas
      loadPlanningData(monthStartISO(todayISO()), 4, true, false)
        .then((d) => {
          if (!alive || !d.hasBalance) return;
          setMonths(d.months);
          setNegs(
            d.months
              .map((m, i) => ({ month: m, value: d.final[i] }))
              .filter((x) => x.value < 0),
          );
        })
        .catch(() => {
          if (alive) setNegs([]);
        });
      return () => {
        alive = false;
      };
    }, []),
  );

  if (negs.length === 0) return null;

  // quantos meses negativos seguidos a partir do primeiro negativo
  const first = months.indexOf(negs[0].month);
  let run = 0;
  for (let i = first; i < months.length; i++) {
    if (negs.some((n) => n.month === months[i])) run++;
    else break;
  }
  const contiguous = run === negs.length;
  const worst = negs.reduce((a, b) => (b.value < a.value ? b : a));

  const headline = contiguous
    ? `Seus saldos estão negativos ${run === 1 ? "neste mês" : `nos próximos ${run} meses seguidos`}.`
    : `Seu saldo projetado fica negativo em: ${negs.map((n) => shortMonth(n.month)).join(", ")}.`;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Saldo projetado negativo. Abrir Planejamento"
      onPress={() =>
        router.push(`/planejamento?month=${negs[0].month}` as Href)
      }
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        backgroundColor: t.error + "1F",
        borderWidth: 1,
        borderColor: t.error,
        borderLeftWidth: 6,
        borderRadius: 10,
        padding: 12,
      }}
    >
      <Ionicons name="warning" size={26} color={t.error} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: t.error, fontWeight: "800", fontSize: 15 }}>
          ATENÇÃO: {headline} Verifique.
        </Text>
        <Text style={{ color: t.text, fontSize: 13 }}>
          Menor saldo: {formatCents(worst.value)} em {shortMonth(worst.month)}{" "}
          (sem usar reservas). Toque para ver no Planejamento.
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={t.error} />
    </Pressable>
  );
}
