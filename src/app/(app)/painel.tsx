import { AlertaSaldo } from "@/components/alerta-saldo";
import { Despesas } from "@/components/painel/despesas";
import { Tabela } from "@/components/painel/tabela";
import { Card, Chip, ErrorText, Muted, Screen, Title } from "@/components/ui";
import { useTheme } from "@/theme";
import {
  addMonths,
  formatCents,
  formatDateBR,
  friendlyError,
  monthStartISO,
  todayISO,
} from "@/utils";
import { Ionicons } from "@expo/vector-icons";
import { Href, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient,
  Path,
  Stop,
} from "react-native-svg";
import { supabase } from "../../../lib/supabase";

type Alert = { key: string; text: string; danger: boolean; href: string };
type Acc = { account_id: string; name: string; balance_cents: number };
type CardRow = { id: string; name: string };
type Inv = {
  card_id: string;
  card_name: string;
  due_month: string;
  due_date: string;
  closing_date: string;
  total_cents: number;
  paid_cents: number;
  credits_cents: number;
};

const COL = 108;
const H = 200;
const TOP = 66;
const BOT = 120;
const BLUE = "#3B82F6";
const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;

function dayDiff(fromIso: string, toIso: string): number {
  const a = fromIso.split("-").map(Number);
  const b = toIso.split("-").map(Number);
  return Math.round(
    (Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) /
      86400000,
  );
}

function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

// "Dez" no ano corrente, "Jan 27" nos demais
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

