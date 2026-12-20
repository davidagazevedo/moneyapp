import { ActionSheet, SheetState, TapRow } from "@/components/actions";
import { MonthNav } from "@/components/month-nav";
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
import { buildSplit } from "@/split";
import { useTheme } from "@/theme";
import {
    centsToInput,
    defaultDateFor,
    formatCents,
    formatDateBR,
    friendlyError,
    monthLabel,
    monthStartISO,
    nextMonthStart,
    parseDateBR,
    parseMoneyToCents,
    todayISO,
} from "@/utils";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { supabase } from "../../../../lib/supabase";

type Bill = {
  id: string;
  name: string;
  type_id: string;
  category_id: string | null;
  account_id: string | null;
  archived: boolean;
};
type Item = {
  id: string;
  bill_id: string;
  due_date: string;
  total_cents: number;
};
type Rec = {
  source_id: string;
  person_id: string;
  person_name: string;
  owed_cents: number;
  received_cents: number;
};
type Person = { id: string; name: string; archived: boolean };
type Account = { id: string; name: string; archived: boolean };
type TType = { id: string; name: string; effect: 1 | -1; archived: boolean };
type Cat = { id: string; name: string; type_id: string; archived: boolean };

const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;

export default function Compartilhadas() {
  const t = useTheme();
  const [month, setMonth] = useState(monthStartISO(todayISO()));
  const [bills, setBills] = useState<Bill[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [recs, setRecs] = useState<Rec[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [types, setTypes] = useState<TType[]>([]);
  const [cats, setCats] = useState<Cat[]>([]);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<SheetState>(null);

  // conta compartilhada: null (fechado) | "new" | id em edição
  const [bMode, setBMode] = useState<string | null>(null);
  const [bName, setBName] = useState("");
  const [bType, setBType] = useState("");
  const [bCat, setBCat] = useState<string | null>(null);
  const [bAcc, setBAcc] = useState<string | null>(null);

  // cobrança do mês: null (fechado) | { billId, id (null = nova) }
  const [iForm, setIForm] = useState<{
    billId: string;
    id: string | null;
  } | null>(null);
  const [iDue, setIDue] = useState("");
  const [iTotal, setITotal] = useState("");
  const [iPeople, setIPeople] = useState<string[]>([]);
  const [iSplit, setISplit] = useState<"equal" | "custom">("equal");
  const [iInclude, setIInclude] = useState(true);
  const [iAmts, setIAmts] = useState<Record<string, string>>({});
  const [iRepeat, setIRepeat] = useState("1");

  // recebimento
  const [rec, setRec] = useState<{
    itemId: string;
    personId: string;
    name: string;
  } | null>(null);
  const [rAcc, setRAcc] = useState("");
  const [rAmount, setRAmount] = useState("");
  const [rDate, setRDate] = useState(formatDateBR(todayISO()));
  const [rDesc, setRDesc] = useState("");

  const load = useCallback(async () => {
    const next = nextMonthStart(month);
    const [bl, it, rc, pe, ac, tp, ct] = await Promise.all([
      supabase
        .from("shared_bills")
        .select("id,name,type_id,category_id,account_id,archived")
        .order("archived")
        .order("name"),
      supabase
        .from("shared_bill_items")
        .select("id,bill_id,due_date,total_cents")
        .gte("due_date", month)
        .lt("due_date", next)
        .order("due_date"),
      supabase
        .from("third_party_receivables")
        .select("source_id,person_id,person_name,owed_cents,received_cents")
        .eq("source", "shared")
        .eq("due_month", month)
        .order("person_name"),
      supabase.from("people").select("id,name,archived").order("name"),
      supabase.from("accounts").select("id,name,archived").order("name"),
      supabase
        .from("transaction_types")
        .select("id,name,effect,archived")
        .order("name"),
      supabase
        .from("categories")
        .select("id,name,type_id,archived")
        .order("name"),
    ]);
    const err =
      bl.error ??
      it.error ??
      rc.error ??
      pe.error ??
      ac.error ??
      tp.error ??
      ct.error;
    if (err) return setError(friendlyError(err));
    setBills(bl.data as Bill[]);
    setItems(it.data as Item[]);
    setRecs(rc.data as Rec[]);
    setPeople(pe.data as Person[]);
    setAccounts(ac.data as Account[]);
    setTypes(tp.data as TType[]);
    setCats(ct.data as Cat[]);
  }, [month]);

  useEffect(() => {
    load();
  }, [load]);

  const expenseTypes = useMemo(
    () => types.filter((x) => x.effect === -1 && !x.archived),
    [types],
  );
  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.archived),
    [accounts],
  );
  const billMap = useMemo(() => new Map(bills.map((b) => [b.id, b])), [bills]);
  const personMap = useMemo(
    () => new Map(people.map((p) => [p.id, p.name])),
    [people],
  );
  const typeMap = useMemo(
    () => new Map(types.map((x) => [x.id, x.name])),
    [types],
  );

  useEffect(() => {
    if (!bType && expenseTypes.length) setBType(expenseTypes[0].id);
  }, [bType, expenseTypes]);

  const sums = useMemo(() => {
    const total = items.reduce((s, i) => s + i.total_cents, 0);
    const others = recs.reduce((s, r) => s + r.owed_cents, 0);
    const got = recs.reduce((s, r) => s + r.received_cents, 0);
    return { total, others, mine: total - others, got };
  }, [items, recs]);

  function status(owed: number, got: number, due: string) {
    if (got === 0)
      return due < todayISO()
        ? { text: "Atrasada", color: t.error }
        : { text: "A receber", color: t.textMuted };
    if (got < owed) return { text: "Recebido em parte", color: t.primary };
    if (got === owed) return { text: "Recebido", color: t.success };
    return { text: "Recebido a maior", color: t.error };
  }

  // ---------- conta compartilhada ----------
  function resetBill() {
    setBMode(null);
    setBName("");
    setBCat(null);
    setBAcc(null);
    setError("");
  }

  function editBill(b: Bill) {
    setIForm(null);
    setBMode(b.id);
    setBName(b.name);
    setBType(b.type_id);
    setBCat(b.category_id);
    setBAcc(b.account_id);
    setError("");
  }

  async function saveBill() {
    setError("");
    if (!bName.trim())
      return setError("Informe o nome da conta (ex.: Telefone).");
    if (!bType)
      return setError(
        "Cadastre antes um tipo de despesa em Cadastros → Tipos.",
      );
    const payload = {
      name: bName.trim(),
      type_id: bType,
      category_id: bCat,
      account_id: bAcc,
    };
    const { error } =
      bMode === "new"
        ? await supabase.from("shared_bills").insert(payload)
        : await supabase.from("shared_bills").update(payload).eq("id", bMode!);
    if (error) return setError(friendlyError(error));
    resetBill();
    load();
  }

  async function toggleBill(b: Bill) {
    const { error } = await supabase
      .from("shared_bills")
      .update({ archived: !b.archived })
      .eq("id", b.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  async function removeBill(b: Bill) {
    if (!(await confirmAction(`Excluir a conta "${b.name}"?`))) return;
    const { error } = await supabase
      .from("shared_bills")
      .delete()
      .eq("id", b.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  // ---------- cobrança ----------
  function resetItem() {
    setIForm(null);
    setITotal("");
    setIPeople([]);
    setIAmts({});
    setISplit("equal");
    setIInclude(true);
    setIRepeat("1");
    setError("");
  }

  async function openNewItem(b: Bill) {
    resetItem();
    setBMode(null);
    setIDue(formatDateBR(defaultDateFor(month)));
    // repete as pessoas da última cobrança desta conta
    const last = await supabase
      .from("shared_bill_items")
      .select("id")
      .eq("bill_id", b.id)
      .order("due_date", { ascending: false })
      .limit(1);
    if (!last.error && last.data && last.data.length > 0) {
      const sh = await supabase
        .from("shared_bill_item_shares")
        .select("person_id")
        .eq("item_id", last.data[0].id);
      if (!sh.error && sh.data)
        setIPeople(sh.data.map((x: { person_id: string }) => x.person_id));
    }
    setIForm({ billId: b.id, id: null });
  }

  function editItem(it: Item) {
    const rows = recs.filter((r) => r.source_id === it.id);
    setBMode(null);
    setIDue(formatDateBR(it.due_date));
    setITotal(centsToInput(it.total_cents));
    setIPeople(rows.map((r) => r.person_id));
    setIAmts(
      Object.fromEntries(
        rows.map((r) => [r.person_id, centsToInput(r.owed_cents)]),
      ),
    );
    setISplit("custom");
    setIInclude(true);
    setIRepeat("1");
    setError("");
    setIForm({ billId: it.bill_id, id: it.id });
  }

  function togglePerson(pid: string) {
    setIPeople((cur) =>
      cur.includes(pid) ? cur.filter((x) => x !== pid) : [...cur, pid],
    );
  }

  async function saveItem() {
    if (!iForm) return;
    setError("");
    const total = parseMoneyToCents(iTotal);
    if (total === null || total <= 0)
      return setError(
        "Informe um valor total maior que zero. Use o formato 1.234,56",
      );
    const iso = parseDateBR(iDue);
    if (!iso) return setError("Data inválida. Use DD/MM/AAAA.");
    let n = 1;
    if (iForm.id === null) {
      n = parseInt(iRepeat, 10);
      if (!Number.isInteger(n) || n < 1 || n > 120)
        return setError("A repetição deve ser de 1 a 120 meses.");
    }
    const built = buildSplit({
      total,
      people: iPeople,
      mode: iSplit,
      includeMe: iInclude,
      amounts: iAmts,
      nameOf: (id) => personMap.get(id) ?? "pessoa",
    });
    if (built.error) return setError(built.error);
    const { error } = await supabase.rpc("save_shared_item", {
      p_id: iForm.id,
      p_bill: iForm.billId,
      p_due: iso,
      p_total: total,
      p_shares: built.shares,
      p_repeat: n,
    });
    if (error) return setError(friendlyError(error));
    resetItem();
    if (monthStartISO(iso) !== month) setMonth(monthStartISO(iso));
    else load();
  }

  async function removeItem(it: Item) {
    const name = billMap.get(it.bill_id)?.name ?? "cobrança";
    const msg = `Excluir a cobrança de ${name} (${formatDateBR(it.due_date)})? O previsto dela no Planejamento também será excluído, e os lançamentos já feitos serão mantidos, só desvinculados.`;
    if (!(await confirmAction(msg))) return;
    const { error } = await supabase.rpc("delete_shared_item", { p_id: it.id });
    if (error) setError(friendlyError(error));
    else load();
  }

  // ---------- recebimento ----------
  function openReceipt(it: Item, r: Rec) {
    const bill = billMap.get(it.bill_id);
    resetItem();
    setBMode(null);
    setRAcc(activeAccounts[0]?.id ?? "");
    setRAmount(centsToInput(Math.max(r.owed_cents - r.received_cents, 0)));
    setRDate(formatDateBR(todayISO()));
    setRDesc(`${bill?.name ?? "Despesa"} ${monthLabel(month)}`);
    setRec({ itemId: it.id, personId: r.person_id, name: r.person_name });
  }

  async function saveReceipt() {
    if (!rec) return;
    setError("");
    if (!rAcc) return setError("Escolha a conta que recebeu.");
    const cents = parseMoneyToCents(rAmount);
    if (cents === null || cents <= 0)
      return setError(
        "Informe um valor maior que zero. Use o formato 1.234,56",
      );
    const iso = parseDateBR(rDate);
    if (!iso) return setError("Data inválida. Use DD/MM/AAAA.");
    const { error } = await supabase.from("person_receipts").insert({
      person_id: rec.personId,
      account_id: rAcc,
      amount_cents: cents,
      date: iso,
      description: rDesc.trim() || null,
      shared_item_id: rec.itemId,
    });
    if (error) return setError(friendlyError(error));
    setRec(null);
    load();
  }

  // ---------- formulários ----------
  const billForm = (
    <Card>
      <Title>
        {bMode === "new"
          ? "Nova conta compartilhada"
          : "Editar conta compartilhada"}
      </Title>
      <Field
        label="Nome"
        value={bName}
        onChangeText={setBName}
        placeholder="Ex.: Telefone"
      />
      <Muted>Tipo de despesa</Muted>
      {bMode === "new" ? (
        <View style={wrap}>
          {expenseTypes.map((x) => (
            <Chip
              key={x.id}
              label={x.name}
              selected={bType === x.id}
              onPress={() => {
                setBType(x.id);
                setBCat(null);
              }}
            />
          ))}
        </View>
      ) : (
        <Muted>
          {typeMap.get(bType) ?? ""} (o tipo não muda depois de criado)
        </Muted>
      )}
      <Muted>Categoria</Muted>
      <View style={wrap}>
        <Chip
          label="Sem categoria"
          selected={bCat === null}
          onPress={() => setBCat(null)}
        />
        {cats
          .filter((c) => c.type_id === bType && (!c.archived || c.id === bCat))
          .map((c) => (
            <Chip
              key={c.id}
              label={c.name}
              selected={bCat === c.id}
              onPress={() => setBCat(c.id)}
            />
          ))}
      </View>
      <Muted>Conta que costuma pagar (opcional)</Muted>
      <View style={wrap}>
        <Chip
          label="Nenhuma"
          selected={bAcc === null}
          onPress={() => setBAcc(null)}
        />
        {accounts
          .filter((a) => !a.archived || a.id === bAcc)
          .map((a) => (
            <Chip
              key={a.id}
              label={a.name}
              selected={bAcc === a.id}
              onPress={() => setBAcc(a.id)}
            />
          ))}
      </View>
      <ErrorText message={error} />
      <Btn label="Salvar" onPress={saveBill} />
      <Btn label="Cancelar" variant="outline" onPress={resetBill} />
    </Card>
  );

  const total = parseMoneyToCents(iTotal);
  const preview =
    iForm && iPeople.length > 0
      ? buildSplit({
          total,
          people: iPeople,
          mode: iSplit,
          includeMe: iInclude,
          amounts: iAmts,
          nameOf: (id) => personMap.get(id) ?? "pessoa",
        })
      : null;

  const itemForm = iForm ? (
    <Card>
      <Title>
        {iForm.id === null ? "Nova cobrança" : "Editar cobrança"} ·{" "}
        {billMap.get(iForm.billId)?.name ?? ""}
      </Title>
      <Field
        label="Vencimento (DD/MM/AAAA)"
        value={iDue}
        onChangeText={setIDue}
        keyboardType="numbers-and-punctuation"
      />
      <Field
        label="Valor total da conta (R$)"
        value={iTotal}
        onChangeText={setITotal}
        placeholder="0,00"
        keyboardType="numbers-and-punctuation"
      />
      <Muted>Dividir com (toque para marcar uma ou mais)</Muted>
      <View style={wrap}>
        {people
          .filter((p) => !p.archived || iPeople.includes(p.id))
          .map((p) => (
            <Chip
              key={p.id}
              label={p.name}
              selected={iPeople.includes(p.id)}
              onPress={() => togglePerson(p.id)}
            />
          ))}
      </View>
      {people.length === 0 ? (
        <Muted>Cadastre as pessoas em Cadastros → Pessoas.</Muted>
      ) : null}
      {iPeople.length === 0 ? (
        <Muted>Ninguém marcado: a conta é só sua.</Muted>
      ) : (
        <>
          <Muted>Como dividir</Muted>
          <View style={wrap}>
            <Chip
              label="Igualmente"
              selected={iSplit === "equal"}
              onPress={() => setISplit("equal")}
            />
            <Chip
              label="Valores separados"
              selected={iSplit === "custom"}
              onPress={() => setISplit("custom")}
            />
          </View>
          {iSplit === "equal" ? (
            <>
              <Muted>Você participa da divisão?</Muted>
              <View style={wrap}>
                <Chip
                  label="Sim, divido também"
                  selected={iInclude}
                  onPress={() => setIInclude(true)}
                />
                <Chip
                  label="Não, é só das pessoas"
                  selected={!iInclude}
                  onPress={() => setIInclude(false)}
                />
              </View>
            </>
          ) : (
            iPeople.map((pid) => (
              <Field
                key={pid}
                label={`Valor de ${personMap.get(pid) ?? "pessoa"} (R$)`}
                value={iAmts[pid] ?? ""}
                onChangeText={(v) => setIAmts((a) => ({ ...a, [pid]: v }))}
                keyboardType="numbers-and-punctuation"
                placeholder="0,00"
              />
            ))
          )}
          {preview && !preview.error ? (
            <View style={{ gap: 2 }}>
              {preview.shares.map((s) => (
                <Muted key={s.person_id}>
                  {personMap.get(s.person_id) ?? "Pessoa"}:{" "}
                  {formatCents(s.amount_cents)}
                </Muted>
              ))}
              <Muted>Sua parte: {formatCents(preview.own)}</Muted>
            </View>
          ) : preview?.error && total ? (
            <Text style={{ color: t.error }}>{preview.error}</Text>
          ) : null}
        </>
      )}
      {iForm.id === null ? (
        <Field
          label="Repetir por quantos meses? (1 = só este)"
          value={iRepeat}
          onChangeText={setIRepeat}
          keyboardType="number-pad"
        />
      ) : null}
      <Muted>
        Esta cobrança cria o previsto da despesa total no Planejamento. Ajustes
        de valor devem ser feitos aqui, para o rateio acompanhar.
      </Muted>
      <ErrorText message={error} />
      <Btn label="Salvar cobrança" onPress={saveItem} />
      <Btn label="Cancelar" variant="outline" onPress={resetItem} />
    </Card>
  ) : null;

  const recForm = rec ? (
    <View
      style={{
        gap: 12,
        borderTopWidth: 1,
        borderTopColor: t.border,
        paddingTop: 12,
      }}
    >
      <Title>Receber de {rec.name}</Title>
      <Muted>Conta que recebeu</Muted>
      {activeAccounts.length === 0 ? (
        <Muted>Cadastre uma conta primeiro.</Muted>
      ) : (
        <View style={wrap}>
          {activeAccounts.map((a) => (
            <Chip
              key={a.id}
              label={a.name}
              selected={rAcc === a.id}
              onPress={() => setRAcc(a.id)}
            />
          ))}
        </View>
      )}
      <Field
        label="Valor (R$)"
        value={rAmount}
        onChangeText={setRAmount}
        keyboardType="numbers-and-punctuation"
      />
      <Field
        label="Data (DD/MM/AAAA)"
        value={rDate}
        onChangeText={setRDate}
        keyboardType="numbers-and-punctuation"
      />
      <Field
        label="Descrição (opcional)"
        value={rDesc}
        onChangeText={setRDesc}
      />
      <Muted>
        Recebimento não é receita: a despesa já foi contada inteira no seu
        previsto.
      </Muted>
      <ErrorText message={error} />
      <Btn
        label="Salvar recebimento"
        onPress={saveReceipt}
        disabled={activeAccounts.length === 0}
      />
      <Btn
        label="Cancelar"
        variant="outline"
        onPress={() => {
          setRec(null);
          setError("");
        }}
      />
    </View>
  ) : null;

  const noFormOpen = bMode === null && iForm === null && rec === null;

  return (
    <Screen>
      <MonthNav month={month} onChange={setMonth} />

      <Card>
        <Title>Resumo do mês</Title>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: t.textMuted }}>Total das contas</Text>
          <Text style={{ color: t.text, fontWeight: "600" }}>
            {formatCents(sums.total)}
          </Text>
        </View>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: t.textMuted }}>Parte de terceiros</Text>
          <Text style={{ color: t.text, fontWeight: "600" }}>
            {formatCents(sums.others)}
          </Text>
        </View>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: t.textMuted }}>Já recebido</Text>
          <Text style={{ color: t.success, fontWeight: "600" }}>
            {formatCents(sums.got)}
          </Text>
        </View>
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            borderTopWidth: 1,
            borderTopColor: t.border,
            paddingTop: 8,
          }}
        >
          <Text style={{ color: t.text, fontWeight: "700" }}>Sua parte</Text>
          <Text style={{ color: t.text, fontWeight: "700" }}>
            {formatCents(sums.mine)}
          </Text>
        </View>
      </Card>

      {iForm && iForm.id === null ? itemForm : null}
      {bMode !== null ? (
        billForm
      ) : (
        <Btn
          label="+ Nova conta compartilhada"
          variant="outline"
          onPress={() => {
            resetItem();
            setRec(null);
            setBName("");
            setBMode("new");
          }}
        />
      )}
      {noFormOpen ? <ErrorText message={error} /> : null}

      <Card>
        <Title>Contas compartilhadas</Title>
        <Muted>
          Toque numa conta para lançar a cobrança do mês, editar, arquivar ou
          excluir.
        </Muted>
        {bills.length === 0 ? (
          <Muted>Nenhuma conta compartilhada ainda.</Muted>
        ) : null}
        {bills.map((b) => (
          <TapRow
            key={b.id}
            onPress={() =>
              setSheet({
                title: b.name,
                subtitle: `${typeMap.get(b.type_id) ?? ""}${b.archived ? " · arquivada" : ""}`,
                actions: [
                  ...(b.archived
                    ? []
                    : [
                        {
                          label: "Lançar cobrança",
                          icon: "add-circle-outline" as const,
                          onPress: () => openNewItem(b),
                        },
                      ]),
                  {
                    label: "Editar",
                    icon: "create-outline",
                    onPress: () => editBill(b),
                  },
                  {
                    label: b.archived ? "Reativar" : "Arquivar",
                    icon: b.archived ? "arrow-undo-outline" : "archive-outline",
                    onPress: () => toggleBill(b),
                  },
                  {
                    label: "Excluir",
                    icon: "trash-outline",
                    danger: true,
                    onPress: () => removeBill(b),
                  },
                ],
              })
            }
          >
            <Text
              style={{
                color: b.archived ? t.textMuted : t.text,
                fontWeight: "700",
                fontSize: 16,
              }}
            >
              {b.name}
              {b.archived ? " (arquivada)" : ""}
            </Text>
          </TapRow>
        ))}
      </Card>

      {items.length === 0 ? <Muted>Nenhuma cobrança neste mês.</Muted> : null}

      {items.map((it) => {
        if (iForm?.id === it.id) return <View key={it.id}>{itemForm}</View>;
        const bill = billMap.get(it.bill_id);
        const rows = recs.filter((r) => r.source_id === it.id);
        const others = rows.reduce((s, r) => s + r.owed_cents, 0);
        return (
          <Card key={it.id}>
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                setSheet({
                  title: bill?.name ?? "Cobrança",
                  subtitle: `Vence ${formatDateBR(it.due_date)} · sua parte ${formatCents(it.total_cents - others)}`,
                  amount: formatCents(it.total_cents),
                  actions: [
                    {
                      label: "Editar valor e rateio",
                      icon: "create-outline",
                      onPress: () => editItem(it),
                    },
                    {
                      label: "Excluir cobrança",
                      icon: "trash-outline",
                      danger: true,
                      onPress: () => removeItem(it),
                    },
                  ],
                })
              }
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={{ color: t.text, fontWeight: "700", fontSize: 16 }}
                >
                  {bill?.name ?? "Cobrança"}
                </Text>
                <Muted>
                  Vence {formatDateBR(it.due_date)} · sua parte{" "}
                  {formatCents(it.total_cents - others)}
                </Muted>
              </View>
              <Text style={{ color: t.text, fontWeight: "700" }}>
                {formatCents(it.total_cents)}
              </Text>
            </Pressable>

            {rows.length === 0 ? (
              <Muted>Sem divisão: a conta é só sua.</Muted>
            ) : null}
            {rows.map((r) => {
              const st = status(r.owed_cents, r.received_cents, it.due_date);
              const rest = r.owed_cents - r.received_cents;
              return (
                <View
                  key={r.person_id}
                  style={{
                    gap: 6,
                    borderTopWidth: 1,
                    borderTopColor: t.border,
                    paddingTop: 8,
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      gap: 12,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: t.text, fontWeight: "600" }}>
                        {r.person_name}
                      </Text>
                      <Text
                        style={{
                          color: st.color,
                          fontSize: 13,
                          fontWeight: "600",
                        }}
                      >
                        {st.text}
                        {r.received_cents > 0
                          ? ` · recebido ${formatCents(r.received_cents)}`
                          : ""}
                      </Text>
                    </View>
                    <Text style={{ color: t.text, fontWeight: "600" }}>
                      {formatCents(r.owed_cents)}
                    </Text>
                  </View>
                  {rest > 0 &&
                  !(
                    rec &&
                    rec.itemId === it.id &&
                    rec.personId === r.person_id
                  ) ? (
                    <View style={wrap}>
                      <Btn
                        small
                        label={`Receber ${formatCents(rest)}`}
                        onPress={() => openReceipt(it, r)}
                      />
                    </View>
                  ) : null}
                  {rec && rec.itemId === it.id && rec.personId === r.person_id
                    ? recForm
                    : null}
                </View>
              );
            })}
          </Card>
        );
      })}

      <ActionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </Screen>
  );
}
