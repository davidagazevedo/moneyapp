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
type Cat = { id: string; name: string; type_id: string; archived: boolean };

export default function Categorias() {
  const [types, setTypes] = useState<TType[]>([]);
  const [cats, setCats] = useState<Cat[]>([]);
  const [error, setError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [typeId, setTypeId] = useState("");

  const load = useCallback(async () => {
    const [tp, ct] = await Promise.all([
      supabase
        .from("transaction_types")
        .select("id,name,effect,archived")
        .order("name"),
      supabase
        .from("categories")
        .select("id,name,type_id,archived")
        .order("archived")
        .order("name"),
    ]);
    if (tp.error) return setError(friendlyError(tp.error));
    if (ct.error) return setError(friendlyError(ct.error));
    setTypes(tp.data as TType[]);
    setCats(ct.data as Cat[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const activeTypes = types.filter((t) => !t.archived);

  // seleciona o primeiro tipo ativo quando a lista chega
  useEffect(() => {
    if (!typeId && activeTypes.length > 0) setTypeId(activeTypes[0].id);
  }, [activeTypes, typeId]);

  function reset() {
    setEditingId(null);
    setName("");
    setError("");
  }

  function edit(c: Cat) {
    setEditingId(c.id);
    setName(c.name);
    setError("");
  }

  async function save() {
    setError("");
    if (!name.trim()) return setError("Informe o nome da categoria.");
    if (!editingId && !typeId) return setError("Cadastre um tipo primeiro.");
    const { error } = editingId
      ? await supabase
          .from("categories")
          .update({ name: name.trim() })
          .eq("id", editingId)
      : await supabase
          .from("categories")
          .insert({ name: name.trim(), type_id: typeId });
    if (error) return setError(friendlyError(error));
    reset();
    load();
  }

  async function toggleArchive(c: Cat) {
    const { error } = await supabase
      .from("categories")
      .update({ archived: !c.archived })
      .eq("id", c.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  async function remove(c: Cat) {
    if (!(await confirmAction(`Excluir a categoria "${c.name}"?`))) return;
    const { error } = await supabase.from("categories").delete().eq("id", c.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  return (
    <Screen>
      <Card>
        <Title>{editingId ? "Editar categoria" : "Nova categoria"}</Title>
        <Field
          label="Nome"
          value={name}
          onChangeText={setName}
          placeholder="Ex.: Mercado"
        />
        {editingId ? (
          <Muted>
            O tipo de uma categoria não pode ser alterado depois de criada.
          </Muted>
        ) : (
          <>
            <Muted>Tipo</Muted>
            {activeTypes.length === 0 ? (
              <Muted>Nenhum tipo ativo. Cadastre um tipo primeiro.</Muted>
            ) : (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {activeTypes.map((t) => (
                  <Chip
                    key={t.id}
                    label={t.name}
                    selected={typeId === t.id}
                    onPress={() => setTypeId(t.id)}
                  />
                ))}
              </View>
            )}
          </>
        )}
        <ErrorText message={error} />
        <Btn
          label={editingId ? "Salvar alterações" : "Criar categoria"}
          onPress={save}
        />
        {editingId ? (
          <Btn label="Cancelar" variant="outline" onPress={reset} />
        ) : null}
      </Card>

      {types.map((tp) => {
        const list = cats.filter((c) => c.type_id === tp.id);
        return (
          <Card key={tp.id}>
            <Title>
              {tp.name} {tp.effect === 1 ? "(+)" : "(−)"}
              {tp.archived ? " · arquivado" : ""}
            </Title>
            {list.length === 0 ? (
              <Muted>Nenhuma categoria neste tipo.</Muted>
            ) : null}
            {list.map((c) => (
              <View key={c.id} style={{ gap: 8 }}>
                <Muted>
                  {c.name}
                  {c.archived ? " (arquivada)" : ""}
                </Muted>
                <View
                  style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
                >
                  <Btn
                    small
                    variant="outline"
                    label="Editar"
                    onPress={() => edit(c)}
                  />
                  <Btn
                    small
                    variant="outline"
                    label={c.archived ? "Reativar" : "Arquivar"}
                    onPress={() => toggleArchive(c)}
                  />
                  <Btn
                    small
                    variant="danger"
                    label="Excluir"
                    onPress={() => remove(c)}
                  />
                </View>
              </View>
            ))}
          </Card>
        );
      })}
    </Screen>
  );
}
