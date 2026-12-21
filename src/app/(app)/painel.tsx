import { useSession } from "@/auth";
import { Doze } from "@/components/painel/doze-meses";
import { Graficos } from "@/components/painel/graficos";
import { Mes } from "@/components/painel/mes";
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
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { supabase } from "../../../lib/supabase";

type Tab = "mes" | "doze" | "graf";
type Alert = { key: string; text: string; danger: boolean; href: string };
type Wealth = { accounts: number; reserves: number; invoices: number };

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

export default function Painel() {
  const t = useTheme();
  const router = useRouter();
  const { session } = useSession();
  const [tab, setTab] = useState<Tab>("mes");
  const [margin, setMargin] = useState(0);
  const [wealth, setWealth] = useState<Wealth | null>(null);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const today = todayISO();
      const cur = monthStartISO(today);
      const soon = addDays(today, 7);
      const [ab, rb, iv, od, st] = await Promise.all([
        supabase
          .from("account_balances")
          .select("account_id,name,balance_cents,archived"),
        supabase.from("reserve_balances").select("balance_cents,archived"),
        supabase
          .from("card_invoices")
          .select("card_id,card_name,due_month,due_date,total_cents,paid_cents")
          .eq("card_archived", false)
          .lte("due_month", addMonths(cur, 1)),
        supabase
          .from("planned_vs_actual")
          .select("planned_cents")
          .eq("transactions_count", 0)
          .gte("planned_date", addMonths(cur, -2))
          .lt("planned_date", today),
        supabase
          .from("user_settings")
          .select("safety_margin_cents")
          .maybeSingle(),
      ]);
      const err = ab.error ?? rb.error ?? iv.error ?? od.error ?? st.error;
      if (err) return setError(friendlyError(err));

      const accounts = (
        ab.data as {
          account_id: string;
          name: string;
          balance_cents: number;
          archived: boolean;
        }[]
      ).filter((a) => !a.archived);
      const reserves = (
        rb.data as { balance_cents: number; archived: boolean }[]
      ).filter((r) => !r.archived);
      const invoices = iv.data as {
        card_id: string;
        card_name: string;
        due_month: string;
        due_date: string;
        total_cents: number;
        paid_cents: number;
      }[];

      setWealth({
        accounts: accounts.reduce((s, a) => s + a.balance_cents, 0),
        reserves: reserves.reduce((s, r) => s + r.balance_cents, 0),
        invoices: invoices
          .filter((i) => i.due_month <= cur)
          .reduce((s, i) => s + Math.max(i.total_cents - i.paid_cents, 0), 0),
      });
      setMargin(
        (st.data as { safety_margin_cents: number } | null)
          ?.safety_margin_cents ?? 0,
      );

      const list: Alert[] = [];
      for (const i of invoices) {
        const rem = i.total_cents - i.paid_cents;
        if (rem <= 0 || i.due_date > soon) continue;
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
  }, []);

  async function saveMargin(cents: number): Promise<string> {
    if (!session) return "Sessão inválida. Entre novamente.";
    const { error } = await supabase
      .from("user_settings")
      .upsert({ user_id: session.user.id, safety_margin_cents: cents });
    if (error) return friendlyError(error);
    setMargin(cents);
    return "";
  }

  const total = wealth
    ? wealth.accounts + wealth.reserves - wealth.invoices
    : 0;

  return (
    <Screen>
      <ErrorText message={error} />

      <Card>
        <Title>Alertas</Title>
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
        <Title>Patrimônio</Title>
        <Text
          style={{
            color: total < 0 ? t.error : t.text,
            fontWeight: "800",
            fontSize: 22,
          }}
        >
          {formatCents(total)}
        </Text>
        {wealth ? (
          <View style={{ gap: 4 }}>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <Text style={{ color: t.textMuted }}>Contas</Text>
              <Text style={{ color: t.text, fontWeight: "600" }}>
                {formatCents(wealth.accounts)}
              </Text>
            </View>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <Text style={{ color: t.textMuted }}>
                Reservas e investimentos
              </Text>
              <Text style={{ color: t.text, fontWeight: "600" }}>
                {formatCents(wealth.reserves)}
              </Text>
            </View>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <Text style={{ color: t.textMuted }}>
                (−) Faturas em aberto até este mês
              </Text>
              <Text style={{ color: t.error, fontWeight: "600" }}>
                {formatCents(wealth.invoices)}
              </Text>
            </View>
          </View>
        ) : null}
        <Muted>
          Parcelas de faturas futuras não entram aqui, só aparecem na aba 12
          meses.
        </Muted>
      </Card>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Chip
          label="Mês"
          selected={tab === "mes"}
          onPress={() => setTab("mes")}
        />
        <Chip
          label="12 meses"
          selected={tab === "doze"}
          onPress={() => setTab("doze")}
        />
        <Chip
          label="Gráficos"
          selected={tab === "graf"}
          onPress={() => setTab("graf")}
        />
      </View>

      {tab === "mes" ? <Mes /> : null}
      {tab === "doze" ? (
        <Doze margin={margin} onSaveMargin={saveMargin} />
      ) : null}
      {tab === "graf" ? <Graficos margin={margin} /> : null}
    </Screen>
  );
}
