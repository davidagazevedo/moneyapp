import { useTheme } from "@/theme";
import { addMonths, monthLabel, monthStartISO, todayISO } from "@/utils";
import { Ionicons } from "@expo/vector-icons";
import { Pressable, Text, View } from "react-native";

export function MonthNav({
  month,
  onChange,
}: {
  month: string;
  onChange: (m: string) => void;
}) {
  const t = useTheme();
  const isCurrent = month === monthStartISO(todayISO());
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        backgroundColor: t.card,
        borderWidth: 1,
        borderColor: t.border,
        borderRadius: 12,
        paddingVertical: 8,
        paddingHorizontal: 8,
      }}
    >
      <Pressable
        accessibilityLabel="Mês anterior"
        onPress={() => onChange(addMonths(month, -1))}
        hitSlop={8}
        style={{ padding: 8 }}
      >
        <Ionicons name="chevron-back" size={22} color={t.text} />
      </Pressable>

      <View style={{ alignItems: "center", gap: 2 }}>
        <Text style={{ color: t.text, fontSize: 17, fontWeight: "700" }}>
          {monthLabel(month)}
        </Text>
        {!isCurrent ? (
          <Pressable onPress={() => onChange(monthStartISO(todayISO()))}>
            <Text style={{ color: t.primary, fontSize: 13 }}>
              Ir para o mês atual
            </Text>
          </Pressable>
        ) : (
          <Text style={{ color: t.textMuted, fontSize: 13 }}>Mês atual</Text>
        )}
      </View>

      <Pressable
        accessibilityLabel="Próximo mês"
        onPress={() => onChange(addMonths(month, 1))}
        hitSlop={8}
        style={{ padding: 8 }}
      >
        <Ionicons name="chevron-forward" size={22} color={t.text} />
      </Pressable>
    </View>
  );
}
