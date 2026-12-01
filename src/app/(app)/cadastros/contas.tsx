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
import {
    centsToInput,
    formatCents,
    friendlyError,
    parseMoneyToCents,
} from "@/utils";
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { supabase } from "../../../../lib/supabase";

type AccountType = "wallet" | "checking" | "savings" | "investment";
type Account = {
  id: string;
  name: string;
  type: AccountType;
  initial_balance_cents: number;
  archived: boolean;
};

const TYPES: { value: AccountType; label: string }[] = [
  { value: "wallet", label: "Carteira" },
  { value: "checking", label: "Conta corrente" },
  { value: "savings", label: "Poupança" },
  { value: "investment", label: "Investimento" },
];
const typeLabel = (v: AccountType) =>
  TYPES.find((x) => x.value === v)?.label ?? v;

export default function Contas() {
  const [items, setItems] = useState<Account[]>([]);
  const [error, setError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [type, setType] = useState<AccountType>("checking");
  const [balance, setBalance] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("accounts")
      .select("id,name,type,initial_balance_cents,archived")
      .order("archived")
      .order("name");
    if (error) setError(friendlyError(error));
    else setItems(data as Account[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function reset() {
    setEditingId(null);
    setName("");
    setType("checking");
    setBalance("");
    setError("");
  }

  function edit(a: Account) {
    setEditingId(a.id);
    setName(a.name);
    setType(a.type);
    setBalance(centsToInput(a.initial_balance_cents));
    setError("");
  }

  async function save() {
    setError("");
    if (!name.trim()) return setError("Informe o nome da conta.");
    const cents = balance.trim() === "" ? 0 : parseMoneyToCents(balance);
    if (cents === null)
      return setError("Saldo inválido. Use o formato 1.234,56");
    const payload = { name: name.trim(), type, initial_balance_cents: cents };
    const { error } = editingId
      ? await supabase.from("accounts").update(payload).eq("id", editingId)
      : await supabase.from("accounts").insert(payload);
    if (error) return setError(friendlyError(error));
    reset();
    load();
  }

  async function toggleArchive(a: Account) {
    const { error } = await supabase
      .from("accounts")
      .update({ archived: !a.archived })
      .eq("id", a.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  async function remove(a: Account) {
    if (!(await confirmAction(`Excluir a conta "${a.name}"?`))) return;
    const { error } = await supabase.from("accounts").delete().eq("id", a.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  return (
    <Screen>
      <Card>
        <Title>{editingId ? "Editar conta" : "Nova conta"}</Title>
        <Field
          label="Nome"
          value={name}
          onChangeText={setName}
          placeholder="Ex.: Nubank"
        />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {TYPES.map((x) => (
            <Chip
              key={x.value}
              label={x.label}
              selected={type === x.value}
              onPress={() => setType(x.value)}
            />
          ))}
        </View>
        <Field
          label="Saldo inicial (R$)"
          value={balance}
          onChangeText={setBalance}
          placeholder="0,00"
          keyboardType="numbers-and-punctuation"
        />
        <ErrorText message={error} />
        <Btn
          label={editingId ? "Salvar alterações" : "Criar conta"}
          onPress={save}
        />
        {editingId ? (
          <Btn label="Cancelar" variant="outline" onPress={reset} />
        ) : null}
      </Card>

      {items.length === 0 ? (
        <Muted>Nenhuma conta cadastrada ainda.</Muted>
      ) : null}

      {items.map((a) => (
        <Card key={a.id}>
          <Title>
            {a.name}
            {a.archived ? " (arquivada)" : ""}
          </Title>
          <Muted>
            {typeLabel(a.type)} · saldo inicial{" "}
            {formatCents(a.initial_balance_cents)}
          </Muted>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Btn
              small
              variant="outline"
              label="Editar"
              onPress={() => edit(a)}
            />
            <Btn
              small
              variant="outline"
              label={a.archived ? "Reativar" : "Arquivar"}
              onPress={() => toggleArchive(a)}
            />
            <Btn
              small
              variant="danger"
              label="Excluir"
              onPress={() => remove(a)}
            />
          </View>
        </Card>
      ))}
    </Screen>
  );
}