export default function Painel() {
  const t = useTheme();
  const router = useRouter();
  const today = todayISO();
  const cur = monthStartISO(today);
  const months = useMemo(
    () => Array.from({ length: 13 }, (_, k) => addMonths(cur, k)),
    [cur],
  );

  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [accs, setAccs] = useState<Acc[]>([]);
  const [cards, setCards] = useState<CardRow[]>([]);
  const [invs, setInvs] = useState<Inv[]>([]);
  const [cardId, setCardId] = useState("");
  const [sel, setSel] = useState(cur);
  const [error, setError] = useState("");
  const scroller = useRef<ScrollView>(null);
  const [scrollX, setScrollX] = useState(0);
  const [viewW, setViewW] = useState(0);

  useEffect(() => {
    (async () => {
      const soon = addDays(today, 7);
      const [ab, cd, iv, od] = await Promise.all([
        supabase
          .from("account_balances")
          .select("account_id,name,balance_cents,archived")
          .order("name"),
        supabase
          .from("credit_cards")
          .select("id,name")
          .eq("archived", false)
          .order("name"),
        supabase
          .from("card_invoices")
          .select(
            "card_id,card_name,due_month,due_date,closing_date,total_cents,paid_cents,credits_cents",
          )
          .eq("card_archived", false)
          .lte("due_month", months[months.length - 1]),
        supabase
          .from("planned_vs_actual")
          .select("planned_cents")
          .eq("transactions_count", 0)
          .gt("planned_cents", 0)
          .gte("planned_date", addMonths(cur, -2))
          .lt("planned_date", today),
      ]);
      const err = ab.error ?? cd.error ?? iv.error ?? od.error;
      if (err) return setError(friendlyError(err));

      const accounts = (
        ab.data as {
          account_id: string;
          name: string;
          balance_cents: number;
          archived: boolean;
        }[]
      ).filter((a) => !a.archived);
      setAccs(accounts);
      setCards(cd.data as CardRow[]);
      const invoices = iv.data as Inv[];
      setInvs(invoices);
      setCardId((c) => c || (cd.data as CardRow[])[0]?.id || "");

      const list: Alert[] = [];
      for (const i of invoices) {
        const rem = i.total_cents - i.paid_cents;
        if (rem <= 0 || i.due_date > soon || i.due_month > addMonths(cur, 1))
          continue;
        const days = dayDiff(today, i.due_date);
        list.push({
          key: `inv-${i.card_id}-${i.due_date}`,
          danger: days < 0,
          href: `/cartoes/${i.card_id}`,
          text:
            days < 0
              ? `Fatura ${i.card_name} venceu em ${formatDateBR(i.due_date)}: ${formatCents(rem)} em aberto.`
              : `Fatura ${i.card_name} vence ${days === 0 ? "hoje" : days === 1 ? "amanhã" : `em ${days} dias`} (${formatDateBR(i.due_date)}): ${formatCents(rem)}.`,
        });
      }
      const late = od.data as { planned_cents: number }[];
      if (late.length > 0) {
        list.push({
          key: "late",
          danger: true,
          href: "/planejamento",
          text: `${late.length} ${late.length === 1 ? "previsto atrasado" : "previstos atrasados"} sem lançamento (${formatCents(
            late.reduce((s, p) => s + p.planned_cents, 0),
          )}) nos últimos meses.`,
        });
      }
      for (const a of accounts) {
        if (a.balance_cents < 0)
          list.push({
            key: `neg-${a.account_id}`,
            danger: true,
            href: `/contas/${a.account_id}`,
            text: `A conta ${a.name} está com saldo negativo: ${formatCents(a.balance_cents)}.`,
          });
      }
      setAlerts(list);
    })();
  }, [cur, today, months]);

  const accTotal = accs.reduce((s, a) => s + a.balance_cents, 0);

  // faturas do cartão escolhido, por mês de vencimento
  const byMonth = useMemo(() => {
    const m = new Map<string, Inv>();
    for (const i of invs) if (i.card_id === cardId) m.set(i.due_month, i);
    return m;
  }, [invs, cardId]);

  const vals = months.map((m) => byMonth.get(m)?.total_cents ?? 0);
  const closed = months.map((m) => {
    const i = byMonth.get(m);
    return !!i && i.closing_date < today;
  });

  const width = months.length * COL;
  const maxV = Math.max(...vals, 0);
  const minV = Math.min(...vals, 0);
  const ys = vals.map((v) =>
    maxV === minV
      ? (TOP + BOT) / 2
      : BOT - ((v - minV) / (maxV - minV)) * (BOT - TOP),
  );
  const xs = months.map((_, i) => i * COL + COL / 2);
  const areaPath =
    `M ${xs[0]} ${BOT + 18} ` +
    xs.map((x, i) => `L ${x} ${ys[i]}`).join(" ") +
    ` L ${xs[xs.length - 1]} ${BOT + 18} Z`;

  function status(i: Inv) {
    const remaining = i.total_cents - i.paid_cents;
    if (i.paid_cents === 0) {
      if (i.total_cents <= 0)
        return { text: "Sem valor a pagar", color: t.success };
      return i.due_date < today
        ? { text: "Vencida", color: t.error }
        : { text: "Em aberto", color: t.textMuted };
    }
    if (remaining > 0) return { text: "Paga em parte", color: t.primary };
    if (remaining === 0) return { text: "Paga", color: t.success };
    return { text: "Paga a maior", color: t.error };
  }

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

  function pickCard(id: string) {
    setCardId(id);
    scroller.current?.scrollTo({ x: 0, animated: false });
  }

  const arrowStyle =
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

  return (
    <Screen>
      <ErrorText message={error} />

      <AlertaSaldo />

      <Card>
        <Title help="Faturas que vencem em até 7 dias ou já venceram, previstos atrasados dos últimos meses e contas com saldo negativo. Toque num alerta para abrir a tela correspondente.">
          Alertas
        </Title>
        {alerts.length === 0 ? <Muted>Nenhum alerta no momento.</Muted> : null}
        {alerts.map((a) => (
          <Pressable
            key={a.key}
            onPress={() => router.push(a.href as Href)}
            style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
          >
            <Ionicons
              name="alert-circle-outline"
              size={20}
              color={a.danger ? t.error : t.primary}
            />
            <Text style={{ flex: 1, color: t.text }}>{a.text}</Text>
            <Ionicons name="chevron-forward" size={16} color={t.textMuted} />
          </Pressable>
        ))}
      </Card>

      <Card>
        <Title help="Saldo de hoje de cada conta ativa. Toque numa conta para abrir o extrato dela.">
          Saldo das contas
        </Title>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: t.text, fontWeight: "700" }}>Total hoje</Text>
          <Text
            style={{
              color: accTotal < 0 ? t.error : t.text,
              fontWeight: "700",
            }}
          >
            {formatCents(accTotal)}
          </Text>
        </View>
        {accs.length === 0 ? <Muted>Nenhuma conta ativa.</Muted> : null}
        {accs.map((a) => (
          <Pressable
            key={a.account_id}
            accessibilityRole="button"
            onPress={() => router.push(`/contas/${a.account_id}` as Href)}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              paddingVertical: 8,
              borderRadius: 8,
              backgroundColor: pressed ? t.border : "transparent",
            })}
          >
            <Text style={{ flex: 1, color: t.text, fontWeight: "600" }}>
              {a.name}
            </Text>
            <Text
              style={{
                color: a.balance_cents < 0 ? t.error : t.text,
                fontWeight: "600",
              }}
            >
              {formatCents(a.balance_cents)}
            </Text>
            <Ionicons name="chevron-forward" size={18} color={t.textMuted} />
          </Pressable>
        ))}
      </Card>

      <Card>
        <Title
          help={[
            "Escolha o cartão. Cada coluna é o total da fatura que vence no mês.",
            'Toque num mês para escolhê-lo e em "Abrir" para ver os lançamentos.',
            "Ponto cheio e traço contínuo: fatura já fechada. Ponto vazio e tracejado: fatura aberta ou futura, o valor ainda pode mudar.",
          ]}
        >
          Cartões de crédito
        </Title>
        {cards.length === 0 ? (
          <Muted>Nenhum cartão ativo. Cadastre em Cadastros → Cartões.</Muted>
        ) : (
          <>
            <View style={wrap}>
              {cards.map((c) => (
                <Chip
                  key={c.id}
                  label={c.name}
                  selected={cardId === c.id}
                  onPress={() => pickCard(c.id)}
                />
              ))}
            </View>

            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
            >
              <Pressable
                accessibilityLabel="Rolar para a esquerda"
                onPress={() => slide(-1)}
                disabled={!canLeft}
                style={arrowStyle(canLeft)}
              >
                <Ionicons name="chevron-back" size={20} color={t.text} />
              </Pressable>

              <ScrollView
                ref={scroller}
                horizontal
                showsHorizontalScrollIndicator={false}
                scrollEventThrottle={16}
                onScroll={(e) => setScrollX(e.nativeEvent.contentOffset.x)}
                onLayout={(e) => setViewW(e.nativeEvent.layout.width)}
                style={{ flex: 1 }}
              >
                <View style={{ width, height: H }}>
                  <View style={{ flexDirection: "row" }}>
                    {months.map((m, i) => {
                      const on = m === sel;
                      const iv = byMonth.get(m);
                      const st = iv ? status(iv) : null;
                      return (
                        <View
                          key={m}
                          style={{
                            width: COL - 8,
                            height: H,
                            marginHorizontal: 4,
                            borderRadius: 18,
                            borderWidth: on ? 2 : 0,
                            borderColor: BLUE,
                            backgroundColor: on ? BLUE + "1A" : t.border + "66",
                            overflow: "hidden",
                          }}
                        >
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Escolher ${shortLabel(m)}`}
                            onPress={() => setSel(m)}
                            style={{
                              flex: 1,
                              alignItems: "center",
                              justifyContent: "space-between",
                              paddingTop: 16,
                              paddingBottom: on ? 4 : 10,
                              paddingHorizontal: 4,
                            }}
                          >
                            <Text
                              style={{
                                color: on ? BLUE : t.textMuted,
                                fontWeight: "700",
                                fontSize: 16,
                              }}
                            >
                              {shortLabel(m)}
                            </Text>
                            <View style={{ alignItems: "center", gap: 4 }}>
                              {on && iv && st ? (
                                <>
                                  <Text
                                    style={{ color: t.textMuted, fontSize: 11 }}
                                  >
                                    vence{" "}
                                    {formatDateBR(iv.due_date).slice(0, 5)}
                                  </Text>
                                  <Text
                                    style={{
                                      color: st.color,
                                      fontSize: 11,
                                      fontWeight: "700",
                                    }}
                                  >
                                    {st.text}
                                  </Text>
                                </>
                              ) : null}
                              <Text
                                style={{
                                  color: on
                                    ? BLUE
                                    : vals[i] < 0
                                      ? t.success
                                      : t.text,
                                  fontWeight: "700",
                                  fontSize: 13,
                                }}
                              >
                                {formatCents(vals[i])}
                              </Text>
                            </View>
                          </Pressable>
                          {on ? (
                            <View
                              style={{
                                alignItems: "center",
                                paddingBottom: 10,
                              }}
                            >
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel="Abrir lançamentos do cartão"
                                onPress={() =>
                                  router.push(
                                    `/cartoes/${cardId}?month=${m}` as Href,
                                  )
                                }
                                style={({ pressed }) => ({
                                  backgroundColor: BLUE,
                                  borderRadius: 999,
                                  paddingVertical: 5,
                                  paddingHorizontal: 14,
                                  opacity: pressed ? 0.8 : 1,
                                })}
                              >
                                <Text
                                  style={{
                                    color: "#FFFFFF",
                                    fontWeight: "700",
                                    fontSize: 12,
                                  }}
                                >
                                  Abrir
                                </Text>
                              </Pressable>
                            </View>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>

                  <Svg
                    width={width}
                    height={H}
                    style={{ position: "absolute", left: 0, top: 0 }}
                    pointerEvents="none"
                  >
                    <Defs>
                      <LinearGradient id="area" x1="0" y1="0" x2="0" y2="1">
                        <Stop
                          offset="0"
                          stopColor={t.primary}
                          stopOpacity={0.3}
                        />
                        <Stop
                          offset="1"
                          stopColor={t.primary}
                          stopOpacity={0.02}
                        />
                      </LinearGradient>
                    </Defs>
                    <Path d={areaPath} fill="url(#area)" />
                    {xs.slice(0, -1).map((x, i) => (
                      <Line
                        key={i}
                        x1={x}
                        y1={ys[i]}
                        x2={xs[i + 1]}
                        y2={ys[i + 1]}
                        stroke={
                          closed[i] && closed[i + 1] ? t.primary : t.textMuted
                        }
                        strokeWidth={2.5}
                        strokeDasharray={
                          closed[i] && closed[i + 1] ? undefined : "6 5"
                        }
                      />
                    ))}
                    {xs.map((x, i) => (
                      <Circle
                        key={i}
                        cx={x}
                        cy={ys[i]}
                        r={6}
                        fill={closed[i] ? t.primary : t.card}
                        stroke={
                          months[i] === sel
                            ? BLUE
                            : closed[i]
                              ? t.primary
                              : t.textMuted
                        }
                        strokeWidth={3}
                      />
                    ))}
                  </Svg>
                </View>
              </ScrollView>

              <Pressable
                accessibilityLabel="Rolar para a direita"
                onPress={() => slide(1)}
                disabled={!canRight}
                style={arrowStyle(canRight)}
              >
                <Ionicons name="chevron-forward" size={20} color={t.text} />
              </Pressable>
            </View>
          </>
        )}
      </Card>
      <Tabela />

      <Despesas />
    </Screen>
  );
}
