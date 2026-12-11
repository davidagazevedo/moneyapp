import { ActionSheet, SheetState, TapRow } from "@/components/actions";
import {
  Btn,
  Card,
  Chip,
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
import { Text, View } from "react-native";
import { supabase } from "../../../../lib/supabase";

type TType = { id: string; name: string; effect: 1 | -1; archived: boolean };
const effectLabel = (e: 1 | -1) => (e === 1 ? "Soma (+)" : "Subtrai (−)");

export default function Tipos() {
  const t = useTheme();
  const [items, setItems] = useState<TType[]>([]);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<SheetState>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [effect, setEffect] = useState<1 | -1>(-1);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("transaction_types")
      .select("id,name,effect,archived")
      .order("archived")
      .order("name");
    if (error) setError(friendlyError(error));
    else setItems(data as TType[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function reset() {
    setEditingId(null);
    setName("");
    setEffect(-1);
    setError("");
  }

  function edit(x: TType) {
    setEditingId(x.id);
    setName(x.name);
    setEffect(x.effect);
    setError("");
  }

  async function save() {
    setError("");
    if (!name.trim()) return setError("Informe o Tipo de Transação.");
    const payload = { name: name.trim(), effect };
    const { error } = editingId
      ? await supabase
          .from("transaction_types")
          .update(payload)
          .eq("id", editingId)
      : await supabase.from("transaction_types").insert(payload);
    if (error) return setError(friendlyError(error));
    reset();
    load();
  }

  async function toggleArchive(x: TType) {
    const { error } = await supabase
      .from("transaction_types")
      .update({ archived: !x.archived })
      .eq("id", x.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  async function remove(x: TType) {
    if (!(await confirmAction(`Excluir o tipo de transação "${x.name}"?`)))
      return;
    const { error } = await supabase
      .from("transaction_types")
      .delete()
      .eq("id", x.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  function openSheet(x: TType) {
    setSheet({
      title: x.name,
      subtitle: `${effectLabel(x.effect)}${x.archived ? " · arquivado" : ""}`,
      actions: [
        { label: "Editar", icon: "create-outline", onPress: () => edit(x) },
        {
          label: x.archived ? "Reativar" : "Arquivar",
          icon: x.archived ? "arrow-undo-outline" : "archive-outline",
          onPress: () => toggleArchive(x),
        },
        {
          label: "Excluir",
          icon: "trash-outline",
          danger: true,
          onPress: () => remove(x),
        },
      ],
    });
  }

  return (
    <Screen>
      <Card>
        <Title>
          {editingId ? "Editar tipo de transação" : "Novo tipo de transação"}
        </Title>
        <Field
          label="Nome"
          value={name}
          onChangeText={setName}
          placeholder="Ex.: Estorno"
        />
        <Muted>Efeito no saldo</Muted>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Chip
            label="Soma (+)"
            selected={effect === 1}
            onPress={() => setEffect(1)}
          />
          <Chip
            label="Subtrai (−)"
            selected={effect === -1}
            onPress={() => setEffect(-1)}
          />
        </View>
        <ErrorText message={error} />
        <Btn
          label={editingId ? "Salvar alterações" : "Criar tipo de transação"}
          onPress={save}
        />
        {editingId ? (
          <Btn label="Cancelar" variant="outline" onPress={reset} />
        ) : null}
      </Card>

      <Card>
        <Title>Tipos de transação cadastrados</Title>
        <Muted>Toque num tipo de transação para ver as opções.</Muted>
        {items.map((x) => (
          <TapRow key={x.id} onPress={() => openSheet(x)}>
            <Text
              style={{
                color: x.archived ? t.textMuted : t.text,
                fontWeight: "700",
                fontSize: 16,
              }}
            >
              {x.name}
              {x.archived ? " (arquivado)" : ""}
            </Text>
            <Muted>{effectLabel(x.effect)}</Muted>
          </TapRow>
        ))}
      </Card>

      <ActionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </Screen>
  );
}
