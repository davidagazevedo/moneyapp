import { ActionSheet, SheetState, TapRow } from "@/components/actions";
import {
    Btn,
    Card,
    confirmAction,
    ErrorText,
    Field,
    Muted,
    Screen,
    Title,
} from "@/components/ui";
import { useTheme } from "@/theme";
import { friendlyError } from "@/utils";
import { useCallback, useEffect, useState } from "react";
import { Text } from "react-native";
import { supabase } from "../../../../lib/supabase";

type Person = {
  id: string;
  name: string;
  email: string | null;
  archived: boolean;
};

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default function Pessoas() {
  const t = useTheme();
  const [items, setItems] = useState<Person[]>([]);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<SheetState>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("people")
      .select("id,name,email,archived")
      .order("archived")
      .order("name");
    if (error) setError(friendlyError(error));
    else setItems(data as Person[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function reset() {
    setEditingId(null);
    setName("");
    setEmail("");
    setError("");
  }

  function edit(p: Person) {
    setEditingId(p.id);
    setName(p.name);
    setEmail(p.email ?? "");
    setError("");
  }

  async function save() {
    setError("");
    if (!name.trim()) return setError("Informe o nome da pessoa.");
    const mail = email.trim().toLowerCase();
    if (mail !== "" && !EMAIL_RE.test(mail))
      return setError("E-mail inválido.");
    const payload = { name: name.trim(), email: mail === "" ? null : mail };
    const { error } = editingId
      ? await supabase.from("people").update(payload).eq("id", editingId)
      : await supabase.from("people").insert(payload);
    if (error) return setError(friendlyError(error));
    reset();
    load();
  }

  async function toggleArchive(p: Person) {
    const { error } = await supabase
      .from("people")
      .update({ archived: !p.archived })
      .eq("id", p.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  async function remove(p: Person) {
    if (!(await confirmAction(`Excluir "${p.name}"?`))) return;
    const { error } = await supabase.from("people").delete().eq("id", p.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  function openSheet(p: Person) {
    setSheet({
      title: p.name,
      subtitle: `${p.email ?? "Sem e-mail"}${p.archived ? " · arquivada" : ""}`,
      actions: [
        { label: "Editar", icon: "create-outline", onPress: () => edit(p) },
        {
          label: p.archived ? "Reativar" : "Arquivar",
          icon: p.archived ? "arrow-undo-outline" : "archive-outline",
          onPress: () => toggleArchive(p),
        },
        {
          label: "Excluir",
          icon: "trash-outline",
          danger: true,
          onPress: () => remove(p),
        },
      ],
    });
  }

  return (
    <Screen>
      <Card>
        <Title>{editingId ? "Editar pessoa" : "Nova pessoa"}</Title>
        <Field
          label="Nome"
          value={name}
          onChangeText={setName}
          placeholder="Ex.: Maria"
        />
        <Field
          label="E-mail (opcional)"
          value={email}
          onChangeText={setEmail}
          placeholder="maria@exemplo.com"
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
        />
        <Muted>
          O e-mail será usado para enviar resumos de vencimentos e despesas,
          quando essa função existir.
        </Muted>
        <ErrorText message={error} />
        <Btn
          label={editingId ? "Salvar alterações" : "Criar pessoa"}
          onPress={save}
        />
        {editingId ? (
          <Btn label="Cancelar" variant="outline" onPress={reset} />
        ) : null}
      </Card>

      <Card>
        <Title>Pessoas cadastradas</Title>
        <Muted>Toque numa pessoa para ver as opções.</Muted>
        {items.length === 0 ? (
          <Muted>Nenhuma pessoa cadastrada ainda.</Muted>
        ) : null}
        {items.map((p) => (
          <TapRow key={p.id} onPress={() => openSheet(p)}>
            <Text
              style={{
                color: p.archived ? t.textMuted : t.text,
                fontWeight: "700",
                fontSize: 16,
              }}
            >
              {p.name}
              {p.archived ? " (arquivada)" : ""}
            </Text>
            <Muted>{p.email ?? "Sem e-mail"}</Muted>
          </TapRow>
        ))}
      </Card>

      <ActionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </Screen>
  );
}
