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

type Source = "card" | "shared" | "loan";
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
  payable_due_cents: number;
  payable_future_cents: number;
  paid_cents: number;
};
type Rec = {
  source: Source;
  source_id: string;
  ref_id: string;
  title: string;
  due_date: string;
  due_month: string;
  owed_cents: number;
  received_cents: number;
};
type Pay = {
  loan_id: string;
  installment_id: string;
  title: string;
  due_date: string;
  due_month: string;
  owed_cents: number;
  paid_cents: number;
};
type Rc = {
  id: string;
  account_id: string;
  amount_cents: number;
  date: string;
  description: string | null;
  card_id: string | null;
  invoice_month: string | null;
  shared_item_id: string | null;
  loan_installment_id: string | null;
};
type Pm = {
  id: string;
  account_id: string;
  amount_cents: number;
  date: string;
  description: string | null;
  loan_installment_id: string | null;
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
const SOURCE_LABEL: Record<Source, string> = {
  card: "Cartão",
  shared: "Despesa compartilhada",
  loan: "Empréstimo",
};

// chave única de cada linha de "a receber"
const keyOfRec = (r: Rec) =>
  r.source === "card"
    ? `card|${r.source_id}|${r.due_month}`
    : `${r.source}|${r.source_id}`;

const keyOfReceipt = (r: Rc): string | null => {
  if (r.card_id && r.invoice_month)
    return `card|${r.card_id}|${r.invoice_month}`;
  if (r.shared_item_id) return `shared|${r.shared_item_id}`;
  if (r.loan_installment_id) return `loan|${r.loan_installment_id}`;
  return null;
};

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
  const [recs, setRecs] = useState<Rec[]>([]);
  const [pays, setPays] = useState<Pay[]>([]);
  const [rcs, setRcs] = useState<Rc[]>([]);
  const [pms, setPms] = useState<Pm[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [shares, setShares] = useState<Sh[]>([]);
  const [instRows, setInstRows] = useState<InstRow[]>([]);
  const [sharedTotals, setSharedTotals] = useState<Record<string, number>>({});
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<SheetState>(null);
  const [filter, setFilter] = useState<Filter>("open");
  const [openMonth, setOpenMonth] = useState<Record<string, boolean>>({});
  const [openRow, setOpenRow] = useState<Record<string, boolean>>({});

  // recebimento. mode: null | "new" | id em edição. formAt: null (topo) | chave da linha
  const [mode, setMode] = useState<string | null>(null);
  const [formAt, setFormAt] = useState<string | null>(null);
  const [rAcc, setRAcc] = useState("");
  const [rAmount, setRAmount] = useState("");
  const [rDate, setRDate] = useState(formatDateBR(todayISO()));
  const [rDesc, setRDesc] = useState("");
  const [rLink, setRLink] = useState<string | null>(null);
  // lista de itens do formulário: recolhida por padrão, só mês atual e vencidos
  const [pickOpen, setPickOpen] = useState(false);
  const [pickFuture, setPickFuture] = useState(false);

  // pagamento (empréstimo que você pegou)
  const [payFor, setPayFor] = useState<Pay | null>(null);
  const [xAcc, setXAcc] = useState("");
  const [xAmount, setXAmount] = useState("");
  const [xDate, setXDate] = useState(formatDateBR(todayISO()));
  const [xDesc, setXDesc] = useState("");

  // recebimento total do mês
  const [totMonth, setTotMonth] = useState<string | null>(null);
  const [tAcc, setTAcc] = useState("");
  const [tDate, setTDate] = useState(formatDateBR(todayISO()));

  useEffect(() => {
    setLoaded(false);
    setMode(null);
    setFormAt(null);
    setPayFor(null);
    setTotMonth(null);
    setPickOpen(false);
    setPickFuture(false);
    setSheet(null);
    setOpenMonth({});
    setOpenRow({});
    setError("");
  }, [id]);

  const load = useCallback(async () => {
    const [pe, pb, rv, pv, rc, pm, ac, sh] = await Promise.all([
      supabase
        .from("people")
        .select("id,name,email,archived")
        .eq("id", id)
        .maybeSingle(),
      supabase
        .from("person_balances")
        .select(
          "owed_due_cents,owed_future_cents,received_cents,payable_due_cents,payable_future_cents,paid_cents",
        )
        .eq("person_id", id)
        .maybeSingle(),
      supabase
        .from("third_party_receivables")
        .select(
          "source,source_id,ref_id,title,due_date,due_month,owed_cents,received_cents",
        )
        .eq("person_id", id)
        .order("due_month")
        .order("due_date"),
      supabase
        .from("third_party_payables")
        .select(
          "loan_id,installment_id,title,due_date,due_month,owed_cents,paid_cents",
        )
        .eq("person_id", id)
        .order("due_date"),
      supabase
        .from("person_receipts")
        .select(
          "id,account_id,amount_cents,date,description,card_id,invoice_month,shared_item_id,loan_installment_id",
        )
        .eq("person_id", id)
        .order("date", { ascending: false })
        .order("created_at", { ascending: false }),
      supabase
        .from("person_payments")
        .select(
          "id,account_id,amount_cents,date,description,loan_installment_id",
        )
        .eq("person_id", id)
        .order("date", { ascending: false }),
      supabase.from("accounts").select("id,name,archived").order("name"),
      supabase
        .from("card_installment_shares")
        .select("purchase_id,card_id,number,due_month,amount_cents")
        .eq("person_id", id)
        .order("due_month"),
    ]);
    const err =
      pe.error ??
      pb.error ??
      rv.error ??
      pv.error ??
      rc.error ??
      pm.error ??
      ac.error ??
      sh.error;
    if (err) {
      setError(friendlyError(err));
      setLoaded(true);
      return;
    }

    // descrição e data das compras do cartão
    const shareList = sh.data as Sh[];
    const purchaseIds = [...new Set(shareList.map((s) => s.purchase_id))];
    const rows: InstRow[] = [];
    for (const part of chunk(purchaseIds, 60)) {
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

    // total da conta nas cobranças compartilhadas
    const recList = rv.data as Rec[];
    const sharedIds = recList
      .filter((r) => r.source === "shared")
      .map((r) => r.source_id);
    const totals: Record<string, number> = {};
    for (const part of chunk(sharedIds, 60)) {
      const r = await supabase
        .from("shared_bill_items")
        .select("id,total_cents")
        .in("id", part);
      if (r.error) {
        setError(friendlyError(r.error));
        setLoaded(true);
        return;
      }
      for (const x of r.data as { id: string; total_cents: number }[])
        totals[x.id] = x.total_cents;
    }

    setPerson(pe.data as Person | null);
    setBal(pb.data as Bal | null);
    setRecs(recList);
    setPays(pv.data as Pay[]);
    setRcs(rc.data as Rc[]);
    setPms(pm.data as Pm[]);
    setAccounts(ac.data as Account[]);
    setShares(shareList);
    setInstRows(rows);
    setSharedTotals(totals);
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
  const recMap = useMemo(
    () => new Map(recs.map((r) => [keyOfRec(r), r])),
    [recs],
  );
  const payMap = useMemo(
    () => new Map(pays.map((p) => [p.installment_id, p])),
    [pays],
  );
  const instMap = useMemo(
    () => new Map(instRows.map((r) => [`${r.purchase_id}-${r.number}`, r])),
    [instRows],
  );

  const shownRecs = useMemo(
    () =>
      filter === "all"
        ? recs
        : recs.filter(
            (r) => r.due_month >= curMonth || r.owed_cents !== r.received_cents,
          ),
    [recs, filter, curMonth],
  );

  const months = useMemo(() => {
    const map = new Map<string, Rec[]>();
    for (const r of shownRecs) {
      const list = map.get(r.due_month) ?? [];
      list.push(r);
      map.set(r.due_month, list);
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
  }, [shownRecs]);

  const defaultMonth = (months.find((m) => m.owed > m.received) ?? months[0])
    ?.month;

  const shownPays = useMemo(
    () =>
      filter === "all"
        ? pays
        : pays.filter(
            (p) => p.due_month >= curMonth || p.owed_cents !== p.paid_cents,
          ),
    [pays, filter, curMonth],
  );

  // totais por origem (tudo, independente do filtro)
  const bySource = useMemo(() => {
    const o: Record<Source, { owed: number; got: number }> = {
      card: { owed: 0, got: 0 },
      shared: { owed: 0, got: 0 },
      loan: { owed: 0, got: 0 },
    };
    for (const r of recs) {
      o[r.source].owed += r.owed_cents;
      o[r.source].got += r.received_cents;
    }
    return o;
  }, [recs]);
  const linkedGot = bySource.card.got + bySource.shared.got + bySource.loan.got;
  const looseGot = (bal?.received_cents ?? 0) - linkedGot;

  // opções do formulário: pendentes (mais o item já escolhido). Futuros só sob demanda.
  const pending = useMemo(
    () =>
      recs.filter(
        (r) => r.owed_cents > r.received_cents || keyOfRec(r) === rLink,
      ),
    [recs, rLink],
  );
  const pickList = useMemo(
    () =>
      pending.filter(
        (r) => pickFuture || r.due_month <= curMonth || keyOfRec(r) === rLink,
      ),
    [pending, pickFuture, curMonth, rLink],
  );
  const hiddenFuture = pending.length - pickList.length;
  const selectedRec = rLink ? (recMap.get(rLink) ?? null) : null;

  function statusOf(owed: number, got: number, due: string, idle: string) {
    if (got === 0)
      return due < todayISO()
        ? { text: "Atrasada", color: t.error }
        : { text: idle, color: t.textMuted };
    if (got < owed) return { text: "Em parte", color: t.primary };
    if (got === owed) return { text: "Quitada", color: t.success };
    return { text: "Acima do valor", color: t.error };
  }

  // ---------- recebimento ----------
  function resetForm() {
    setMode(null);
    setFormAt(null);
    setRAmount("");
    setRDesc("");
    setRLink(null);
    setPickOpen(false);
    setPickFuture(false);
    setRDate(formatDateBR(todayISO()));
    setError("");
  }

  function openNew() {
    resetForm();
    setPayFor(null);
    setTotMonth(null);
    setRAcc(activeAccounts[0]?.id ?? "");
    setMode("new");
  }

  function openNewFor(r: Rec) {
    resetForm();
    setPayFor(null);
    setTotMonth(null);
    const k = keyOfRec(r);
    const rest = r.owed_cents - r.received_cents;
    setRAcc(activeAccounts[0]?.id ?? "");
    setRLink(k);
    setRAmount(rest > 0 ? centsToInput(rest) : "");
    setRDesc(r.title);
    setFormAt(k);
    setMode("new");
  }

  function edit(r: Rc) {
    setFormAt(null);
    setPayFor(null);
    setTotMonth(null);
    setPickOpen(false);
    setPickFuture(false);
    setMode(r.id);
    setRAcc(r.account_id);
    setRAmount(centsToInput(r.amount_cents));
    setRDate(formatDateBR(r.date));
    setRDesc(r.description ?? "");
    setRLink(keyOfReceipt(r));
    setError("");
  }

  function chooseItem(r: Rec | null) {
    if (r === null) {
      setRLink(null);
      setPickOpen(false);
      return;
    }
    setRLink(keyOfRec(r));
    const rest = r.owed_cents - r.received_cents;
    if (!rAmount.trim() && rest > 0) setRAmount(centsToInput(rest));
    if (!rDesc.trim()) setRDesc(r.title);
    setPickOpen(false);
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

    let card_id: string | null = null;
    let invoice_month: string | null = null;
    let shared_item_id: string | null = null;
    let loan_installment_id: string | null = null;
    if (rLink) {
      const [kind, a, b] = rLink.split("|");
      if (kind === "card") {
        card_id = a;
        invoice_month = b;
      } else if (kind === "shared") shared_item_id = a;
      else loan_installment_id = a;
    }
    const payload = {
      person_id: id,
      account_id: rAcc,
      amount_cents: cents,
      date: iso,
      description: rDesc.trim() || null,
      card_id,
      invoice_month,
      shared_item_id,
      loan_installment_id,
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

  async function removeReceipt(r: Rc) {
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

  // ---------- recebimento total do mês ----------
  function pendingOf(month: string) {
    return recs.filter(
      (r) => r.due_month === month && r.owed_cents > r.received_cents,
    );
  }

  function openTotal(month: string) {
    resetForm();
    setPayFor(null);
    setError("");
    setTAcc(activeAccounts[0]?.id ?? "");
    setTDate(formatDateBR(todayISO()));
    setTotMonth(month);
  }

  async function saveTotal() {
    if (!totMonth) return;
    setError("");
    if (!tAcc) return setError("Escolha a conta que recebeu.");
    const iso = parseDateBR(tDate);
    if (!iso) return setError("Data inválida. Use DD/MM/AAAA.");
    const list = pendingOf(totMonth);
    if (list.length === 0) return setError("Não há nada pendente neste mês.");

    const rows = list.map((r) => ({
      person_id: id,
      account_id: tAcc,
      amount_cents: r.owed_cents - r.received_cents,
      date: iso,
      description: r.title,
      card_id: r.source === "card" ? r.source_id : null,
      invoice_month: r.source === "card" ? r.due_month : null,
      shared_item_id: r.source === "shared" ? r.source_id : null,
      loan_installment_id: r.source === "loan" ? r.source_id : null,
    }));

    // um único insert: todos entram ou nenhum
    const { error } = await supabase.from("person_receipts").insert(rows);
    if (error) return setError(friendlyError(error));
    setTotMonth(null);
    load();
  }

  // ---------- pagamento a ela ----------
  function openPay(p: Pay) {
    resetForm();
    setTotMonth(null);
    setError("");
    setXAcc(activeAccounts[0]?.id ?? "");
    setXAmount(centsToInput(Math.max(p.owed_cents - p.paid_cents, 0)));
    setXDate(formatDateBR(todayISO()));
    setXDesc(p.title);
    setPayFor(p);
  }

  async function savePay() {
    if (!payFor) return;
    setError("");
    if (!xAcc) return setError("Escolha a conta que pagou.");
    const cents = parseMoneyToCents(xAmount);
    if (cents === null || cents <= 0)
      return setError(
        "Informe um valor maior que zero. Use o formato 1.234,56",
      );
    const iso = parseDateBR(xDate);
    if (!iso) return setError("Data inválida. Use DD/MM/AAAA.");
    const { error } = await supabase.from("person_payments").insert({
      person_id: id,
      account_id: xAcc,
      amount_cents: cents,
      date: iso,
      description: xDesc.trim() || null,
      loan_installment_id: payFor.installment_id,
    });
    if (error) return setError(friendlyError(error));
    setPayFor(null);
    load();
  }

  async function removePayment(p: Pm) {
    if (
      !(await confirmAction(
        `Excluir o pagamento de ${formatCents(p.amount_cents)}?`,
      ))
    )
      return;
    const { error } = await supabase
      .from("person_payments")
      .delete()
      .eq("id", p.id);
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
  const youOweNow = (bal?.payable_due_cents ?? 0) - (bal?.paid_cents ?? 0);
  const youOweFuture = bal?.payable_future_cents ?? 0;
  const hasPayables =
    (bal?.payable_due_cents ?? 0) + youOweFuture > 0 || pms.length > 0;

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

      <Muted>Refere-se a qual item? (opcional)</Muted>
      <Pressable
        accessibilityRole="button"
        onPress={() => setPickOpen((v) => !v)}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          borderWidth: 1,
          borderColor: t.border,
          borderRadius: 8,
          padding: 12,
          backgroundColor: pressed ? t.border : "transparent",
        })}
      >
        <Text
          style={{ flex: 1, color: rLink ? t.text : t.textMuted, fontSize: 15 }}
          numberOfLines={2}
        >
          {selectedRec
            ? `${SOURCE_LABEL[selectedRec.source]} · ${selectedRec.title} · ${monthLabel(selectedRec.due_month)}`
            : rLink
              ? "Item vinculado (já quitado ou arquivado)"
              : "Escolher item (opcional)"}
        </Text>
        <Ionicons
          name={pickOpen ? "chevron-up" : "chevron-down"}
          size={18}
          color={t.textMuted}
        />
      </Pressable>

      {pickOpen ? (
        <View
          style={{
            borderWidth: 1,
            borderColor: t.border,
            borderRadius: 8,
            overflow: "hidden",
          }}
        >
          <Pressable
            accessibilityRole="button"
            onPress={() => chooseItem(null)}
            style={({ pressed }) => ({
              padding: 12,
              backgroundColor: pressed ? t.border : "transparent",
            })}
          >
            <Text
              style={{
                color: !rLink ? t.primary : t.text,
                fontWeight: !rLink ? "700" : "500",
              }}
            >
              Sem item
            </Text>
          </Pressable>
          {pickList.length === 0 ? (
            <View
              style={{
                padding: 12,
                borderTopWidth: 1,
                borderTopColor: t.border,
              }}
            >
              <Muted>Nenhum item pendente até este mês.</Muted>
            </View>
          ) : null}
          {pickList.map((r) => {
            const k = keyOfRec(r);
            const on = rLink === k;
            const rest = Math.max(r.owed_cents - r.received_cents, 0);
            return (
              <Pressable
                key={k}
                accessibilityRole="button"
                onPress={() => chooseItem(r)}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  padding: 12,
                  borderTopWidth: 1,
                  borderTopColor: t.border,
                  backgroundColor: pressed ? t.border : "transparent",
                })}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text
                    style={{
                      color: on ? t.primary : t.text,
                      fontWeight: "600",
                    }}
                  >
                    {r.title}
                  </Text>
                  <Muted>
                    {SOURCE_LABEL[r.source]} · {monthLabel(r.due_month)}
                  </Muted>
                </View>
                <Text style={{ color: t.text, fontWeight: "700" }}>
                  {formatCents(rest)}
                </Text>
              </Pressable>
            );
          })}
          {!pickFuture && hiddenFuture > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setPickFuture(true)}
              style={({ pressed }) => ({
                padding: 12,
                borderTopWidth: 1,
                borderTopColor: t.border,
                backgroundColor: pressed ? t.border : "transparent",
              })}
            >
              <Text style={{ color: t.primary, fontWeight: "600" }}>
                Mostrar meses futuros ({hiddenFuture})
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <Field
        label="Valor (R$)"
        value={rAmount}
        onChangeText={setRAmount}
        placeholder="0,00"
        keyboardType="numbers-and-punctuation"
      />
      <DateField label="Data" value={rDate} onChange={setRDate} />
      <Field
        label="Descrição (opcional)"
        value={rDesc}
        onChangeText={setRDesc}
        placeholder="Ex.: Pix"
      />
      <Muted>
        Recebimento não é receita: o dinheiro entra na conta, mas a despesa já
        foi contada antes.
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

  function renderRow(r: Rec) {
    const k = keyOfRec(r);
    const isOpen = openRow[k] ?? false;
    const st = statusOf(
      r.owed_cents,
      r.received_cents,
      r.due_date,
      "A receber",
    );
    const rest = r.owed_cents - r.received_cents;
    const theirs =
      r.source === "card"
        ? shares.filter(
            (s) => s.card_id === r.source_id && s.due_month === r.due_month,
          )
        : [];
    const sum = theirs.reduce((s, x) => s + x.amount_cents, 0);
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
          onPress={() => setOpenRow((o) => ({ ...o, [k]: !isOpen }))}
          style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: t.text, fontWeight: "700" }}>{r.title}</Text>
            <Muted>
              {SOURCE_LABEL[r.source]} · vence {formatDateBR(r.due_date)} ·
              recebido {formatCents(r.received_cents)}
              {rest > 0 ? ` · falta ${formatCents(rest)}` : ""}
            </Muted>
          </View>
          <View style={{ alignItems: "flex-end", gap: 2 }}>
            <Text style={{ color: t.text, fontWeight: "700" }}>
              {formatCents(r.owed_cents)}
            </Text>
            <Text style={{ color: st.color, fontSize: 13, fontWeight: "600" }}>
              {st.text}
            </Text>
          </View>
          <Ionicons
            name={isOpen ? "chevron-up" : "chevron-down"}
            size={16}
            color={t.textMuted}
          />
        </Pressable>

        {isOpen ? (
          <View style={{ gap: 6, paddingLeft: 8 }}>
            {r.source === "card" ? (
              <>
                {theirs.length === 0 ? (
                  <Muted>Nenhuma compra dela nesta fatura.</Muted>
                ) : null}
                {theirs.map((s) => {
                  const ir = instMap.get(`${s.purchase_id}-${s.number}`);
                  const split = ir && ir.amount_cents !== s.amount_cents;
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
                          {ir
                            ? `${formatDateBR(ir.purchase_date).slice(0, 5)} · ${ir.description}`
                            : "Compra"}
                        </Text>
                        <Muted>
                          Parcela {s.number}/{ir?.installments ?? "?"}
                          {split
                            ? ` · parcela total ${formatCents(ir!.amount_cents)} (rateada)`
                            : ""}
                        </Muted>
                      </View>
                      <Text style={{ color: t.text, fontWeight: "600" }}>
                        {formatCents(s.amount_cents)}
                      </Text>
                    </View>
                  );
                })}
                {theirs.length > 0 ? (
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      borderTopWidth: 1,
                      borderTopColor: t.border,
                      paddingTop: 6,
                    }}
                  >
                    <Text style={{ color: t.text, fontWeight: "700" }}>
                      Total do cartão
                    </Text>
                    <Text style={{ color: t.text, fontWeight: "700" }}>
                      {formatCents(sum)}
                    </Text>
                  </View>
                ) : null}
                {theirs.length > 0 && sum !== r.owed_cents ? (
                  <Muted>
                    Atenção: a soma das compras difere do total. Confira os
                    valores.
                  </Muted>
                ) : null}
              </>
            ) : null}
            {r.source === "shared" ? (
              <Muted>
                Conta de {formatCents(sharedTotals[r.source_id] ?? 0)} no total
                · parte dela {formatCents(r.owed_cents)}.
              </Muted>
            ) : null}
            {r.source === "loan" ? (
              <Muted>Parcela de empréstimo que você fez a esta pessoa.</Muted>
            ) : null}

            {mode === "new" && formAt === k ? (
              form
            ) : (
              <View style={wrap}>
                {rest > 0 ? (
                  <Btn
                    small
                    label={`Receber ${formatCents(rest)}`}
                    onPress={() => openNewFor(r)}
                    disabled={activeAccounts.length === 0}
                  />
                ) : null}
                <Btn
                  small
                  variant="outline"
                  label={
                    r.source === "card"
                      ? "Abrir cartão"
                      : r.source === "shared"
                        ? "Abrir despesa"
                        : "Abrir empréstimo"
                  }
                  onPress={() =>
                    router.push(
                      (r.source === "card"
                        ? `/cartoes/${r.source_id}`
                        : r.source === "shared"
                          ? "/compartilhadas"
                          : `/emprestimos?open=${r.ref_id}`) as Href,
                    )
                  }
                />
              </View>
            )}
          </View>
        ) : null}
      </View>
    );
  }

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
          <Text style={{ color: t.textMuted }}>Faturas e parcelas futuras</Text>
          <Text style={{ color: t.text, fontWeight: "600" }}>
            {formatCents(bal?.owed_future_cents ?? 0)}
          </Text>
        </View>
        {hasPayables ? (
          <>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                borderTopWidth: 1,
                borderTopColor: t.border,
                paddingTop: 8,
              }}
            >
              <Text style={{ color: t.textMuted }}>Você deve a ela agora</Text>
              <Text
                style={{
                  color: youOweNow > 0 ? t.error : t.text,
                  fontWeight: "600",
                }}
              >
                {formatCents(youOweNow)}
              </Text>
            </View>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <Text style={{ color: t.textMuted }}>
                Você deve a ela (futuro)
              </Text>
              <Text style={{ color: t.text, fontWeight: "600" }}>
                {formatCents(youOweFuture)}
              </Text>
            </View>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <Text style={{ color: t.text, fontWeight: "700" }}>
                Saldo líquido agora
              </Text>
              <Text
                style={{
                  color: dueNow - youOweNow > 0 ? t.text : t.success,
                  fontWeight: "700",
                }}
              >
                {formatCents(dueNow - youOweNow)}
              </Text>
            </View>
          </>
        ) : null}
        <Muted>Valor negativo em "agora" significa pagamento adiantado.</Muted>
      </Card>

      <Card>
        <Title>Por origem</Title>
        <Muted>
          Tudo o que esta pessoa deve, de qualquer fonte. A soma fecha com o
          resumo acima.
        </Muted>
        {(["card", "shared", "loan"] as Source[]).map((s) => (
          <View
            key={s}
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <Text style={{ color: t.textMuted, flex: 1 }}>
              {s === "card"
                ? "Cartões"
                : s === "shared"
                  ? "Despesas compartilhadas"
                  : "Empréstimos"}
            </Text>
            <Text style={{ color: t.text, fontWeight: "600" }}>
              {formatCents(bySource[s].owed)} · recebido{" "}
              {formatCents(bySource[s].got)} · falta{" "}
              {formatCents(bySource[s].owed - bySource[s].got)}
            </Text>
          </View>
        ))}
        {looseGot !== 0 ? (
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <Text style={{ color: t.textMuted, flex: 1 }}>
              Recebido sem vínculo a um item
            </Text>
            <Text style={{ color: t.success, fontWeight: "600" }}>
              {formatCents(looseGot)}
            </Text>
          </View>
        ) : null}
      </Card>

      {mode === "new" && formAt === null ? (
        form
      ) : (
        <Btn label="+ Registrar recebimento" onPress={openNew} />
      )}
      {mode === null && payFor === null && totMonth === null ? (
        <ErrorText message={error} />
      ) : null}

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
          Cada mês é o vencimento. Dentro dele ficam cartões, despesas
          compartilhadas e empréstimos. Toque numa linha para ver os detalhes e
          receber.
        </Muted>
        {months.length === 0 ? <Muted>Nada neste filtro.</Muted> : null}
      </Card>

      {months.map((m) => {
        const isOpen = openMonth[m.month] ?? m.month === defaultMonth;
        const st = statusOf(m.owed, m.received, m.lastDue, "A receber");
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
                  {m.list.length} {m.list.length === 1 ? "item" : "itens"} ·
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
                {pendingOf(m.month).length > 0 ? (
                  totMonth === m.month ? (
                    <View
                      style={{
                        gap: 12,
                        borderTopWidth: 1,
                        borderTopColor: t.border,
                        paddingTop: 12,
                      }}
                    >
                      <Title>Receber total de {monthLabel(m.month)}</Title>
                      <Muted>
                        Serão registrados {pendingOf(m.month).length}{" "}
                        {pendingOf(m.month).length === 1
                          ? "recebimento"
                          : "recebimentos"}
                        , um para cada item pendente do mês, somando{" "}
                        {formatCents(
                          pendingOf(m.month).reduce(
                            (s, r) => s + (r.owed_cents - r.received_cents),
                            0,
                          ),
                        )}
                        . Cada um quita o seu item e movimenta a conta
                        escolhida.
                      </Muted>
                      <Muted>Conta que recebeu</Muted>
                      {activeAccounts.length === 0 ? (
                        <Muted>Cadastre uma conta primeiro.</Muted>
                      ) : (
                        <View style={wrap}>
                          {activeAccounts.map((a) => (
                            <Chip
                              key={a.id}
                              label={a.name}
                              selected={tAcc === a.id}
                              onPress={() => setTAcc(a.id)}
                            />
                          ))}
                        </View>
                      )}
                      <DateField
                        label="Data"
                        value={tDate}
                        onChange={setTDate}
                      />
                      <Muted>
                        Recebimento não é receita: o dinheiro entra na conta,
                        mas a despesa já foi contada antes.
                      </Muted>
                      <ErrorText message={error} />
                      <Btn
                        label="Confirmar recebimento total"
                        onPress={saveTotal}
                        disabled={activeAccounts.length === 0}
                      />
                      <Btn
                        label="Cancelar"
                        variant="outline"
                        onPress={() => {
                          setTotMonth(null);
                          setError("");
                        }}
                      />
                    </View>
                  ) : (
                    <Btn
                      label={`Receber total do mês (${formatCents(
                        pendingOf(m.month).reduce(
                          (s, r) => s + (r.owed_cents - r.received_cents),
                          0,
                        ),
                      )})`}
                      onPress={() => openTotal(m.month)}
                      disabled={activeAccounts.length === 0}
                    />
                  )
                ) : null}
                {m.list.map(renderRow)}
              </View>
            ) : null}
          </Card>
        );
      })}

      {hasPayables ? (
        <Card>
          <Title>Você deve a {person.name}</Title>
          <Muted>Parcelas de empréstimos que você pegou desta pessoa.</Muted>
          {shownPays.length === 0 ? (
            <Muted>Nada pendente neste filtro.</Muted>
          ) : null}
          {shownPays.map((p) => {
            const st = statusOf(
              p.owed_cents,
              p.paid_cents,
              p.due_date,
              "A pagar",
            );
            const rest = p.owed_cents - p.paid_cents;
            const sub = `Vence ${formatDateBR(p.due_date)} · pago ${formatCents(p.paid_cents)}`;
            return (
              <View key={p.installment_id}>
                <TapRow
                  onPress={() =>
                    setSheet({
                      title: p.title,
                      subtitle: `${sub} · ${st.text}`,
                      amount: formatCents(p.owed_cents),
                      actions: [
                        ...(rest > 0
                          ? [
                              {
                                label: "Registrar pagamento",
                                icon: "cash-outline" as const,
                                onPress: () => openPay(p),
                              },
                            ]
                          : []),
                        {
                          label: "Abrir empréstimo",
                          icon: "swap-horizontal-outline",
                          onPress: () =>
                            router.push(
                              `/emprestimos?open=${p.loan_id}` as Href,
                            ),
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
                        {p.title}
                      </Text>
                      <Muted>{sub}</Muted>
                    </View>
                    <View style={{ alignItems: "flex-end", gap: 2 }}>
                      <Text style={{ color: t.text, fontWeight: "700" }}>
                        {formatCents(p.owed_cents)}
                      </Text>
                      <Text
                        style={{
                          color: st.color,
                          fontSize: 13,
                          fontWeight: "600",
                        }}
                      >
                        {st.text}
                      </Text>
                    </View>
                  </View>
                </TapRow>
                {payFor?.installment_id === p.installment_id ? (
                  <View
                    style={{
                      gap: 12,
                      borderTopWidth: 1,
                      borderTopColor: t.border,
                      paddingTop: 12,
                    }}
                  >
                    <Title>Registrar pagamento</Title>
                    <Muted>Conta que pagou</Muted>
                    <View style={wrap}>
                      {activeAccounts.map((a) => (
                        <Chip
                          key={a.id}
                          label={a.name}
                          selected={xAcc === a.id}
                          onPress={() => setXAcc(a.id)}
                        />
                      ))}
                    </View>
                    <Field
                      label="Valor (R$)"
                      value={xAmount}
                      onChangeText={setXAmount}
                      keyboardType="numbers-and-punctuation"
                    />
                    <DateField label="Data" value={xDate} onChange={setXDate} />
                    <Field
                      label="Descrição (opcional)"
                      value={xDesc}
                      onChangeText={setXDesc}
                    />
                    <Muted>Não é despesa: só move o saldo da conta.</Muted>
                    <ErrorText message={error} />
                    <Btn
                      label="Salvar"
                      onPress={savePay}
                      disabled={activeAccounts.length === 0}
                    />
                    <Btn
                      label="Cancelar"
                      variant="outline"
                      onPress={() => {
                        setPayFor(null);
                        setError("");
                      }}
                    />
                  </View>
                ) : null}
              </View>
            );
          })}
          {pms.length > 0 ? (
            <Text style={{ color: t.text, fontWeight: "700", marginTop: 4 }}>
              Pagamentos feitos
            </Text>
          ) : null}
          {pms.map((p) => {
            const inst = p.loan_installment_id
              ? payMap.get(p.loan_installment_id)
              : null;
            const sub = `${formatDateBR(p.date)} · ${accMap.get(p.account_id) ?? ""}${inst ? ` · ${inst.title}` : ""}`;
            return (
              <TapRow
                key={p.id}
                onPress={() =>
                  setSheet({
                    title: p.description || "Pagamento",
                    subtitle: sub,
                    amount: `− ${formatCents(p.amount_cents)}`,
                    actions: [
                      {
                        label: "Excluir",
                        icon: "trash-outline",
                        danger: true,
                        onPress: () => removePayment(p),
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
                      {p.description || "Pagamento"}
                    </Text>
                    <Muted>{sub}</Muted>
                  </View>
                  <Text style={{ color: t.error, fontWeight: "700" }}>
                    − {formatCents(p.amount_cents)}
                  </Text>
                </View>
              </TapRow>
            );
          })}
        </Card>
      ) : null}

      <Card>
        <Title>Recebimentos</Title>
        <Muted>Toque num recebimento para ver as opções.</Muted>
        {rcs.length === 0 ? (
          <Muted>Nenhum recebimento registrado.</Muted>
        ) : null}
        {rcs.map((r) => {
          if (mode === r.id) return <View key={r.id}>{form}</View>;
          const k = keyOfReceipt(r);
          const linked = k ? recMap.get(k) : null;
          const sub = `${formatDateBR(r.date)} · ${accMap.get(r.account_id) ?? ""}${
            linked ? ` · ${linked.title}` : k ? "" : " · sem vínculo"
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
                      onPress: () => removeReceipt(r),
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
