import { MonthNav } from "@/components/month-nav";
import { Card, ErrorText, Muted, Title } from "@/components/ui";
import { useTheme } from "@/theme";
import { formatCents, friendlyError, monthStartISO, todayISO } from "@/utils";
import { useEffect, useMemo, useState } from "react";
import { Text, View } from "react-native";
import Svg, {
  Circle,
  Line,
  Polyline,
  Rect,
  Text as SvgText,
} from "react-native-svg";
import { supabase } from "../../../lib/supabase";

type Row = {
  month: string;
  income_cents: number;
  expense_cents: number;
  card_cents: number;
  receivable_cents: number;
  balance_cents: number;
};
type Cat = { category_id: string | null; name: string; total_cents: number };

function shortMonth(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  return new Date(y, m - 1, 1)
    .toLocaleDateString("pt-BR", { month: "short" })
    .replace(".", "");
}

function Legend({
  color,
  label,
  dashed,
}: {
  color: string;
  label: string;
  dashed?: boolean;
}) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <View
        style={{
          width: 14,
          height: dashed ? 0 : 10,
          borderTopWidth: dashed ? 2 : 0,
          borderStyle: dashed ? "dashed" : "solid",
          borderColor: color,
          backgroundColor: dashed ? "transparent" : color,
          borderRadius: 2,
        }}
      />
      <Text style={{ color: t.textMuted, fontSize: 13 }}>{label}</Text>
    </View>
  );
}

export function Graficos({ margin }: { margin: number }) {
  const t = useTheme();
  const [rows, setRows] = useState<Row[]>([]);
  const [width, setWidth] = useState(0);
  const [month, setMonth] = useState(monthStartISO(todayISO()));
  const [cats, setCats] = useState<Cat[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.rpc("dashboard_projection", {
        p_months: 12,
      });
      if (error) return setError(friendlyError(error));
      setRows((data ?? []) as Row[]);
    })();
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data, error } = await supabase.rpc("dashboard_categories", {
        p_month: month,
      });
      if (!alive) return;
      if (error) return setError(friendlyError(error));
      setCats((data ?? []) as Cat[]);
    })();
    return () => {
      alive = false;
    };
  }, [month]);

  const H = 230;
  const padT = 12;
  const padB = 26;
  const padX = 8;

  const chart = useMemo(() => {
    if (rows.length === 0 || width <= 0) return null;
    const spend = (r: Row) => r.expense_cents + r.card_cents;
    const values = rows
      .flatMap((r) => [
        r.income_cents + r.receivable_cents,
        spend(r),
        r.balance_cents,
      ])
      .concat([0, margin]);
    const max = Math.max(...values);
    const min = Math.min(...values);
    const range = max - min || 1;
    const y = (v: number) => padT + (H - padT - padB) * (1 - (v - min) / range);
    const slot = (width - padX * 2) / rows.length;
    const barW = Math.max(4, Math.min(18, slot * 0.32));
    return { y, slot, barW, spend };
  }, [rows, width, margin]);

  const catTotal = cats.reduce((s, c) => s + c.total_cents, 0);

  return (
    <>
      <ErrorText message={error} />

      <Card>
        <Title>Receitas x despesas e saldo</Title>
        <Muted>
          Próximos 12 meses, com o que ainda falta realizar. Despesas incluem as
          faturas de cartão. Barras e linha usam a mesma escala.
        </Muted>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
          <Legend color={t.success} label="Receitas + a receber de terceiros" />
          <Legend color={t.error} label="Despesas" />
          <Legend color={t.primary} label="Saldo" />
          <Legend color={t.textMuted} label="Margem" dashed />
        </View>
        <View
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={{ width: "100%" }}
        >
          {chart ? (
            <Svg width={width} height={H}>
              <Line
                x1={padX}
                x2={width - padX}
                y1={chart.y(0)}
                y2={chart.y(0)}
                stroke={t.border}
                strokeWidth={1}
              />
              <Line
                x1={padX}
                x2={width - padX}
                y1={chart.y(margin)}
                y2={chart.y(margin)}
                stroke={t.textMuted}
                strokeWidth={1.5}
                strokeDasharray="5 4"
              />
              {rows.map((r, i) => {
                const cx = padX + i * chart.slot + chart.slot / 2;
                const inc = chart.y(r.income_cents + r.receivable_cents);
                const exp = chart.y(chart.spend(r));
                const zero = chart.y(0);
                return (
                  <View key={r.month}>
                    <Rect
                      x={cx - chart.barW - 1}
                      y={Math.min(inc, zero)}
                      width={chart.barW}
                      height={Math.max(1, Math.abs(zero - inc))}
                      fill={t.success}
                    />
                    <Rect
                      x={cx + 1}
                      y={Math.min(exp, zero)}
                      width={chart.barW}
                      height={Math.max(1, Math.abs(zero - exp))}
                      fill={t.error}
                    />
                    <SvgText
                      x={cx}
                      y={H - 8}
                      fontSize={10}
                      fill={t.textMuted}
                      textAnchor="middle"
                    >
                      {shortMonth(r.month)}
                    </SvgText>
                  </View>
                );
              })}
              <Polyline
                points={rows
                  .map(
                    (r, i) =>
                      `${padX + i * chart.slot + chart.slot / 2},${chart.y(r.balance_cents)}`,
                  )
                  .join(" ")}
                fill="none"
                stroke={t.primary}
                strokeWidth={2.5}
              />
              {rows.map((r, i) => (
                <Circle
                  key={`c-${r.month}`}
                  cx={padX + i * chart.slot + chart.slot / 2}
                  cy={chart.y(r.balance_cents)}
                  r={3.5}
                  fill={r.balance_cents < margin ? t.error : t.primary}
                />
              ))}
            </Svg>
          ) : null}
        </View>
        {rows.length > 0 ? (
          <Muted>
            Saldo no último mês do gráfico:{" "}
            {formatCents(rows[rows.length - 1].balance_cents)}. Pontos vermelhos
            estão abaixo da margem.
          </Muted>
        ) : null}
      </Card>

      <MonthNav month={month} onChange={setMonth} />

      <Card>
        <Title>Despesas por categoria</Title>
        <Muted>
          Lançamentos entram na data do lançamento e compras no cartão na data
          da compra. Pagamentos de fatura ficam de fora para não contar duas
          vezes.
        </Muted>
        {cats.length === 0 ? <Muted>Nenhuma despesa neste mês.</Muted> : null}
        {cats.map((c) => {
          const pct = catTotal > 0 ? (c.total_cents / catTotal) * 100 : 0;
          return (
            <View key={c.category_id ?? "none"} style={{ gap: 4 }}>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <Text style={{ color: t.text, flex: 1 }}>{c.name}</Text>
                <Text style={{ color: t.text, fontWeight: "600" }}>
                  {formatCents(c.total_cents)} · {Math.round(pct)}%
                </Text>
              </View>
              <View
                style={{
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: t.border,
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    height: 8,
                    width: `${pct}%`,
                    backgroundColor: t.primary,
                  }}
                />
              </View>
            </View>
          );
        })}
        {cats.length > 0 ? (
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              borderTopWidth: 1,
              borderTopColor: t.border,
              paddingTop: 8,
            }}
          >
            <Text style={{ color: t.text, fontWeight: "700" }}>Total</Text>
            <Text style={{ color: t.text, fontWeight: "700" }}>
              {formatCents(catTotal)}
            </Text>
          </View>
        ) : null}
      </Card>
    </>
  );
}
