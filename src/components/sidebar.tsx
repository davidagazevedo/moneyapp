import { useSession } from "@/auth";
import { useTheme } from "@/theme";
import { Ionicons } from "@expo/vector-icons";
import { Href, usePathname, useRouter } from "expo-router";
import { ComponentProps, ReactNode, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../../lib/supabase";

type IconName = ComponentProps<typeof Ionicons>["name"];
type Item = { label: string; icon: IconName; href: string };
type Group = { label: string; icon: IconName; children: Item[] };

const TOP: Item[] = [
  { label: "Painel", icon: "home-outline", href: "/painel" },
  { label: "Lançamentos", icon: "receipt-outline", href: "/lancamentos" },
  { label: "Planejamento", icon: "calendar-outline", href: "/planejamento" },
  { label: "Simulação", icon: "analytics-outline", href: "/simulacao" },
  { label: "Projetos", icon: "bulb-outline", href: "/projetos" },
  { label: "Reservas", icon: "trending-up-outline", href: "/reservas" },
  { label: "A receber", icon: "cash-outline", href: "/receber" },
  {
    label: "Despesas compartilhadas",
    icon: "people-circle-outline",
    href: "/compartilhadas",
  },
  {
    label: "Empréstimos",
    icon: "swap-horizontal-outline",
    href: "/emprestimos",
  },
];

const CADASTROS: Group = {
  label: "Cadastros",
  icon: "folder-open-outline",
  children: [
    { label: "Contas", icon: "wallet-outline", href: "/cadastros/contas" },
    { label: "Cartões", icon: "card-outline", href: "/cadastros/cartoes" },
    {
      label: "Tipo de Transação",
      icon: "swap-vertical-outline",
      href: "/cadastros/tipos",
    },
    {
      label: "Categorias",
      icon: "pricetag-outline",
      href: "/cadastros/categorias",
    },
    { label: "Pessoas", icon: "people-outline", href: "/cadastros/pessoas" },
  ],
};

const BOTTOM: Item[] = [
  { label: "Perfil", icon: "person-circle-outline", href: "/perfil" },
];

export function pageTitle(pathname: string): string {
  if (pathname.startsWith("/cartoes/")) return "Cartão de crédito";
  if (pathname.startsWith("/contas/")) return "Contas Bancárias";
  if (pathname.startsWith("/projetos/")) return "Projeto";
  if (pathname.startsWith("/simulacao/")) return "Cenário";
  if (pathname.startsWith("/receber/")) return "Pessoa";

  const all: Item[] = [...TOP, ...CADASTROS.children, ...BOTTOM];
  return all.find((i) => i.href === pathname)?.label ?? "MoneyApp";
}

function Row({
  label,
  icon,
  active,
  onPress,
  indent,
  danger,
  right,
}: {
  label: string;
  icon: IconName;
  active?: boolean;
  onPress: () => void;
  indent?: boolean;
  danger?: boolean;
  right?: ReactNode;
}) {
  const t = useTheme();
  const color = danger ? t.error : active ? t.primary : t.text;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 10,
        paddingHorizontal: 12,
        marginLeft: indent ? 20 : 0,
        borderRadius: 10,
        backgroundColor: active
          ? t.primary + "22"
          : pressed
            ? t.border
            : "transparent",
      })}
    >
      <Ionicons name={icon} size={20} color={color} />
      <Text
        numberOfLines={1}
        style={{
          flex: 1,
          color,
          fontSize: 15,
          fontWeight: active ? "700" : "500",
        }}
      >
        {label}
      </Text>
      {right}
    </Pressable>
  );
}

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { signOut } = useSession();
  const [cards, setCards] = useState<{ id: string; name: string }[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    Cadastros: true,
    "Cartões de Crédito": true,
    "Contas Bancárias": true,
  });
  const [accountsList, setAccountsList] = useState<
    { id: string; name: string }[]
  >([]);

  // recarrega a lista de cartões a cada navegação (pega cartões novos)
  useEffect(() => {
    supabase
      .from("credit_cards")
      .select("id,name")
      .eq("archived", false)
      .order("name")
      .then(({ data }) =>
        setCards((data ?? []) as { id: string; name: string }[]),
      );

    supabase
      .from("accounts")
      .select("id,name")
      .eq("archived", false)
      .order("name")
      .then(({ data }) =>
        setAccountsList((data ?? []) as { id: string; name: string }[]),
      );
  }, [pathname]);

  const cardsGroup: Group = useMemo(
    () => ({
      label: "Cartões de Crédito",
      icon: "card-outline",
      children: cards.length
        ? cards.map((c) => ({
            label: c.name,
            icon: "card-outline" as IconName,
            href: `/cartoes/${c.id}`,
          }))
        : [
            {
              label: "Cadastrar cartão",
              icon: "add-circle-outline" as IconName,
              href: "/cadastros/cartoes",
            },
          ],
    }),
    [cards],
  );

  const accountsGroup: Group = useMemo(
    () => ({
      label: "Contas Bancárias",
      icon: "list-outline",
      children: accountsList.length
        ? accountsList.map((a) => ({
            label: a.name,
            icon: "wallet-outline" as IconName,
            href: `/contas/${a.id}`,
          }))
        : [
            {
              label: "Cadastrar conta",
              icon: "add-circle-outline" as IconName,
              href: "/cadastros/contas",
            },
          ],
    }),
    [accountsList],
  );

  const main: (Item | Group)[] = [...TOP, accountsGroup, cardsGroup, CADASTROS];

  function go(href: string) {
    router.push(href as Href);
    onNavigate?.();
  }

  function toggle(label: string) {
    setExpanded((prev) => ({ ...prev, [label]: !prev[label] }));
  }

  async function logout() {
    onNavigate?.();
    await signOut();
  }

  return (
    <View
      style={{
        width: 260,
        backgroundColor: t.card,
        borderRightWidth: 1,
        borderRightColor: t.border,
        paddingTop: insets.top + 16,
        paddingBottom: insets.bottom + 12,
        paddingHorizontal: 12,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          paddingHorizontal: 12,
          paddingBottom: 16,
        }}
      >
        <Ionicons name="wallet" size={26} color={t.primary} />
        <Text style={{ color: t.text, fontSize: 20, fontWeight: "800" }}>
          MoneyApp
        </Text>
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 4 }}>
        {main.map((item) =>
          "children" in item ? (
            <View key={item.label} style={{ gap: 4 }}>
              <Row
                label={item.label}
                icon={item.icon}
                onPress={() => toggle(item.label)}
                right={
                  <Ionicons
                    name={expanded[item.label] ? "chevron-up" : "chevron-down"}
                    size={16}
                    color={t.textMuted}
                  />
                }
              />
              {expanded[item.label]
                ? item.children.map((c) => (
                    <Row
                      key={c.href}
                      label={c.label}
                      icon={c.icon}
                      indent
                      active={pathname === c.href}
                      onPress={() => go(c.href)}
                    />
                  ))
                : null}
            </View>
          ) : (
            <Row
              key={item.href}
              label={item.label}
              icon={item.icon}
              active={pathname === item.href}
              onPress={() => go(item.href)}
            />
          ),
        )}
      </ScrollView>

      <View
        style={{
          gap: 4,
          borderTopWidth: 1,
          borderTopColor: t.border,
          paddingTop: 12,
        }}
      >
        {BOTTOM.map((item) => (
          <Row
            key={item.href}
            label={item.label}
            icon={item.icon}
            active={pathname === item.href}
            onPress={() => go(item.href)}
          />
        ))}
        <Row label="Sair" icon="log-out-outline" danger onPress={logout} />
      </View>
    </View>
  );
}
