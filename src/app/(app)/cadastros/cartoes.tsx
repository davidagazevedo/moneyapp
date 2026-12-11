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

type CardRow = {
  id: string;
  name: string;
  closing_day: number;
  due_day: number;
  limit_cents: number | null;
  pay_account_id: string | null;
  archived: boolean;
};
type Account = { id: string; name: string; archived: boolean };

export default function Cartoes() {
  const t = useTheme();
  const router = useRouter();
  const [items, setItems] = useState<CardRow[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<SheetState>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [closingDay, setClosingDay] = useState("");
  const [dueDay, setDueDay] = useState("");
  const [limit, setLimit] = useState("");
  const [payAccount, setPayAccount] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [cd, ac] = await Promise.all([
      supabase
        .from("credit_cards")
        .select(
          "id,name,closing_day,due_day,limit_cents,pay_account_id,archived",
        )
        .order("archived")
        .order("name"),
      supabase.from("accounts").select("id,name,archived").order("name"),
    ]);
    const err = cd.error ?? ac.error;
    if (err) return setError(friendlyError(err));
    setItems(cd.data as CardRow[]);
    setAccounts(ac.data as Account[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function reset() {
    setEditingId(null);
    setName("");
    setClosingDay("");
    setDueDay("");
    setLimit("");
    setPayAccount(null);
    setError("");
  }

  function edit(c: CardRow) {
    setEditingId(c.id);
    setName(c.name);
    setClosingDay(String(c.closing_day));
    setDueDay(String(c.due_day));
    setLimit(c.limit_cents === null ? "" : centsToInput(c.limit_cents));
    setPayAccount(c.pay_account_id);
    setError("");
  }

  async function save() {
    setError("");
    if (!name.trim()) return setError("Informe o nome do cartão.");
    const closing = parseInt(closingDay, 10);
    const due = parseInt(dueDay, 10);
    if (!Number.isInteger(closing) || closing < 1 || closing > 28)
      return setError("Dia de fechamento deve ser de 1 a 28.");
    if (!Number.isInteger(due) || due < 1 || due > 28)
      return setError("Dia de vencimento deve ser de 1 a 28.");
    let limitCents: number | null = null;
    if (limit.trim() !== "") {
      limitCents = parseMoneyToCents(limit);
      if (limitCents === null || limitCents < 0)
        return setError("Limite inválido. Use o formato 1.234,56");
    }
    const payload = {
      name: name.trim(),
      closing_day: closing,
      due_day: due,
      limit_cents: limitCents,
      pay_account_id: payAccount,
    };
    const { error } = editingId
      ? await supabase.from("credit_cards").update(payload).eq("id", editingId)
      : await supabase.from("credit_cards").insert(payload);
    if (error) return setError(friendlyError(error));
    reset();
    load();
  }

  async function toggleArchive(c: CardRow) {
    const { error } = await supabase
      .from("credit_cards")
      .update({ archived: !c.archived })
      .eq("id", c.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  async function remove(c: CardRow) {
    if (!(await confirmAction(`Excluir o cartão "${c.name}"?`))) return;
    const { error } = await supabase
      .from("credit_cards")
      .delete()
      .eq("id", c.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  const accName = (id: string | null) =>
    accounts.find((a) => a.id === id)?.name;

  function detail(c: CardRow) {
    return `Fecha dia ${c.closing_day} · vence dia ${c.due_day}${
      c.limit_cents !== null ? ` · limite ${formatCents(c.limit_cents)}` : ""
    }${c.pay_account_id ? ` · paga pela conta ${accName(c.pay_account_id) ?? ""}` : ""}`;
  }

  function openSheet(c: CardRow) {
    setSheet({
      title: c.name,
      subtitle: `${detail(c)}${c.archived ? " · arquivado" : ""}`,
      actions: [
        ...(c.archived
          ? []
          : [
              {
                label: "Abrir faturas",
                icon: "card-outline" as const,
                onPress: () => router.push(`/cartoes/${c.id}` as Href),
              },
            ]),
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
        <Title>{editingId ? "Editar cartão" : "Novo cartão"}</Title>
        <Field
          label="Nome"
          value={name}
          onChangeText={setName}
          placeholder="Ex.: Nubank"
        />
        <Field
          label="Dia do fechamento (1 a 28)"
          value={closingDay}
          onChangeText={setClosingDay}
          keyboardType="number-pad"
          placeholder="25"
        />
        <Field
          label="Dia do vencimento (1 a 28)"
          value={dueDay}
          onChangeText={setDueDay}
          keyboardType="number-pad"
          placeholder="5"
        />
        <Field
          label="Limite (R$, opcional)"
          value={limit}
          onChangeText={setLimit}
          keyboardType="numbers-and-punctuation"
          placeholder="5.000,00"
        />
        <Muted>Conta que paga a fatura (opcional)</Muted>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Chip
            label="Nenhuma"
            selected={payAccount === null}
            onPress={() => setPayAccount(null)}
          />
          {accounts
            .filter((a) => !a.archived || a.id === payAccount)
            .map((a) => (
              <Chip
                key={a.id}
                label={a.name}
                selected={payAccount === a.id}
                onPress={() => setPayAccount(a.id)}
              />
            ))}
        </View>
        {editingId ? (
          <Muted>
            Mudar fechamento ou vencimento vale para compras novas. As compras
            já lançadas mantêm a fatura em que foram colocadas.
          </Muted>
        ) : null}
        <ErrorText message={error} />
        <Btn
          label={editingId ? "Salvar alterações" : "Criar cartão"}
          onPress={save}
        />
        {editingId ? (
          <Btn label="Cancelar" variant="outline" onPress={reset} />
        ) : null}
      </Card>

      <Card>
        <Title>Cartões cadastrados</Title>
        <Muted>Toque num cartão para ver as opções.</Muted>
        {items.length === 0 ? (
          <Muted>Nenhum cartão cadastrado ainda.</Muted>
        ) : null}
        {items.map((c) => (
          <TapRow key={c.id} onPress={() => openSheet(c)}>
            <Text
              style={{
                color: c.archived ? t.textMuted : t.text,
                fontWeight: "700",
                fontSize: 16,
              }}
            >
              {c.name}
              {c.archived ? " (arquivado)" : ""}
            </Text>
            <Muted>{detail(c)}</Muted>
          </TapRow>
        ))}
      </Card>

      <ActionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </Screen>
  );
}
