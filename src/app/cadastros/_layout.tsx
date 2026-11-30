import { useTheme } from "@/theme";
import { Stack } from "expo-router";

export default function CadastrosLayout() {
  const t = useTheme();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: t.card },
        headerTintColor: t.text,
        contentStyle: { backgroundColor: t.background },
      }}
    >
      <Stack.Screen name="index" options={{ title: "Cadastros" }} />
      <Stack.Screen name="contas" options={{ title: "Contas" }} />
      <Stack.Screen name="tipos" options={{ title: "Tipos de lançamento" }} />
      <Stack.Screen name="categorias" options={{ title: "Categorias" }} />
    </Stack>
  );
}
