import { useSession } from "@/auth";
import { pageTitle, Sidebar } from "@/components/sidebar";
import { useTheme } from "@/theme";
import { Ionicons } from "@expo/vector-icons";
import { Redirect, Slot, usePathname } from "expo-router";
import { useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export default function AppLayout() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const { width } = useWindowDimensions();
  const { session, loading } = useSession();
  const [open, setOpen] = useState(false);
  const wide = width >= 900;

  if (loading) return null;
  if (!session) return <Redirect href="/login" />;

  return (
    <View
      style={{ flex: 1, flexDirection: "row", backgroundColor: t.background }}
    >
      {wide ? <Sidebar /> : null}

      <View style={{ flex: 1 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            height: 56 + (wide ? 0 : insets.top),
            paddingTop: wide ? 0 : insets.top,
            paddingHorizontal: 16,
            backgroundColor: t.card,
            borderBottomWidth: 1,
            borderBottomColor: t.border,
          }}
        >
          {!wide ? (
            <Pressable
              accessibilityLabel="Abrir menu"
              onPress={() => setOpen(true)}
              hitSlop={8}
            >
              <Ionicons name="menu" size={26} color={t.text} />
            </Pressable>
          ) : null}
          <Text style={{ color: t.text, fontSize: 18, fontWeight: "700" }}>
            {pageTitle(pathname)}
          </Text>
        </View>

        <View style={{ flex: 1 }}>
          <Slot />
        </View>
      </View>

      {!wide && open ? (
        <View
          style={[
            StyleSheet.absoluteFill,
            { flexDirection: "row", zIndex: 10 },
          ]}
        >
          <Sidebar onNavigate={() => setOpen(false)} />
          <Pressable
            accessibilityLabel="Fechar menu"
            onPress={() => setOpen(false)}
            style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)" }}
          />
        </View>
      ) : null}
    </View>
  );
}
