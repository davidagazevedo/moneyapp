import { useTheme } from "@/theme";
import { ReactNode } from "react";
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  TextInputProps,
  View,
} from "react-native";

export function Screen({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.background }}
      contentContainerStyle={{ alignItems: "center", padding: 16 }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ width: "100%", maxWidth: 640, gap: 16 }}>{children}</View>
    </ScrollView>
  );
}

export function Card({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <View
      style={{
        backgroundColor: t.card,
        borderRadius: 12,
        padding: 16,
        gap: 12,
        borderWidth: 1,
        borderColor: t.border,
      }}
    >
      {children}
    </View>
  );
}

export function Title({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <Text style={{ fontSize: 18, fontWeight: "700", color: t.text }}>
      {children}
    </Text>
  );
}

export function Muted({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <Text style={{ fontSize: 14, color: t.textMuted }}>{children}</Text>;
}

export function ErrorText({ message }: { message: string }) {
  const t = useTheme();
  if (!message) return null;
  return <Text style={{ color: t.error }}>{message}</Text>;
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: t.textMuted, fontSize: 13 }}>{label}</Text>
      <TextInput
        placeholderTextColor={t.textMuted}
        {...props}
        style={{
          borderWidth: 1,
          borderColor: t.border,
          borderRadius: 8,
          padding: 12,
          fontSize: 16,
          color: t.text,
        }}
      />
    </View>
  );
}

export function Btn({
  label,
  onPress,
  variant = "primary",
  disabled,
  small,
}: {
  label: string;
  onPress: () => void;
  variant?: "primary" | "outline" | "danger";
  disabled?: boolean;
  small?: boolean;
}) {
  const t = useTheme();
  const color =
    variant === "primary"
      ? t.buttonText
      : variant === "danger"
        ? t.error
        : t.primary;
  const borderColor =
    variant === "primary"
      ? t.buttonBg
      : variant === "danger"
        ? t.error
        : t.primary;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={{
        backgroundColor: variant === "primary" ? t.buttonBg : "transparent",
        borderWidth: 1,
        borderColor,
        paddingVertical: small ? 8 : 14,
        paddingHorizontal: small ? 12 : 16,
        borderRadius: 8,
        alignItems: "center",
        opacity: disabled ? 0.6 : 1,
      }}
    >
      <Text style={{ color, fontWeight: "600", fontSize: small ? 14 : 16 }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={{
        backgroundColor: selected ? t.buttonBg : "transparent",
        borderWidth: 1,
        borderColor: selected ? t.buttonBg : t.border,
        paddingVertical: 8,
        paddingHorizontal: 14,
        borderRadius: 999,
      }}
    >
      <Text style={{ color: selected ? t.buttonText : t.text }}>{label}</Text>
    </Pressable>
  );
}

// Alert.alert não funciona na web, então usamos window.confirm lá
export function confirmAction(
  message: string,
  okLabel = "Excluir",
): Promise<boolean> {
  if (Platform.OS === "web") return Promise.resolve(window.confirm(message));
  return new Promise((resolve) =>
    Alert.alert(
      "Confirmar",
      message,
      [
        { text: "Cancelar", style: "cancel", onPress: () => resolve(false) },
        { text: "Excluir", style: "destructive", onPress: () => resolve(true) },
        { text: okLabel, style: "destructive", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  );
}
