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
import { friendlyError } from "@/utils";
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { supabase } from "../../../../lib/supabase";

type TType = { id: string; name: string; effect: 1 | -1; archived: boolean };
const effectLabel = (e: 1 | -1) => (e === 1 ? "Soma (+)" : "Subtrai (−)");

export default function Tipos() {
  const [items, setItems] = useState<TType[]>([]);
  const [error, setError] = useState("");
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
    if (!name.trim()) return setError("Informe o nome do tipo.");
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
    if (!(await confirmAction(`Excluir o tipo "${x.name}"?`))) return;
    const { error } = await supabase
      .from("transaction_types")
      .delete()
      .eq("id", x.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  return (
    <Screen>
      <Card>
        <Title>{editingId ? "Editar tipo" : "Novo tipo"}</Title>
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
          label={editingId ? "Salvar alterações" : "Criar tipo"}
          onPress={save}
        />
        {editingId ? (
          <Btn label="Cancelar" variant="outline" onPress={reset} />
        ) : null}
      </Card>

      {items.map((x) => (
        <Card key={x.id}>
          <Title>
            {x.name}
            {x.archived ? " (arquivado)" : ""}
          </Title>
          <Muted>{effectLabel(x.effect)}</Muted>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Btn
              small
              variant="outline"
              label="Editar"
              onPress={() => edit(x)}
            />
            <Btn
              small
              variant="outline"
              label={x.archived ? "Reativar" : "Arquivar"}
              onPress={() => toggleArchive(x)}
            />
            <Btn
              small
              variant="danger"
              label="Excluir"
              onPress={() => remove(x)}
            />
          </View>
        </Card>
      ))}
    </Screen>
  );
}
