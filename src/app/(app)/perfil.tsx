import { useSession } from "@/auth";
import {
  Btn,
  Card,
  ErrorText,
  Field,
  Muted,
  Screen,
  Title,
} from "@/components/ui";
import { useTheme } from "@/theme";
import {
  centsToInput,
  formatCents,
  friendlyError,
  parseMoneyToCents,
} from "@/utils";
import { useEffect, useState } from "react";
import { Text } from "react-native";
import { supabase } from "../../../lib/supabase";

export default function Perfil() {
  const t = useTheme();
  const { session } = useSession();

  const [margin, setMargin] = useState(0);
  const [mValue, setMValue] = useState("");
  const [mError, setMError] = useState("");
  const [mInfo, setMInfo] = useState("");

  const [pass1, setPass1] = useState("");
  const [pass2, setPass2] = useState("");
  const [pError, setPError] = useState("");
  const [pInfo, setPInfo] = useState("");

  useEffect(() => {
    supabase
      .from("user_settings")
      .select("safety_margin_cents")
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) return setMError(friendlyError(error));
        const cents =
          (data as { safety_margin_cents: number } | null)
            ?.safety_margin_cents ?? 0;
        setMargin(cents);
        setMValue(centsToInput(cents));
      });
  }, []);

  async function saveMargin() {
    setMError("");
    setMInfo("");
    if (!session) return setMError("Sessão inválida. Entre novamente.");
    const cents = mValue.trim() === "" ? 0 : parseMoneyToCents(mValue);
    if (cents === null || cents < 0)
      return setMError("Margem inválida. Use o formato 1.234,56");
    const { error } = await supabase
      .from("user_settings")
      .upsert({ user_id: session.user.id, safety_margin_cents: cents });
    if (error) return setMError(friendlyError(error));
    setMargin(cents);
    setMInfo("Margem salva.");
  }

  async function savePassword() {
    setPError("");
    setPInfo("");
    if (pass1.length < 6)
      return setPError("A senha deve ter pelo menos 6 caracteres.");
    if (pass1 !== pass2) return setPError("As senhas não conferem.");
    const { error } = await supabase.auth.updateUser({ password: pass1 });
    if (error) return setPError(error.message);
    setPass1("");
    setPass2("");
    setPInfo("Senha alterada.");
  }

  return (
    <Screen>
      <Card>
        <Title>Meu perfil</Title>
        <Muted>E-mail</Muted>
        <Text style={{ color: t.text, fontWeight: "700", fontSize: 16 }}>
          {session?.user.email ?? ""}
        </Text>
      </Card>

      <Card>
        <Title>Margem de segurança</Title>
        <Muted>
          Saldo mínimo que você aceita ter. Atual: {formatCents(margin)}. É
          usada para marcar os meses críticos na aba 12 meses e a linha
          tracejada dos gráficos do Painel.
        </Muted>
        <Field
          label="Margem (R$)"
          value={mValue}
          onChangeText={setMValue}
          placeholder="2.000,00"
          keyboardType="numbers-and-punctuation"
        />
        <ErrorText message={mError} />
        {mInfo ? <Text style={{ color: t.success }}>{mInfo}</Text> : null}
        <Btn label="Salvar margem" onPress={saveMargin} />
      </Card>

      <Card>
        <Title>Alterar senha</Title>
        <Field
          label="Nova senha"
          value={pass1}
          onChangeText={setPass1}
          secureTextEntry
          autoComplete="new-password"
        />
        <Field
          label="Repita a nova senha"
          value={pass2}
          onChangeText={setPass2}
          secureTextEntry
          autoComplete="new-password"
        />
        <ErrorText message={pError} />
        {pInfo ? <Text style={{ color: t.success }}>{pInfo}</Text> : null}
        <Btn label="Alterar senha" onPress={savePassword} />
      </Card>
    </Screen>
  );
}
