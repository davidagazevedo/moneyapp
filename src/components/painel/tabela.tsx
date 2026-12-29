import { Card, Chip, ErrorText, Muted, Title } from "@/components/ui";
import { BlockId, loadPlanningData, PlanData } from "@/planning-data";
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
const LABEL = 118;
const HEAD = 46;
const ROW = 48;
const BLUE = "#3B82F6";
const VIOLET = "#8B5CF6";
const TEAL = "#14B8A6";
const COUNT = 12;

type Kind = "in" | "out" | "res" | "bal";
type RowId = BlockId | "resultado" | "saldo_ini" | "saldo_fim" | "outros";
type RowDef = { id: RowId; label: string; kind: Kind };

const BLOCK_ROWS: RowDef[] = [
  { id: "receitas", label: "Receitas", kind: "in" },
  { id: "despesas", label: "Despesas", kind: "out" },
  { id: "cartoes", label: "Cartões", kind: "out" },
  { id: "emprestimos", label: "Empréstimos", kind: "out" },
  { id: "projetos", label: "Projetos", kind: "out" },
  { id: "reservas", label: "Reservas", kind: "out" },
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
  const cur = monthStartISO(todayISO());
  const [mode, setMode] = useState<"next" | "cur">("next");
  const [withRes, setWithRes] = useState(false);
  const [data, setData] = useState<PlanData | null>(null);
  const [error, setError] = useState("");
  const scroller = useRef<ScrollView>(null);
  const [scrollX, setScrollX] = useState(0);
  const [viewW, setViewW] = useState(0);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError("");
    scroller.current?.scrollTo({ x: 0, animated: false });
    const start = mode === "next" ? addMonths(cur, 1) : cur;
    loadPlanningData(start, COUNT, mode === "cur", mode === "cur" && withRes)
      .then((d) => alive && setData(d))
      .catch(
        (e) =>
          alive && setError(friendlyError({ message: String(e.message ?? e) })),
      );
    return () => {
      alive = false;
    };
  }, [mode, cur, withRes]);

  const showOther = mode === "cur" && !!data && data.other.some((v) => v !== 0);
  const showRes = mode === "cur" && withRes;
  const rows: RowDef[] =
    mode === "next"
      ? [...BLOCK_ROWS, { id: "resultado", label: "Resultado", kind: "res" }]
      : [
          { id: "saldo_ini", label: "Saldo inicial", kind: "bal" },
          ...BLOCK_ROWS,
          { id: "resultado", label: "Resultado", kind: "res" },
          ...(showOther
            ? ([
                { id: "outros", label: "Outros mov.", kind: "res" },
              ] as RowDef[])
            : []),
          { id: "saldo_fim", label: "Saldo final", kind: "bal" },
        ];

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

  const bg = (k: Kind) =>
    k === "in"
      ? t.success + "1A"
      : k === "out"
        ? t.error + "14"
        : k === "bal"
          ? VIOLET + "1F"
          : BLUE + "1A";

  // célula especial: saldo das reservas na linha Reservas, só no mês atual
  const isResCell = (r: RowDef, i: number) =>
    r.id === "reservas" && showRes && i === 0;

  function valueOf(r: RowDef, i: number): number {
    if (!data) return 0;
    const planned = mode === "next";
    if (isResCell(r, i)) return data.resNow;
    switch (r.id) {
      case "resultado":
        return planned ? data.resPlanned[i] : data.resRem[i];
      case "saldo_ini":
        return data.opening[i];
      case "saldo_fim":
        return data.final[i];
      case "outros":
        return data.other[i];
      default:
        return planned
          ? data.blocks[r.id][i].planned
          : data.blocks[r.id][i].rem;
    }
  }

  function colorOf(r: RowDef, v: number, i: number): string {
    if (isResCell(r, i)) return TEAL;
    if (r.kind === "bal") return v < 0 ? t.error : VIOLET;
    if (v === 0) return t.textMuted;
    if (r.kind === "in") return t.success;
    if (r.kind === "out") return t.error;
    return v < 0 ? t.error : BLUE;
  }

  function target(r: RowDef, m: string, i: number): string {
    if (isResCell(r, i)) return `/reservas`;
    if (r.id === "saldo_ini" || r.id === "saldo_fim")
      return `/planejamento?month=${m}&block=saldo`;
    if (r.id === "resultado" || r.id === "outros")
      return `/planejamento?month=${m}`;
    return `/planejamento?month=${m}&block=${r.id}`;
  }

  const bold = (r: RowDef) => r.kind === "res" || r.kind === "bal";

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
        {mode === "cur" ? (
          <Chip
            label="Incluir reservas"
            selected={withRes}
            onPress={() => setWithRes((v) => !v)}
          />
        ) : null}
      </View>
      <ErrorText message={error} />

      <Muted>
        {mode === "next"
          ? "Valores orçados dos próximos 12 meses, só leitura. Toque numa célula para ver o detalhe no Planejamento."
          : "Começa no mês atual com o saldo de hoje das contas. Em todas as colunas aparece só o que ainda falta realizar, e o saldo final de cada mês é o saldo inicial do seguinte."}
      </Muted>

      {mode === "cur" ? (
        <View
          style={{
            backgroundColor: t.error + "1A",
            borderLeftWidth: 4,
            borderLeftColor: t.error,
            borderRadius: 8,
            padding: 10,
            gap: 2,
          }}
        >
          <Text style={{ color: t.error, fontWeight: "800" }}>
            ATENÇÃO: O Saldo final é ACUMULADO
          </Text>
          <Text style={{ color: t.text, fontSize: 13 }}>
            Cada mês começa com o saldo final do mês anterior. O valor de um mês
            já inclui os meses anteriores: não some os saldos de meses
            diferentes, pois isso contaria o mesmo dinheiro mais de uma vez.
          </Text>
        </View>
      ) : null}

      {showRes ? (
        <Muted>
          Reservas incluídas: na linha Reservas do mês atual aparece o saldo
          atual das reservas e investimentos, somado como dinheiro disponível
          (em verde-água). O aporte que ainda faltava fazer neste mês continua
          descontado no saldo final. Nos meses seguintes a linha mostra os
          aportes, e o saldo já carrega a reserva.
        </Muted>
      ) : null}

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
            {rows.map((r, k) => (
              <View
                key={r.id}
                style={{
                  height: ROW,
                  justifyContent: "center",
                  paddingHorizontal: 10,
                  backgroundColor: bg(r.kind),
                  borderTopLeftRadius: k === 0 ? 10 : 0,
                  borderBottomLeftRadius: k === rows.length - 1 ? 10 : 0,
                }}
              >
                <Text
                  style={{ color: t.text, fontWeight: bold(r) ? "800" : "600" }}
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
                {data.months.map((m, i) => (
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
                    {mode === "cur" && i === 0 ? (
                      <Text
                        style={{
                          color: VIOLET,
                          fontSize: 11,
                          fontWeight: "700",
                        }}
                      >
                        atual · falta
                      </Text>
                    ) : null}
                  </View>
                ))}
              </View>
              {rows.map((r) => (
                <View key={r.id} style={{ flexDirection: "row", height: ROW }}>
                  {data.months.map((m, i) => {
                    const v = valueOf(r, i);
                    const special = isResCell(r, i);
                    return (
                      <Pressable
                        key={m}
                        accessibilityRole="button"
                        accessibilityLabel={`${r.label} de ${shortLabel(m)}`}
                        onPress={() => router.push(target(r, m, i) as Href)}
                        style={({ pressed }) => ({
                          width: COL,
                          alignItems: "center",
                          justifyContent: "center",
                          backgroundColor: pressed
                            ? t.border
                            : special
                              ? TEAL + "26"
                              : bg(r.kind),
                          borderLeftWidth: 1,
                          borderLeftColor: t.card,
                        })}
                      >
                        <Text
                          style={{
                            color: colorOf(r, v, i),
                            fontWeight: bold(r) || special ? "800" : "600",
                            fontSize: bold(r) ? 14 : 13,
                          }}
                        >
                          {v === 0 && r.kind !== "bal" ? "—" : formatCents(v)}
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
        Resultado = Receitas menos as cinco linhas de saída. Receitas incluem só
        a parte que terceiros me devem; despesas e cartões entram pelo total.
        {mode === "cur"
          ? " Saldo final = saldo inicial + resultado, acumulado mês a mês. “Outros mov.” só aparece se houver diferença."
          : ""}
      </Muted>
    </Card>
  );
}
