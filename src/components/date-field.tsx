import { useTheme } from "@/theme";
import {
    addMonths,
    daysInMonth,
    formatDateBR,
    monthLabel,
    monthStartISO,
    parseDateBR,
    toISO,
    todayISO,
} from "@/utils";
import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import {
    Modal,
    Pressable,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";

const WEEK = ["D", "S", "T", "Q", "Q", "S", "S"];

export function DateField({
  label,
  value,
  onChange,
  placeholder = "DD/MM ou DD/MM/AAAA",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(monthStartISO(todayISO()));

  const selected = parseDateBR(value);
  const invalid = value.trim() !== "" && !selected;
  const today = todayISO();

  function openCalendar() {
    // abre no mês da data do campo; se estiver vazio ou inválido, no mês atual
    setView(monthStartISO(selected ?? today));
    setOpen(true);
  }

  function complete() {
    // ao sair do campo, completa o ano e padroniza (ex.: 15/3 -> 15/03/2026)
    if (selected) {
      const formatted = formatDateBR(selected);
      if (formatted !== value) onChange(formatted);
    }
  }

  function pick(day: number) {
    onChange(formatDateBR(toISO(y, m, day)));
    setOpen(false);
  }

  const [y, m] = view.split("-").map(Number);
  const offset = new Date(y, m - 1, 1).getDay();
  const total = daysInMonth(y, m);
  const cells: (number | null)[] = [
    ...Array.from({ length: offset }, () => null),
    ...Array.from({ length: total }, (_, i) => i + 1),
  ];

  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: t.textMuted, fontSize: 13 }}>{label}</Text>
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
        <TextInput
          value={value}
          onChangeText={onChange}
          onBlur={complete}
          placeholder={placeholder}
          placeholderTextColor={t.textMuted}
          keyboardType="numbers-and-punctuation"
          style={{
            flex: 1,
            borderWidth: 1,
            borderColor: invalid ? t.error : t.border,
            borderRadius: 8,
            padding: 12,
            fontSize: 16,
            color: t.text,
          }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Abrir calendário"
          onPress={openCalendar}
          style={({ pressed }) => ({
            borderWidth: 1,
            borderColor: t.border,
            borderRadius: 8,
            padding: 12,
            backgroundColor: pressed ? t.border : "transparent",
          })}
        >
          <Ionicons name="calendar-outline" size={22} color={t.primary} />
        </Pressable>
      </View>
      {invalid ? (
        <Text style={{ color: t.error, fontSize: 13 }}>Data inválida.</Text>
      ) : null}

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            alignItems: "center",
            padding: 16,
          }}
        >
          <Pressable
            accessibilityLabel="Fechar calendário"
            onPress={() => setOpen(false)}
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: "rgba(0,0,0,0.5)" },
            ]}
          />
          <View
            style={{
              width: "100%",
              maxWidth: 340,
              backgroundColor: t.card,
              borderRadius: 16,
              borderWidth: 1,
              borderColor: t.border,
              padding: 16,
              gap: 8,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <Pressable
                accessibilityLabel="Mês anterior"
                onPress={() => setView(addMonths(view, -1))}
                hitSlop={8}
                style={{ padding: 8 }}
              >
                <Ionicons name="chevron-back" size={22} color={t.text} />
              </Pressable>
              <Text style={{ color: t.text, fontWeight: "700", fontSize: 16 }}>
                {monthLabel(view)}
              </Text>
              <Pressable
                accessibilityLabel="Próximo mês"
                onPress={() => setView(addMonths(view, 1))}
                hitSlop={8}
                style={{ padding: 8 }}
              >
                <Ionicons name="chevron-forward" size={22} color={t.text} />
              </Pressable>
            </View>

            <View style={{ flexDirection: "row" }}>
              {WEEK.map((w, i) => (
                <Text
                  key={i}
                  style={{
                    width: `${100 / 7}%`,
                    textAlign: "center",
                    color: t.textMuted,
                    fontSize: 13,
                  }}
                >
                  {w}
                </Text>
              ))}
            </View>

            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
              {cells.map((day, i) => {
                if (day === null)
                  return (
                    <View
                      key={`e${i}`}
                      style={{ width: `${100 / 7}%`, height: 40 }}
                    />
                  );
                const iso = toISO(y, m, day);
                const isSel = iso === selected;
                const isToday = iso === today;
                return (
                  <Pressable
                    key={iso}
                    accessibilityRole="button"
                    onPress={() => pick(day)}
                    style={{
                      width: `${100 / 7}%`,
                      height: 40,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <View
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 17,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: isSel ? t.buttonBg : "transparent",
                        borderWidth: isToday && !isSel ? 1 : 0,
                        borderColor: t.primary,
                      }}
                    >
                      <Text
                        style={{
                          color: isSel ? t.buttonText : t.text,
                          fontWeight: isSel || isToday ? "700" : "400",
                        }}
                      >
                        {day}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>

            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                paddingTop: 4,
              }}
            >
              <Pressable
                onPress={() => {
                  onChange(formatDateBR(today));
                  setOpen(false);
                }}
                style={{ padding: 8 }}
              >
                <Text style={{ color: t.primary, fontWeight: "600" }}>
                  Hoje
                </Text>
              </Pressable>
              <Pressable onPress={() => setOpen(false)} style={{ padding: 8 }}>
                <Text style={{ color: t.textMuted }}>Fechar</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
