import { useTheme } from "@/theme";
import { Ionicons } from "@expo/vector-icons";
import { ComponentProps, ReactNode } from "react";
import {
    Modal,
    Pressable,
    StyleSheet,
    Text,
    useWindowDimensions,
    View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type IconName = ComponentProps<typeof Ionicons>["name"];

export type SheetAction = {
  label: string;
  icon?: IconName;
  danger?: boolean;
  onPress: () => void;
};

export type SheetState = {
  title: string;
  subtitle?: string;
  amount?: string;
  actions: SheetAction[];
} | null;

// Linha tocável com o indicador ⋯ no canto
export function TapRow({
  onPress,
  children,
}: {
  onPress: () => void;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        borderTopWidth: 1,
        borderTopColor: t.border,
        paddingVertical: 10,
        backgroundColor: pressed ? t.border : "transparent",
      })}
    >
      <View style={{ flex: 1, gap: 2 }}>{children}</View>
      <Ionicons name="ellipsis-horizontal" size={18} color={t.textMuted} />
    </Pressable>
  );
}

// Celular: sobe da parte de baixo. Web (tela larga): janela centralizada.
export function ActionSheet({
  sheet,
  onClose,
}: {
  sheet: SheetState;
  onClose: () => void;
}) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const wide = width >= 700;

  function run(a: SheetAction) {
    onClose();
    // espera o painel fechar antes de abrir confirmações ou formulários
    setTimeout(a.onPress, 250);
  }

  return (
    <Modal
      visible={sheet !== null}
      transparent
      animationType={wide ? "fade" : "slide"}
      onRequestClose={onClose}
    >
      <View
        style={{
          flex: 1,
          justifyContent: wide ? "center" : "flex-end",
          alignItems: "center",
        }}
      >
        <Pressable
          accessibilityLabel="Fechar"
          onPress={onClose}
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: "rgba(0,0,0,0.5)" },
          ]}
        />
        {sheet ? (
          <View
            style={{
              width: "100%",
              maxWidth: 420,
              backgroundColor: t.card,
              borderRadius: 16,
              borderBottomLeftRadius: wide ? 16 : 0,
              borderBottomRightRadius: wide ? 16 : 0,
              padding: 16,
              paddingBottom: 16 + (wide ? 0 : insets.bottom),
              gap: 4,
              borderWidth: 1,
              borderColor: t.border,
            }}
          >
            <View style={{ gap: 2, paddingBottom: 8 }}>
              <Text style={{ color: t.text, fontWeight: "700", fontSize: 17 }}>
                {sheet.title}
              </Text>
              {sheet.subtitle ? (
                <Text style={{ color: t.textMuted, fontSize: 14 }}>
                  {sheet.subtitle}
                </Text>
              ) : null}
              {sheet.amount ? (
                <Text
                  style={{ color: t.text, fontWeight: "700", fontSize: 16 }}
                >
                  {sheet.amount}
                </Text>
              ) : null}
            </View>

            {sheet.actions.map((a) => {
              const color = a.danger ? t.error : t.text;
              return (
                <Pressable
                  key={a.label}
                  accessibilityRole="button"
                  onPress={() => run(a)}
                  style={({ pressed }) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    paddingVertical: 14,
                    paddingHorizontal: 8,
                    borderTopWidth: 1,
                    borderTopColor: t.border,
                    backgroundColor: pressed ? t.border : "transparent",
                  })}
                >
                  {a.icon ? (
                    <Ionicons name={a.icon} size={20} color={color} />
                  ) : null}
                  <Text style={{ color, fontSize: 16, fontWeight: "600" }}>
                    {a.label}
                  </Text>
                </Pressable>
              );
            })}

            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              style={({ pressed }) => ({
                paddingVertical: 14,
                alignItems: "center",
                borderTopWidth: 1,
                borderTopColor: t.border,
                backgroundColor: pressed ? t.border : "transparent",
              })}
            >
              <Text style={{ color: t.textMuted, fontSize: 16 }}>Cancelar</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}
