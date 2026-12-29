import { Card, Chip, ErrorText, Muted, Title } from "@/components/ui";
import { BlockId, loadPlanningTotals, PlanTotals } from "@/planning-data";
import { useTheme } from "@/theme";
import {
    addMonths,
    formatCents,
    friendlyError,
    monthStartISO,
    todayISO,
} from "@/utils";
import { Ionicons } from "@expo/vector-icons";
import { Href, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

const COL = 104;
const LABEL = 112;
const HEAD = 44;
const ROW = 48;
const BLUE = "#3B82F6";
const COUNT = 12;

type RowDef = {
  id: BlockId | "resultado";
  label: string;
  kind: "in" | "out" | "res";
};
const ROWS: RowDef[] = [
  { id: "receitas", label: "Receitas", kind: "in" },
  { id: "despesas", label: "Despesas", kind: "out" },
  { id: "cartoes", label: "Cartões", kind: "out" },
  { id: "emprestimos", label: "Empréstimos", kind: "out" },
  { id: "projetos", label: "Projetos", kind: "out" },
  { id: "reservas", label: "Reservas", kind: "out" },
  { id: "resultado", label: "Resultado", kind: "res" },
];

// "Jan 27" para anos diferentes do corrente, "Dez" no corrente
function shortLabel(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  const s = new Date(y, m - 1, 1)
    .toLocaleDateString("pt-BR", { month: "short" })
    .replace(".", "");
  const name = s.charAt(0).toUpperCase() + s.slice(1);
  return y === new Date().getFullYear()
    ? name
    : `${name} ${String(y).slice(2)}`;
}

export function Tabela() {
  const t = useTheme();
  const router = useRouter();
  const start = addMonths(monthStartISO(todayISO()), 1);
  const [mode, setMode] = useState<"next" | "cur">("next");
  const [data, setData] = useState<PlanTotals | null>(null);
  const [error, setError] = useState("");
  const scroller = useRef<ScrollView>(null);
  const [scrollX, setScrollX] = useState(0);
  const [viewW, setViewW] = useState(0);

  useEffect(() => {
    let alive = true;
    loadPlanningTotals(start, COUNT)
      .then((d) => {
        if (alive) {
          setData(d);
          setError("");
        }
      })
      .catch(
        (e) =>
          alive && setError(friendlyError({ message: String(e.message ?? e) })),
      );
    return () => {
      alive = false;
    };
  }, [start]);

  const width = COUNT * COL;
  const maxScroll = Math.max(width - viewW, 0);
  const canLeft = scrollX > 4;
  const canRight = scrollX < maxScroll - 4;

  function slide(dir: 1 | -1) {
    const step = Math.max(viewW - COL, COL * 2);
    scroller.current?.scrollTo({
      x: Math.min(Math.max(scrollX + dir * step, 0), maxScroll),
      animated: true,
    });
  }

  const arrow =
    (enabled: boolean) =>
    ({ pressed }: { pressed: boolean }) => ({
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: "center" as const,
      justifyContent: "center" as const,
      borderWidth: 1,
      borderColor: t.border,
      opacity: enabled ? 1 : 0.3,
      backgroundColor: pressed ? t.border : "transparent",
    });

  const bg = (k: RowDef["kind"]) =>
    k === "in" ? t.success + "1A" : k === "out" ? t.error + "14" : BLUE + "1A";

  function valueOf(r: RowDef, i: number): number {
    if (!data) return 0;
    return r.id === "resultado" ? data.result[i] : data.blocks[r.id][i];
  }

  function colorOf(r: RowDef, v: number): string {
    if (v === 0) return t.textMuted;
    if (r.kind === "in") return t.success;
    if (r.kind === "out") return t.error;
    return v < 0 ? t.error : BLUE;
  }

  return (
    <Card>
      <Title>Planejamento mês a mês</Title>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Chip
          label="Próximos meses"
          selected={mode === "next"}
          onPress={() => setMode("next")}
        />
        <Chip
          label="Com mês atual"
          selected={mode === "cur"}
          onPress={() => setMode("cur")}
        />
      </View>
      <ErrorText message={error} />

      {mode === "cur" ? (
        <Muted>
          Em breve: esta visão incluirá o saldo atual das contas e, no mês
          atual, só o que ainda falta realizar.
        </Muted>
      ) : (
        <>
          <Muted>
            Valores orçados dos próximos 12 meses, só leitura. Toque numa célula
            para ver o detalhe no Planejamento.
          </Muted>

          <View
            style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}
          >
            <Pressable
              accessibilityLabel="Rolar para a esquerda"
              onPress={() => slide(-1)}
              disabled={!canLeft}
              style={arrow(canLeft)}
            >
              <Ionicons name="chevron-back" size={20} color={t.text} />
            </Pressable>
            <Pressable
              accessibilityLabel="Rolar para a direita"
              onPress={() => slide(1)}
              disabled={!canRight}
              style={arrow(canRight)}
            >
              <Ionicons name="chevron-forward" size={20} color={t.text} />
            </Pressable>
          </View>

          {!data && !error ? <Muted>Carregando...</Muted> : null}

          {data ? (
            <View style={{ flexDirection: "row" }}>
              <View style={{ width: LABEL }}>
                <View style={{ height: HEAD }} />
                {ROWS.map((r) => (
                  <View
                    key={r.id}
                    style={{
                      height: ROW,
                      justifyContent: "center",
                      paddingHorizontal: 10,
                      backgroundColor: bg(r.kind),
                      borderTopLeftRadius: r.id === "receitas" ? 10 : 0,
                      borderBottomLeftRadius: r.id === "resultado" ? 10 : 0,
                    }}
                  >
                    <Text
                      style={{
                        color: t.text,
                        fontWeight: r.kind === "res" ? "800" : "600",
                      }}
                    >
                      {r.label}
                    </Text>
                  </View>
                ))}
              </View>

              <ScrollView
                ref={scroller}
                horizontal
                showsHorizontalScrollIndicator={false}
                scrollEventThrottle={16}
                onScroll={(e) => setScrollX(e.nativeEvent.contentOffset.x)}
                onLayout={(e) => setViewW(e.nativeEvent.layout.width)}
                style={{ flex: 1 }}
              >
                <View style={{ width }}>
                  <View style={{ flexDirection: "row", height: HEAD }}>
                    {data.months.map((m) => (
                      <View
                        key={m}
                        style={{
                          width: COL,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text
                          style={{
                            color: t.textMuted,
                            fontWeight: "700",
                            fontSize: 15,
                          }}
                        >
                          {shortLabel(m)}
                        </Text>
                      </View>
                    ))}
                  </View>
                  {ROWS.map((r) => (
                    <View
                      key={r.id}
                      style={{ flexDirection: "row", height: ROW }}
                    >
                      {data.months.map((m, i) => {
                        const v = valueOf(r, i);
                        return (
                          <Pressable
                            key={m}
                            accessibilityRole="button"
                            accessibilityLabel={`${r.label} de ${shortLabel(m)}`}
                            onPress={() =>
                              router.push(
                                (r.id === "resultado"
                                  ? `/planejamento?month=${m}`
                                  : `/planejamento?month=${m}&block=${r.id}`) as Href,
                              )
                            }
                            style={({ pressed }) => ({
                              width: COL,
                              alignItems: "center",
                              justifyContent: "center",
                              backgroundColor: pressed ? t.border : bg(r.kind),
                              borderLeftWidth: 1,
                              borderLeftColor: t.card,
                            })}
                          >
                            <Text
                              style={{
                                color: colorOf(r, v),
                                fontWeight: r.kind === "res" ? "800" : "600",
                                fontSize: r.kind === "res" ? 14 : 13,
                              }}
                            >
                              {v === 0 ? "—" : formatCents(v)}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ))}
                </View>
              </ScrollView>
            </View>
          ) : null}

          <Muted>
            Resultado = Receitas menos as cinco linhas de saída. Receitas
            incluem só a parte que terceiros me devem; despesas e cartões entram
            pelo total.
          </Muted>
        </>
      )}
    </Card>
  );
}
