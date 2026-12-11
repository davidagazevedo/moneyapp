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
type Cat = { id: string; name: string; type_id: string; archived: boolean };

export default function Categorias() {
  const t = useTheme();
  const [types, setTypes] = useState<TType[]>([]);
  const [cats, setCats] = useState<Cat[]>([]);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<SheetState>(null);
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

  const activeTypes = types.filter((x) => !x.archived);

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

  function openSheet(c: Cat, typeName: string) {
    setSheet({
      title: c.name,
      subtitle: `${typeName}${c.archived ? " · arquivada" : ""}`,
      actions: [
        { label: "Editar", icon: "create-outline", onPress: () => edit(c) },
        {
          label: c.archived ? "Reativar" : "Arquivar",
          icon: c.archived ? "arrow-undo-outline" : "archive-outline",
          onPress: () => toggleArchive(c),
        },
        {
          label: "Excluir",
          icon: "trash-outline",
          danger: true,
          onPress: () => remove(c),
        },
      ],
    });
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
                {activeTypes.map((x) => (
                  <Chip
                    key={x.id}
                    label={x.name}
                    selected={typeId === x.id}
                    onPress={() => setTypeId(x.id)}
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
              <TapRow key={c.id} onPress={() => openSheet(c, tp.name)}>
                <Text
                  style={{
                    color: c.archived ? t.textMuted : t.text,
                    fontWeight: "600",
                  }}
                >
                  {c.name}
                  {c.archived ? " (arquivada)" : ""}
                </Text>
              </TapRow>
            ))}
          </Card>
        );
      })}

      <ActionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </Screen>
  );
}
