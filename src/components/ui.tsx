import { useTheme } from "@/theme";
import { Ionicons } from "@expo/vector-icons";
import { ReactNode, useState } from "react";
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

type HelpContent = string | string[] | ReactNode;

function HelpBox({ help }: { help: HelpContent }) {
  const t = useTheme();
  const paragraphs = Array.isArray(help) ? help : null;
  return (
    <View
      style={{
        backgroundColor: t.primary + "14",
        borderLeftWidth: 3,
        borderLeftColor: t.primary,
        borderRadius: 8,
        padding: 10,
        gap: 6,
      }}
    >
      {paragraphs ? (
        paragraphs.map((p, i) => (
          <Text key={i} style={{ fontSize: 14, color: t.textMuted }}>
            {p}
          </Text>
        ))
      ) : typeof help === "string" ? (
        <Text style={{ fontSize: 14, color: t.textMuted }}>{help}</Text>
      ) : (
        help
      )}
    </View>
  );
}

function HelpButton({ open, onPress }: { open: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={open ? "Ocultar ajuda" : "Mostrar ajuda"}
      onPress={onPress}
      hitSlop={8}
    >
      <Ionicons
        name={open ? "help-circle" : "help-circle-outline"}
        size={22}
        color={open ? t.primary : t.textMuted}
      />
    </Pressable>
  );
}

// Título do card. Com "help", mostra o "?" ao lado; a ajuda abre abaixo e
// começa sempre fechada. Aceita texto, lista de textos (parágrafos) ou JSX.
export function Title({
  children,
  help,
}: {
  children: ReactNode;
  help?: HelpContent;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const heading = (
    <Text style={{ fontSize: 18, fontWeight: "700", color: t.text }}>
      {children}
    </Text>
  );
  if (!help) return heading;
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View style={{ flexShrink: 1 }}>{heading}</View>
        <HelpButton open={open} onPress={() => setOpen((v) => !v)} />
      </View>
      {open ? <HelpBox help={help} /> : null}
    </View>
  );
}

// Para cards sem Title (ou dentro de formulários): "?" com rótulo opcional.
// Não colocar dentro de outro Pressable (na web vira botão dentro de botão).
export function Ajuda({
  children,
  label = "Ajuda",
}: {
  children: HelpContent;
  label?: string;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: 8 }}>
      <Pressable
        accessibilityRole="button"
        onPress={() => setOpen((v) => !v)}
        style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
      >
        <Ionicons
          name={open ? "help-circle" : "help-circle-outline"}
          size={20}
          color={open ? t.primary : t.textMuted}
        />
        <Text style={{ color: open ? t.primary : t.textMuted, fontSize: 13 }}>
          {label}
        </Text>
      </Pressable>
      {open ? <HelpBox help={children} /> : null}
    </View>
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
        {
          text: okLabel,
          style: okLabel === "Excluir" ? "destructive" : "default",
          onPress: () => resolve(true),
        },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  );
}
