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
  formatDateBR,
  friendlyError,
  monthLabel,
  monthStartISO,
  parseDateBR,
  parseMoneyToCents,
  todayISO,
} from "@/utils";
import { Ionicons } from "@expo/vector-icons";
import { Href, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { supabase } from "../../../../lib/supabase";

type Person = {
  id: string;
  name: string;
  email: string | null;
  archived: boolean;
};
type Bal = {
  owed_due_cents: number;
  owed_future_cents: number;
  received_cents: number;
};
type PInv = {
  card_id: string;
  card_name: string;
  due_month: string;
  due_date: string;
  owed_cents: number;
  received_cents: number;
};
type Rc = {
  id: string;
  account_id: string;
  amount_cents: number;
  date: string;
  description: string | null;
  card_id: string | null;
  invoice_month: string | null;
};
type Account = { id: string; name: string; archived: boolean };
type Sh = {
  purchase_id: string;
  card_id: string;
  number: number;
  due_month: string;
  amount_cents: number;
};
type InstRow = {
  purchase_id: string;
  number: number;
  description: string;
  purchase_date: string;
  installments: number;
  amount_cents: number;
};
type Filter = "open" | "all";

const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;
const keyOf = (cardId: string, month: string) => `${cardId}|${month}`;

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export default function PessoaReceber() {
  const t = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [loaded, setLoaded] = useState(false);
  const [person, setPerson] = useState<Person | null>(null);
  const [bal, setBal] = useState<Bal | null>(null);
  const [invs, setInvs] = useState<PInv[]>([]);
  const [rcs, setRcs] = useState<Rc[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [shares, setShares] = useState<Sh[]>([]);
  const [instRows, setInstRows] = useState<InstRow[]>([]);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<SheetState>(null);
  const [filter, setFilter] = useState<Filter>("open");
  const [openMonth, setOpenMonth] = useState<Record<string, boolean>>({});
  const [openCard, setOpenCard] = useState<Record<string, boolean>>({});

  // mode: null (fechado) | "new" | id do recebimento em edição
  // formAt: null (formulário no topo) | chave "cartão|mês" (formulário dentro do cartão)
  const [mode, setMode] = useState<string | null>(null);
  const [formAt, setFormAt] = useState<string | null>(null);
  const [rAcc, setRAcc] = useState("");
  const [rAmount, setRAmount] = useState("");
  const [rDate, setRDate] = useState(formatDateBR(todayISO()));
  const [rDesc, setRDesc] = useState("");
  const [rInv, setRInv] = useState<string | null>(null);

  useEffect(() => {
    setLoaded(false);
    setMode(null);
    setFormAt(null);
    setSheet(null);
    setOpenMonth({});
    setOpenCard({});
    setError("");
  }, [id]);

  const load = useCallback(async () => {
    const [pe, pb, pi, rc, ac, sh] = await Promise.all([
      supabase
        .from("people")
        .select("id,name,email,archived")
        .eq("id", id)
        .maybeSingle(),
      supabase
        .from("person_balances")
        .select("owed_due_cents,owed_future_cents,received_cents")
        .eq("person_id", id)
        .maybeSingle(),
      supabase
        .from("card_person_invoices")
        .select(
          "card_id,card_name,due_month,due_date,owed_cents,received_cents",
        )
        .eq("person_id", id)
        .order("due_month")
        .order("card_name"),
      supabase
        .from("person_receipts")
        .select(
          "id,account_id,amount_cents,date,description,card_id,invoice_month",
        )
        .eq("person_id", id)
        .order("date", { ascending: false })
        .order("created_at", { ascending: false }),
      supabase.from("accounts").select("id,name,archived").order("name"),
      supabase
        .from("card_installment_shares")
        .select("purchase_id,card_id,number,due_month,amount_cents")
        .eq("person_id", id)
        .order("due_month"),
    ]);
    const err =
      pe.error ?? pb.error ?? pi.error ?? rc.error ?? ac.error ?? sh.error;
    if (err) {
      setError(friendlyError(err));
      setLoaded(true);
      return;
    }

    // descrição e data das compras que aparecem nas parcelas dela
    const shareList = sh.data as Sh[];
    const ids = [...new Set(shareList.map((s) => s.purchase_id))];
    const rows: InstRow[] = [];
    for (const part of chunk(ids, 60)) {
      const r = await supabase
        .from("card_installments")
        .select(
          "purchase_id,number,description,purchase_date,installments,amount_cents",
        )
        .in("purchase_id", part);
      if (r.error) {
        setError(friendlyError(r.error));
        setLoaded(true);
        return;
      }
      rows.push(...(r.data as InstRow[]));
    }

    setPerson(pe.data as Person | null);
    setBal(pb.data as Bal | null);
    setInvs(pi.data as PInv[]);
    setRcs(rc.data as Rc[]);
    setAccounts(ac.data as Account[]);
    setShares(shareList);
    setInstRows(rows);
    setLoaded(true);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const curMonth = monthStartISO(todayISO());
  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.archived),
    [accounts],
  );
  const accMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a.name])),
    [accounts],
  );
  const invMap = useMemo(
    () => new Map(invs.map((i) => [keyOf(i.card_id, i.due_month), i])),
    [invs],
  );
  const instMap = useMemo(
    () => new Map(instRows.map((r) => [`${r.purchase_id}-${r.number}`, r])),
    [instRows],
  );

  // faturas exibidas conforme o filtro
  const shownInvs = useMemo(
    () =>
      filter === "all"
        ? invs
        : invs.filter(
            (i) => i.due_month >= curMonth || i.owed_cents !== i.received_cents,
          ),
    [invs, filter, curMonth],
  );

  // agrupa por mês de vencimento
  const months = useMemo(() => {
    const map = new Map<string, PInv[]>();
    for (const i of shownInvs) {
      const list = map.get(i.due_month) ?? [];
      list.push(i);
      map.set(i.due_month, list);
    }
    return [...map.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([month, list]) => ({
        month,
        list,
        owed: list.reduce((s, x) => s + x.owed_cents, 0),
        received: list.reduce((s, x) => s + x.received_cents, 0),
        lastDue: list.reduce(
          (d, x) => (x.due_date > d ? x.due_date : d),
          list[0].due_date,
        ),
      }));
  }, [shownInvs]);

  const defaultMonth = (months.find((m) => m.owed > m.received) ?? months[0])
    ?.month;

  const options = useMemo(
    () =>
      invs.filter(
        (i) =>
          i.owed_cents > i.received_cents ||
          keyOf(i.card_id, i.due_month) === rInv,
      ),
    [invs, rInv],
  );

  function statusOf(owed: number, received: number, due: string) {
    if (received === 0)
      return due < todayISO()
        ? { text: "Atrasada", color: t.error }
        : { text: "A receber", color: t.textMuted };
    if (received < owed) return { text: "Recebido em parte", color: t.primary };
    if (received === owed) return { text: "Recebido", color: t.success };
    return { text: "Recebido a maior", color: t.error };
  }

  // ---------- formulário ----------
  function resetForm() {
    setMode(null);
    setFormAt(null);
    setRAmount("");
    setRDesc("");
    setRInv(null);
    setRDate(formatDateBR(todayISO()));
    setError("");
  }

  function openNew() {
    resetForm();
    setRAcc(activeAccounts[0]?.id ?? "");
    setMode("new");
  }

  // abre o formulário dentro do cartão, já com a fatura escolhida
  function openNewFor(i: PInv) {
    resetForm();
    const k = keyOf(i.card_id, i.due_month);
    const rest = i.owed_cents - i.received_cents;
    setRAcc(activeAccounts[0]?.id ?? "");
    setRInv(k);
    setRAmount(rest > 0 ? centsToInput(rest) : "");
    setRDesc(`Fatura ${i.card_name} ${monthLabel(i.due_month)}`);
    setFormAt(k);
    setMode("new");
  }

  function edit(r: Rc) {
    setFormAt(null);
    setMode(r.id);
    setRAcc(r.account_id);
    setRAmount(centsToInput(r.amount_cents));
    setRDate(formatDateBR(r.date));
    setRDesc(r.description ?? "");
    setRInv(
      r.card_id && r.invoice_month ? keyOf(r.card_id, r.invoice_month) : null,
    );
    setError("");
  }

  function pickInv(i: PInv) {
    const k = keyOf(i.card_id, i.due_month);
    if (rInv === k) return setRInv(null);
    setRInv(k);
    const rest = i.owed_cents - i.received_cents;
    if (!rAmount.trim() && rest > 0) setRAmount(centsToInput(rest));
    if (!rDesc.trim())
      setRDesc(`Fatura ${i.card_name} ${monthLabel(i.due_month)}`);
  }

  async function save() {
    setError("");
    if (!rAcc) return setError("Escolha a conta que recebeu.");
    const cents = parseMoneyToCents(rAmount);
    if (cents === null || cents <= 0)
      return setError(
        "Informe um valor maior que zero. Use o formato 1.234,56",
      );
    const iso = parseDateBR(rDate);
    if (!iso) return setError("Data inválida. Use DD/MM/AAAA.");
    const [cardId, invMonth] = rInv ? rInv.split("|") : [null, null];
    const payload = {
      person_id: id,
      account_id: rAcc,
      amount_cents: cents,
      date: iso,
      description: rDesc.trim() || null,
      card_id: cardId,
      invoice_month: invMonth,
    };
    const { error } =
      mode === "new"
        ? await supabase.from("person_receipts").insert(payload)
        : await supabase
            .from("person_receipts")
            .update(payload)
            .eq("id", mode!);
    if (error) return setError(friendlyError(error));
    resetForm();
    load();
  }

  async function remove(r: Rc) {
    if (
      !(await confirmAction(
        `Excluir o recebimento de ${formatCents(r.amount_cents)}?`,
      ))
    )
      return;
    const { error } = await supabase
      .from("person_receipts")
      .delete()
      .eq("id", r.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  if (!loaded) {
    return (
      <Screen>
        <Muted>Carregando...</Muted>
      </Screen>
    );
  }
  if (!person) {
    return (
      <Screen>
        <Muted>{error || "Pessoa não encontrada."}</Muted>
      </Screen>
    );
  }

  const dueNow = (bal?.owed_due_cents ?? 0) - (bal?.received_cents ?? 0);

  const form = (
    <Card>
      <Title>
        {mode === "new" ? `Receber de ${person.name}` : "Editar recebimento"}
      </Title>

      <Muted>Conta que recebeu</Muted>
      {activeAccounts.length === 0 ? (
        <Muted>Cadastre uma conta primeiro.</Muted>
      ) : (
        <View style={wrap}>
          {accounts
            .filter((a) => !a.archived || a.id === rAcc)
            .map((a) => (
              <Chip
                key={a.id}
                label={a.name}
                selected={rAcc === a.id}
                onPress={() => setRAcc(a.id)}
              />
            ))}
        </View>
      )}

      <Muted>Refere-se a qual fatura? (opcional)</Muted>
      {options.length === 0 ? (
        <Muted>Nenhuma fatura pendente desta pessoa.</Muted>
      ) : (
        <View style={wrap}>
          {options.map((i) => {
            const k = keyOf(i.card_id, i.due_month);
            return (
              <Chip
                key={k}
                label={`${i.card_name} · ${monthLabel(i.due_month)} · falta ${formatCents(
                  Math.max(i.owed_cents - i.received_cents, 0),
                )}`}
                selected={rInv === k}
                onPress={() => pickInv(i)}
              />
            );
          })}
        </View>
      )}

      <Field
        label="Valor (R$)"
        value={rAmount}
        onChangeText={setRAmount}
        placeholder="0,00"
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
        placeholder="Ex.: Pix da fatura"
      />
      <Muted>
        Recebimento não é receita: o dinheiro entra na conta, mas a despesa já
        foi contada na fatura.
      </Muted>

      <ErrorText message={error} />
      <Btn
        label="Salvar"
        onPress={save}
        disabled={activeAccounts.length === 0}
      />
      <Btn label="Cancelar" variant="outline" onPress={resetForm} />
    </Card>
  );

  return (
    <Screen>
      <Card>
        <Title>
          {person.name}
          {person.archived ? " (arquivada)" : ""}
        </Title>
        {person.email ? <Muted>{person.email}</Muted> : null}
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: t.textMuted }}>Vencido até este mês</Text>
          <Text style={{ color: t.text, fontWeight: "600" }}>
            {formatCents(bal?.owed_due_cents ?? 0)}
          </Text>
        </View>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: t.textMuted }}>Já recebido</Text>
          <Text style={{ color: t.success, fontWeight: "600" }}>
            {formatCents(bal?.received_cents ?? 0)}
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
          <Text style={{ color: t.text, fontWeight: "700" }}>
            Para receber agora
          </Text>
          <Text
            style={{
              color: dueNow > 0 ? t.text : t.success,
              fontWeight: "700",
            }}
          >
            {formatCents(dueNow)}
          </Text>
        </View>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: t.textMuted }}>Faturas futuras</Text>
          <Text style={{ color: t.text, fontWeight: "600" }}>
            {formatCents(bal?.owed_future_cents ?? 0)}
          </Text>
        </View>
        <Muted>Valor negativo em "agora" significa pagamento adiantado.</Muted>
      </Card>

      {mode === "new" && formAt === null ? (
        form
      ) : (
        <Btn label="+ Registrar recebimento" onPress={openNew} />
      )}
      {mode === null || (mode === "new" && formAt === null) ? null : null}
      {mode === null ? <ErrorText message={error} /> : null}

      <View style={wrap}>
        <Chip
          label="Pendentes e futuros"
          selected={filter === "open"}
          onPress={() => setFilter("open")}
        />
        <Chip
          label="Todos"
          selected={filter === "all"}
          onPress={() => setFilter("all")}
        />
      </View>

      <Card>
        <Title>Demonstrativo por mês</Title>
        <Muted>
          Cada mês é o vencimento da fatura. Toque no mês para ver os cartões e,
          no cartão, as compras dela.
        </Muted>
        {months.length === 0 ? (
          <Muted>Nenhuma fatura neste filtro.</Muted>
        ) : null}
      </Card>

      {months.map((m) => {
        const isOpen = openMonth[m.month] ?? m.month === defaultMonth;
        const st = statusOf(m.owed, m.received, m.lastDue);
        const rest = m.owed - m.received;
        return (
          <Card key={m.month}>
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                setOpenMonth((o) => ({ ...o, [m.month]: !isOpen }))
              }
              style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={{ color: t.text, fontWeight: "700", fontSize: 16 }}
                >
                  {monthLabel(m.month)}
                </Text>
                <Muted>
                  {m.list.length} {m.list.length === 1 ? "cartão" : "cartões"} ·
                  recebido {formatCents(m.received)}
                  {rest > 0 ? ` · falta ${formatCents(rest)}` : ""}
                </Muted>
              </View>
              <View style={{ alignItems: "flex-end", gap: 2 }}>
                <Text style={{ color: t.text, fontWeight: "700" }}>
                  {formatCents(m.owed)}
                </Text>
                <Text
                  style={{ color: st.color, fontSize: 13, fontWeight: "600" }}
                >
                  {st.text}
                </Text>
              </View>
              <Ionicons
                name={isOpen ? "chevron-up" : "chevron-down"}
                size={18}
                color={t.textMuted}
              />
            </Pressable>

            {isOpen ? (
              <View style={{ gap: 10 }}>
                {m.list.map((i) => {
                  const k = keyOf(i.card_id, i.due_month);
                  const cardOpen = openCard[k] ?? false;
                  const cst = statusOf(
                    i.owed_cents,
                    i.received_cents,
                    i.due_date,
                  );
                  const crest = i.owed_cents - i.received_cents;
                  const purchases = shares
                    .filter(
                      (s) =>
                        s.card_id === i.card_id && s.due_month === i.due_month,
                    )
                    .sort((a, b) => {
                      const ra = instMap.get(`${a.purchase_id}-${a.number}`);
                      const rb = instMap.get(`${b.purchase_id}-${b.number}`);
                      return (ra?.purchase_date ?? "") <
                        (rb?.purchase_date ?? "")
                        ? -1
                        : 1;
                    });
                  const sum = purchases.reduce((s, x) => s + x.amount_cents, 0);
                  return (
                    <View
                      key={k}
                      style={{
                        gap: 8,
                        borderTopWidth: 1,
                        borderTopColor: t.border,
                        paddingTop: 10,
                      }}
                    >
                      <Pressable
                        accessibilityRole="button"
                        onPress={() =>
                          setOpenCard((o) => ({ ...o, [k]: !cardOpen }))
                        }
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 12,
                        }}
                      >
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={{ color: t.text, fontWeight: "700" }}>
                            {i.card_name}
                          </Text>
                          <Muted>
                            Vence {formatDateBR(i.due_date)} · recebido{" "}
                            {formatCents(i.received_cents)}
                            {crest > 0 ? ` · falta ${formatCents(crest)}` : ""}
                          </Muted>
                        </View>
                        <View style={{ alignItems: "flex-end", gap: 2 }}>
                          <Text style={{ color: t.text, fontWeight: "700" }}>
                            {formatCents(i.owed_cents)}
                          </Text>
                          <Text
                            style={{
                              color: cst.color,
                              fontSize: 13,
                              fontWeight: "600",
                            }}
                          >
                            {cst.text}
                          </Text>
                        </View>
                        <Ionicons
                          name={cardOpen ? "chevron-up" : "chevron-down"}
                          size={16}
                          color={t.textMuted}
                        />
                      </Pressable>

                      {cardOpen ? (
                        <View style={{ gap: 6, paddingLeft: 8 }}>
                          {purchases.length === 0 ? (
                            <Muted>Nenhuma compra dela nesta fatura.</Muted>
                          ) : null}
                          {purchases.map((s) => {
                            const r = instMap.get(
                              `${s.purchase_id}-${s.number}`,
                            );
                            const split =
                              r && r.amount_cents !== s.amount_cents;
                            return (
                              <View
                                key={`${s.purchase_id}-${s.number}`}
                                style={{
                                  flexDirection: "row",
                                  justifyContent: "space-between",
                                  gap: 12,
                                }}
                              >
                                <View style={{ flex: 1 }}>
                                  <Text style={{ color: t.text }}>
                                    {r
                                      ? `${formatDateBR(r.purchase_date).slice(0, 5)} · ${r.description}`
                                      : "Compra"}
                                  </Text>
                                  <Muted>
                                    Parcela {s.number}/{r?.installments ?? "?"}
                                    {split
                                      ? ` · parcela total ${formatCents(r!.amount_cents)} (rateada)`
                                      : ""}
                                  </Muted>
                                </View>
                                <Text
                                  style={{ color: t.text, fontWeight: "600" }}
                                >
                                  {formatCents(s.amount_cents)}
                                </Text>
                              </View>
                            );
                          })}
                          {purchases.length > 0 ? (
                            <View
                              style={{
                                flexDirection: "row",
                                justifyContent: "space-between",
                                borderTopWidth: 1,
                                borderTopColor: t.border,
                                paddingTop: 6,
                              }}
                            >
                              <Text
                                style={{ color: t.text, fontWeight: "700" }}
                              >
                                Total do cartão
                              </Text>
                              <Text
                                style={{ color: t.text, fontWeight: "700" }}
                              >
                                {formatCents(sum)}
                              </Text>
                            </View>
                          ) : null}
                          {sum !== i.owed_cents && purchases.length > 0 ? (
                            <Muted>
                              Atenção: a soma das compras difere do total da
                              fatura. Confira os valores.
                            </Muted>
                          ) : null}

                          {mode === "new" && formAt === k ? (
                            form
                          ) : (
                            <View style={wrap}>
                              {crest > 0 ? (
                                <Btn
                                  small
                                  label={`Receber ${formatCents(crest)}`}
                                  onPress={() => openNewFor(i)}
                                  disabled={activeAccounts.length === 0}
                                />
                              ) : null}
                              <Btn
                                small
                                variant="outline"
                                label="Abrir cartão"
                                onPress={() =>
                                  router.push(`/cartoes/${i.card_id}` as Href)
                                }
                              />
                            </View>
                          )}
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ) : null}
          </Card>
        );
      })}

      <Card>
        <Title>Recebimentos</Title>
        <Muted>Toque num recebimento para ver as opções.</Muted>
        {rcs.length === 0 ? (
          <Muted>Nenhum recebimento registrado.</Muted>
        ) : null}
        {rcs.map((r) => {
          if (mode === r.id) return <View key={r.id}>{form}</View>;
          const inv =
            r.card_id && r.invoice_month
              ? invMap.get(keyOf(r.card_id, r.invoice_month))
              : null;
          const sub = `${formatDateBR(r.date)} · ${accMap.get(r.account_id) ?? ""}${
            inv ? ` · ${inv.card_name} ${monthLabel(inv.due_month)}` : ""
          }`;
          return (
            <TapRow
              key={r.id}
              onPress={() =>
                setSheet({
                  title: r.description || "Recebimento",
                  subtitle: sub,
                  amount: `+ ${formatCents(r.amount_cents)}`,
                  actions: [
                    {
                      label: "Editar",
                      icon: "create-outline",
                      onPress: () => edit(r),
                    },
                    {
                      label: "Excluir",
                      icon: "trash-outline",
                      danger: true,
                      onPress: () => remove(r),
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
                  <Text style={{ color: t.text, fontWeight: "600" }}>
                    {r.description || "Recebimento"}
                  </Text>
                  <Muted>{sub}</Muted>
                </View>
                <Text style={{ color: t.success, fontWeight: "700" }}>
                  + {formatCents(r.amount_cents)}
                </Text>
              </View>
            </TapRow>
          );
        })}
      </Card>

      <ActionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </Screen>
  );
}
