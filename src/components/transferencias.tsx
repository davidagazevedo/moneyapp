import { ActionSheet, SheetState, TapRow } from "@/components/actions";
import { DateField } from "@/components/date-field";
import {
  Btn,
  Card,
  Chip,
  confirmAction,
  ErrorText,
  Field,
  Muted,
  Title,
} from "@/components/ui";
import { useTheme } from "@/theme";
import {
  centsToInput,
  defaultDateFor,
  formatCents,
  formatDateBR,
  friendlyError,
  nextMonthStart,
  parseDateBR,
  parseMoneyToCents,
} from "@/utils";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { supabase } from "../../lib/supabase";

type Account = { id: string; name: string; archived: boolean };
type Tr = {
  id: string;
  from_account_id: string;
  to_account_id: string;
  amount_cents: number;
  date: string;
  description: string | null;
};

const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;

export function Transferencias({
  month,
  onChanged,
  accountId,
}: {
  month: string;
  onChanged: () => void;
  accountId?: string;
}) {
  const t = useTheme();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [items, setItems] = useState<Tr[]>([]);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<SheetState>(null);

  // mode: null (fechado) | "new" | id em edição
  const [mode, setMode] = useState<string | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState("");
  const [desc, setDesc] = useState("");

  const load = useCallback(async () => {
    let q = supabase
      .from("transfers")
      .select("id,from_account_id,to_account_id,amount_cents,date,description")
      .gte("date", month)
      .lt("date", nextMonthStart(month));
    if (accountId) {
      q = q.or(`from_account_id.eq.${accountId},to_account_id.eq.${accountId}`);
    }
    const [ac, tr] = await Promise.all([
      supabase.from("accounts").select("id,name,archived").order("name"),
      q
        .order("date", { ascending: false })
        .order("created_at", { ascending: false }),
    ]);
    const err = ac.error ?? tr.error;
    if (err) return setError(friendlyError(err));
    setAccounts(ac.data as Account[]);
    setItems(tr.data as Tr[]);
  }, [month, accountId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (mode === null) setDate(formatDateBR(defaultDateFor(month)));
  }, [month, mode]);

  const active = useMemo(() => accounts.filter((a) => !a.archived), [accounts]);
  const accMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a.name])),
    [accounts],
  );

  function reset() {
    setMode(null);
    setAmount("");
    setDesc("");
    setError("");
  }

  function openNew() {
    reset();
    const origin = accountId ?? active[0]?.id ?? "";
    setFrom(origin);
    setTo(active.find((a) => a.id !== origin)?.id ?? "");
    setDate(formatDateBR(defaultDateFor(month)));
    setMode("new");
  }

  function edit(x: Tr) {
    setMode(x.id);
    setFrom(x.from_account_id);
    setTo(x.to_account_id);
    setAmount(centsToInput(x.amount_cents));
    setDate(formatDateBR(x.date));
    setDesc(x.description ?? "");
    setError("");
  }

  async function save() {
    setError("");
    if (!from || !to)
      return setError("Escolha a conta de origem e a de destino.");
    if (from === to)
      return setError("A origem e o destino devem ser contas diferentes.");
    const cents = parseMoneyToCents(amount);
    if (cents === null || cents <= 0)
      return setError(
        "Informe um valor maior que zero. Use o formato 1.234,56",
      );
    const iso = parseDateBR(date);
    if (!iso) return setError("Data inválida. Use DD/MM/AAAA.");
    const payload = {
      from_account_id: from,
      to_account_id: to,
      amount_cents: cents,
      date: iso,
      description: desc.trim() || null,
    };
    const { error } =
      mode === "new"
        ? await supabase.from("transfers").insert(payload)
        : await supabase.from("transfers").update(payload).eq("id", mode!);
    if (error) return setError(friendlyError(error));
    reset();
    await load();
    onChanged();
  }

  async function remove(x: Tr) {
    if (!(await confirmAction("Excluir esta transferência?"))) return;
    const { error } = await supabase.from("transfers").delete().eq("id", x.id);
    if (error) return setError(friendlyError(error));
    await load();
    onChanged();
  }

  const form = (
    <View
      style={{
        gap: 12,
        borderTopWidth: 1,
        borderTopColor: t.border,
        paddingTop: 12,
      }}
    >
      <Title>
        {mode === "new" ? "Nova transferência" : "Editar transferência"}
      </Title>
      {active.length < 2 ? (
        <Muted>
          Você precisa de pelo menos duas contas ativas (Cadastros → Contas).
        </Muted>
      ) : (
        <>
          <Muted>De (sai desta conta)</Muted>
          <View style={wrap}>
            {accounts
              .filter((a) => !a.archived || a.id === from)
              .map((a) => (
                <Chip
                  key={a.id}
                  label={a.name}
                  selected={from === a.id}
                  onPress={() => setFrom(a.id)}
                />
              ))}
          </View>
          <Muted>Para (entra nesta conta)</Muted>
          <View style={wrap}>
            {accounts
              .filter((a) => !a.archived || a.id === to)
              .map((a) => (
                <Chip
                  key={a.id}
                  label={a.name}
                  selected={to === a.id}
                  onPress={() => setTo(a.id)}
                />
              ))}
          </View>
          <Field
            label="Valor (R$)"
            value={amount}
            onChangeText={setAmount}
            placeholder="0,00"
            keyboardType="numbers-and-punctuation"
          />
          <DateField label="Data" value={date} onChange={setDate} />
          <Field
            label="Descrição (opcional)"
            value={desc}
            onChangeText={setDesc}
            placeholder="Ex.: Pagar fatura"
          />
        </>
      )}
      <ErrorText message={error} />
      <Btn label="Salvar" onPress={save} disabled={active.length < 2} />
      <Btn label="Cancelar" variant="outline" onPress={reset} />
    </View>
  );

  return (
    <Card>
      <Title>Transferências do mês</Title>
      <Muted>
        Movem dinheiro entre contas e não contam como receita nem despesa. Toque
        numa transferência para ver as opções.
      </Muted>

      {mode === "new" ? (
        form
      ) : (
        <Btn
          small
          variant="outline"
          label="+ Nova transferência"
          onPress={openNew}
        />
      )}
      {mode === null ? <ErrorText message={error} /> : null}

      {items.length === 0 ? (
        <Muted>Nenhuma transferência neste mês.</Muted>
      ) : null}

      {items.map((x) => {
        if (mode === x.id) return <View key={x.id}>{form}</View>;
        const route = `${accMap.get(x.from_account_id) ?? "?"} → ${accMap.get(x.to_account_id) ?? "?"}`;
        const sub = `${formatDateBR(x.date)}${x.description ? ` · ${x.description}` : ""}`;
        return (
          <TapRow
            key={x.id}
            onPress={() =>
              setSheet({
                title: route,
                subtitle: sub,
                amount: formatCents(x.amount_cents),
                actions: [
                  {
                    label: "Editar",
                    icon: "create-outline",
                    onPress: () => edit(x),
                  },
                  {
                    label: "Excluir",
                    icon: "trash-outline",
                    danger: true,
                    onPress: () => remove(x),
                  },
                ],
              })
            }
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: t.text, fontWeight: "700" }}>
                  {route}
                </Text>
                <Muted>{sub}</Muted>
              </View>
              <Text style={{ color: t.text, fontWeight: "700" }}>
                {formatCents(x.amount_cents)}
              </Text>
            </View>
          </TapRow>
        );
      })}

      <ActionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </Card>
  );
}
