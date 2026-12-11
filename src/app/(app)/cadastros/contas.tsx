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
import {
  centsToInput,
  formatCents,
  friendlyError,
  parseMoneyToCents,
} from "@/utils";
import { Href, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Text, View } from "react-native";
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
  const t = useTheme();
  const router = useRouter();
  const [items, setItems] = useState<Account[]>([]);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<SheetState>(null);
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

  function openSheet(a: Account) {
    setSheet({
      title: a.name,
      subtitle: `${typeLabel(a.type)}${a.archived ? " · arquivada" : ""}`,
      amount: `Saldo inicial ${formatCents(a.initial_balance_cents)}`,
      actions: [
        ...(a.archived
          ? []
          : [
              {
                label: "Abrir movimentos",
                icon: "list-outline" as const,
                onPress: () => router.push(`/contas/${a.id}` as Href),
              },
            ]),
        { label: "Editar", icon: "create-outline", onPress: () => edit(a) },
        {
          label: a.archived ? "Reativar" : "Arquivar",
          icon: a.archived ? "arrow-undo-outline" : "archive-outline",
          onPress: () => toggleArchive(a),
        },
        {
          label: "Excluir",
          icon: "trash-outline",
          danger: true,
          onPress: () => remove(a),
        },
      ],
    });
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

      <Card>
        <Title>Contas cadastradas</Title>
        <Muted>Toque numa conta para ver as opções.</Muted>
        {items.length === 0 ? (
          <Muted>Nenhuma conta cadastrada ainda.</Muted>
        ) : null}
        {items.map((a) => (
          <TapRow key={a.id} onPress={() => openSheet(a)}>
            <Text
              style={{
                color: a.archived ? t.textMuted : t.text,
                fontWeight: "700",
                fontSize: 16,
              }}
            >
              {a.name}
              {a.archived ? " (arquivada)" : ""}
            </Text>
            <Muted>
              {typeLabel(a.type)} · saldo inicial{" "}
              {formatCents(a.initial_balance_cents)}
            </Muted>
          </TapRow>
        ))}
      </Card>

      <ActionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </Screen>
  );
}
