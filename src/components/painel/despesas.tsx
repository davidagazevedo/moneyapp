import { MonthNav } from "@/components/month-nav";
import { Card, ErrorText, Muted, Title } from "@/components/ui";
import {
  ExpenseAll,
  loadExpenseAll,
  ORIGIN_LABEL,
  ORIGINS,
} from "@/expense-data";
import { useTheme } from "@/theme";
import {
  addMonths,
  formatCents,
  friendlyError,
  monthLabel,
  monthStartISO,
  todayISO,
} from "@/utils";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

const BLUE = "#3B82F6";
const PALETTE = [
  "#3B82F6",
  "#10B981",
  "#EC4899",
  "#8B5CF6",
  "#06B6D4",
  "#84CC16",
  "#EF4444",
  "#14B8A6",
  "#6366F1",
  "#A855F7",
  "#0EA5E9",
  "#F43F5E",
];
const FIXED: Record<string, string> = { none: "#9CA3AF", loans: "#F59E0B" };
const SIZE = 220;
const R = 100;
const HOLE = 52;
const C = SIZE / 2;
const SPAN = 3; // meses antes e depois
const LEGEND_ROW = 38; // altura aproximada de cada linha da legenda
const LEGEND_VISIBLE = 5;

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

function slicePath(a0: number, a1: number): string {
  const x0 = C + R * Math.cos(a0);
  const y0 = C + R * Math.sin(a0);
  const x1 = C + R * Math.cos(a1);
  const y1 = C + R * Math.sin(a1);
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M ${C} ${C} L ${x0} ${y0} A ${R} ${R} 0 ${large} 1 ${x1} ${y1} Z`;
}

export function Despesas() {
  const t = useTheme();
  const [month, setMonth] = useState(monthStartISO(todayISO()));
  const [data, setData] = useState<ExpenseAll | null>(null);
  const [error, setError] = useState("");
  const [cat, setCat] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setError("");
    loadExpenseAll(addMonths(month, -SPAN), SPAN * 2 + 1)
      .then((d) => alive && setData(d))
      .catch(
        (e) =>
          alive && setError(friendlyError({ message: String(e.message ?? e) })),
      );
    return () => {
      alive = false;
    };
  }, [month]);

  const slices = useMemo(() => {
    if (!data) return [];
    const list = data.cats
      .map((c) => ({ key: c.key, name: c.name, v: c.monthly[SPAN] }))
      .filter((c) => c.v > 0)
      .sort((a, b) => b.v - a.v);
    let n = 0;
    return list.map((c) => ({
      ...c,
      color: FIXED[c.key] ?? PALETTE[n++ % PALETTE.length],
    }));
  }, [data]);

  const total = slices.reduce((s, c) => s + c.v, 0);
  const colorOf = (key: string) =>
    slices.find((s) => s.key === key)?.color ?? FIXED[key] ?? BLUE;
  const chosen =
    data && cat ? (data.cats.find((c) => c.key === cat) ?? null) : null;

  let angle = -Math.PI / 2;
  const arcs = slices.map((s) => {
    const a0 = angle;
    const a1 = angle + (s.v / total) * Math.PI * 2;
    angle = a1;
    return { ...s, a0, a1 };
  });

  const win =
    chosen && data
      ? data.months.map((m, i) => ({ m, v: chosen.monthly[i], i }))
      : [];
  const winMax = Math.max(...win.map((w) => Math.abs(w.v)), 1);

  function hitPie(x: number, y: number) {
    const dx = x - C;
    const dy = y - C;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < HOLE || dist > R || arcs.length === 0) return;
    let a = Math.atan2(dy, dx);
    if (a < -Math.PI / 2) a += Math.PI * 2;
    const hit =
      arcs.find((s) => a >= s.a0 && a < s.a1) ?? arcs[arcs.length - 1];
    setCat(cat === hit.key ? null : hit.key);
  }

  return (
    <Card>
      <Title>Despesas por categoria</Title>
      <Muted>
        Valores orçados do mês: despesas lançadas, contas compartilhadas,
        projetos, cartões (por compra) e empréstimos a pagar. Aportes em
        reservas ficam de fora.
      </Muted>
      <MonthNav month={month} onChange={setMonth} />
      <ErrorText message={error} />
      {!data && !error ? <Muted>Carregando...</Muted> : null}
      {data && slices.length === 0 ? (
        <Muted>Nenhuma despesa prevista em {monthLabel(month)}.</Muted>
      ) : null}

      {data && slices.length > 0 ? (
        <>
          <View style={{ alignItems: "center" }}>
            <View style={{ width: SIZE, height: SIZE }}>
              <Svg width={SIZE} height={SIZE} pointerEvents="none">
                {arcs.length === 1 ? (
                  <Circle cx={C} cy={C} r={R} fill={arcs[0].color} />
                ) : (
                  arcs.map((s) => (
                    <Path
                      key={s.key}
                      d={slicePath(s.a0, s.a1)}
                      fill={s.color}
                      fillOpacity={cat && cat !== s.key ? 0.25 : 1}
                      stroke={t.card}
                      strokeWidth={2}
                    />
                  ))
                )}
                <Circle cx={C} cy={C} r={HOLE} fill={t.card} />
              </Svg>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Escolher categoria na pizza"
                onPress={(e) =>
                  hitPie(e.nativeEvent.locationX, e.nativeEvent.locationY)
                }
                style={{
                  position: "absolute",
                  left: 0,
                  top: 0,
                  width: SIZE,
                  height: SIZE,
                }}
              />
              <View
                pointerEvents="none"
                style={{
                  position: "absolute",
                  left: 0,
                  top: 0,
                  width: SIZE,
                  height: SIZE,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ color: t.textMuted, fontSize: 12 }}>
                  {shortLabel(month)}
                </Text>
                <Text
                  style={{ color: t.text, fontWeight: "800", fontSize: 15 }}
                >
                  {formatCents(total)}
                </Text>
              </View>
            </View>
          </View>

          <ScrollView
            nestedScrollEnabled
            showsVerticalScrollIndicator
            style={{ maxHeight: LEGEND_ROW * LEGEND_VISIBLE }}
            contentContainerStyle={{ gap: 2 }}
          >
            {slices.map((s) => {
              const on = cat === s.key;
              return (
                <Pressable
                  key={s.key}
                  accessibilityRole="button"
                  onPress={() => setCat(on ? null : s.key)}
                  style={({ pressed }) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    paddingVertical: 8,
                    paddingHorizontal: 6,
                    borderRadius: 8,
                    backgroundColor: on
                      ? s.color + "22"
                      : pressed
                        ? t.border
                        : "transparent",
                  })}
                >
                  <View
                    style={{
                      width: 14,
                      height: 14,
                      borderRadius: 4,
                      backgroundColor: s.color,
                    }}
                  />
                  <Text
                    style={{
                      flex: 1,
                      color: t.text,
                      fontWeight: on ? "700" : "500",
                    }}
                  >
                    {s.name}
                  </Text>
                  <Text style={{ color: t.textMuted, fontSize: 12 }}>
                    {Math.round((s.v / total) * 100)}%
                  </Text>
                  <Text
                    style={{
                      color: t.text,
                      fontWeight: "700",
                      minWidth: 96,
                      textAlign: "right",
                    }}
                  >
                    {formatCents(s.v)}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
          {slices.length > LEGEND_VISIBLE ? (
            <Muted>
              Mostrando {LEGEND_VISIBLE} de {slices.length} categorias. Role a
              lista para ver as demais.
            </Muted>
          ) : null}
        </>
      ) : null}

      {data && chosen ? (
        <View
          style={{
            gap: 6,
            borderTopWidth: 1,
            borderTopColor: t.border,
            paddingTop: 10,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View
              style={{
                width: 14,
                height: 14,
                borderRadius: 4,
                backgroundColor: colorOf(chosen.key),
              }}
            />
            <Text style={{ color: t.text, fontWeight: "800", fontSize: 16 }}>
              {chosen.name}
            </Text>
          </View>
          <Muted>
            {shortLabel(win[0].m)} a {shortLabel(win[win.length - 1].m)}: 3
            meses antes e 3 depois de {shortLabel(month)}.
          </Muted>
          {win.map((w) => {
            const sel = w.i === SPAN;
            const pct = Math.round((Math.max(w.v, 0) / winMax) * 100);
            return (
              <View
                key={w.m}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  paddingVertical: 4,
                  paddingHorizontal: 6,
                  borderRadius: 8,
                  backgroundColor: sel ? BLUE + "1A" : "transparent",
                }}
              >
                <Text
                  style={{
                    width: 58,
                    color: sel ? BLUE : t.textMuted,
                    fontWeight: sel ? "800" : "600",
                  }}
                >
                  {shortLabel(w.m)}
                </Text>
                <View
                  style={{
                    flex: 1,
                    height: 14,
                    backgroundColor: t.border + "66",
                    borderRadius: 7,
                    overflow: "hidden",
                  }}
                >
                  <View
                    style={{
                      width: `${pct}%`,
                      height: 14,
                      backgroundColor: sel ? BLUE : colorOf(chosen.key),
                      opacity: sel ? 1 : 0.7,
                    }}
                  />
                </View>
                <Text
                  style={{
                    width: 100,
                    textAlign: "right",
                    color: sel ? BLUE : t.text,
                    fontWeight: "700",
                  }}
                >
                  {formatCents(w.v)}
                </Text>
              </View>
            );
          })}
          <View
            style={{
              borderTopWidth: 1,
              borderTopColor: t.border,
              paddingTop: 8,
              gap: 2,
            }}
          >
            <Text style={{ color: t.text, fontWeight: "700" }}>
              De onde vem em {shortLabel(month)}
            </Text>
            {ORIGINS.filter((o) => chosen.origin[o][SPAN] !== 0).map((o) => (
              <View
                key={o}
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                }}
              >
                <Text style={{ color: t.textMuted }}>{ORIGIN_LABEL[o]}</Text>
                <Text style={{ color: t.text, fontWeight: "600" }}>
                  {formatCents(chosen.origin[o][SPAN])}
                </Text>
              </View>
            ))}
            {ORIGINS.every((o) => chosen.origin[o][SPAN] === 0) ? (
              <Muted>Nada neste mês.</Muted>
            ) : null}
            {chosen.key === "none" ? (
              <Muted>
                Previstos e compras sem categoria. Categorizá-los deixa o
                gráfico mais útil.
              </Muted>
            ) : null}
            {chosen.key === "loans" ? (
              <Muted>
                Parcelas dos empréstimos que você pegou, sem categoria própria.
              </Muted>
            ) : null}
          </View>
        </View>
      ) : data && slices.length > 0 ? (
        <Muted>
          Toque numa fatia ou numa categoria para comparar com os 3 meses antes
          e os 3 depois.
        </Muted>
      ) : null}
    </Card>
  );
}
