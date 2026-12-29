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
  addMonths,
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
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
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
type Invoice = {
  due_month: string;
  due_date: string;
  closing_date: string;
  total_cents: number;
  paid_cents: number;
  credits_cents: number;
};
type Inst = {
  purchase_id: string;
  category_id: string | null;
  description: string;
  purchase_date: string;
  number: number;
  installments: number;
  amount_cents: number;
  due_month: string;
  person_amount_cents: number;
};
type InstShare = {
  purchase_id: string;
  person_id: string | null;
  number: number;
  due_month: string;
  amount_cents: number;
};
type Purchase = {
  id: string;
  type_id: string;
  category_id: string | null;
  purchase_date: string;
  description: string;
  total_cents: number;
  installments: number;
  first_due_month: string;
};
type Credit = {
  id: string;
  credit_date: string;
  description: string;
  category_id: string | null;
  amount_cents: number;
  invoice_month: string;
};
type Share = { purchase_id: string; person_id: string; amount_cents: number };
type Payment = {
  id: string;
  account_id: string;
  amount_cents: number;
  date: string;
  invoice_month: string;
};
type PersonInv = {
  due_month: string;
  person_id: string;
  person_name: string;
  owed_cents: number;
  received_cents: number;
};
type Person = { id: string; name: string; archived: boolean };
type Account = { id: string; name: string; archived: boolean };
type TType = { id: string; name: string; effect: 1 | -1; archived: boolean };
type Cat = { id: string; name: string; type_id: string; archived: boolean };
type Panel =
  | { kind: "purchase"; id: string; anchor: string | null }
  | { kind: "credit"; id: string; anchor: string | null }
  | { kind: "pay"; month: string }
  | null;
type Built = {
  shares: { person_id: string; amount_cents: number }[];
  own: number;
  error?: string;
};
type Day = { date: string; rows: Inst[]; creds: Credit[] };

const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;
const BLUE = "#3B82F6";

function weekday(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d)
    .toLocaleDateString("pt-BR", { weekday: "short" })
    .replace(".", "");
}

// Mesma regra do banco: fechamento no dia ou depois vai para a fatura seguinte
function firstDueMonth(card: CardRow, iso: string): string {
  let m = monthStartISO(iso);
  if (Number(iso.slice(8, 10)) >= card.closing_day) m = addMonths(m, 1);
  if (card.due_day <= card.closing_day) m = addMonths(m, 1);
  return m;
}

export default function CartaoDetalhe() {
  const t = useTheme();
  const { id, month: focusMonth } = useLocalSearchParams<{
    id: string;
    month?: string;
  }>();

  const [loaded, setLoaded] = useState(false);
  const [card, setCard] = useState<CardRow | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [inst, setInst] = useState<Inst[]>([]);
  const [instShares, setInstShares] = useState<InstShare[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [credits, setCredits] = useState<Credit[]>([]);
  const [shares, setShares] = useState<Share[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [personInvs, setPersonInvs] = useState<PersonInv[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [types, setTypes] = useState<TType[]>([]);
  const [cats, setCats] = useState<Cat[]>([]);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [openDays, setOpenDays] = useState<Record<string, boolean>>({});
  const [openPerson, setOpenPerson] = useState<Record<string, boolean>>({});
  const [panel, setPanel] = useState<Panel>(null);
  const [sheet, setSheet] = useState<SheetState>(null);

  // formulário de compra
  const [pDesc, setPDesc] = useState("");
  const [pDate, setPDate] = useState(formatDateBR(todayISO()));
  const [pTotal, setPTotal] = useState("");
  const [pInst, setPInst] = useState("1");
  const [pType, setPType] = useState("");
  const [pCat, setPCat] = useState<string | null>(null);
  const [pFirst, setPFirst] = useState("");
  const [pTouched, setPTouched] = useState(false);
  const [pPeople, setPPeople] = useState<string[]>([]);
  const [pSplit, setPSplit] = useState<"equal" | "custom">("equal");
  const [pIncludeMe, setPIncludeMe] = useState(true);
  const [pAmts, setPAmts] = useState<Record<string, string>>({});

  // formulário de crédito
  const [cDesc, setCDesc] = useState("");
  const [cDate, setCDate] = useState(formatDateBR(todayISO()));
  const [cAmount, setCAmount] = useState("");
  const [cCat, setCCat] = useState<string | null>(null);
  const [cFirst, setCFirst] = useState("");
  const [cTouched, setCTouched] = useState(false);

  // formulário de pagamento
  const [payAcc, setPayAcc] = useState("");
  const [payAmount, setPayAmount] = useState("");
  const [payDate, setPayDate] = useState(formatDateBR(todayISO()));
  const [payType, setPayType] = useState("");
  const [payCat, setPayCat] = useState<string | null>(null);

  useEffect(() => {
    setLoaded(false);
    setPanel(null);
    setSheet(null);
    setOpen({});
    setOpenDays({});
    setOpenPerson({});
    setError("");
  }, [id]);

  const load = useCallback(async () => {
    const [cd, iv, it, pu, pa, ac, tp, ct, pe, pi, sh, is, cc] =
      await Promise.all([
        supabase
          .from("credit_cards")
          .select(
            "id,name,closing_day,due_day,limit_cents,pay_account_id,archived",
          )
          .eq("id", id)
          .maybeSingle(),
        supabase
          .from("card_invoices")
          .select(
            "due_month,due_date,closing_date,total_cents,paid_cents,credits_cents",
          )
          .eq("card_id", id)
          .order("due_month"),
        supabase
          .from("card_installments")
          .select(
            "purchase_id,category_id,description,purchase_date,number,installments,amount_cents,due_month,person_amount_cents",
          )
          .eq("card_id", id)
          .order("purchase_date")
          .order("number"),
        supabase
          .from("card_purchases")
          .select(
            "id,type_id,category_id,purchase_date,description,total_cents,installments,first_due_month",
          )
          .eq("card_id", id),
        supabase
          .from("transactions")
          .select("id,account_id,amount_cents,date,invoice_month")
          .eq("card_id", id)
          .order("date"),
        supabase.from("accounts").select("id,name,archived").order("name"),
        supabase
          .from("transaction_types")
          .select("id,name,effect,archived")
          .order("name"),
        supabase
          .from("categories")
          .select("id,name,type_id,archived")
          .order("name"),
        supabase.from("people").select("id,name,archived").order("name"),
        supabase
          .from("card_person_invoices")
          .select("due_month,person_id,person_name,owed_cents,received_cents")
          .eq("card_id", id),
        supabase
          .from("card_purchase_shares")
          .select("purchase_id,person_id,amount_cents"),
        supabase
          .from("card_installment_shares")
          .select("purchase_id,person_id,number,due_month,amount_cents")
          .eq("card_id", id)
          .not("person_id", "is", null),
        supabase
          .from("card_credits")
          .select(
            "id,credit_date,description,category_id,amount_cents,invoice_month",
          )
          .eq("card_id", id)
          .order("credit_date"),
      ]);
    const err =
      cd.error ??
      iv.error ??
      it.error ??
      pu.error ??
      pa.error ??
      ac.error ??
      tp.error ??
      ct.error ??
      pe.error ??
      pi.error ??
      sh.error ??
      is.error ??
      cc.error;
    if (err) setError(friendlyError(err));
    else {
      setCard(cd.data as CardRow | null);
      setInvoices(iv.data as Invoice[]);
      setInst(it.data as Inst[]);
      setPurchases(pu.data as Purchase[]);
      setPayments(pa.data as Payment[]);
      setAccounts(ac.data as Account[]);
      setTypes(tp.data as TType[]);
      setCats(ct.data as Cat[]);
      setPeople(pe.data as Person[]);
      setPersonInvs(pi.data as PersonInv[]);
      setShares(sh.data as Share[]);
      setInstShares(is.data as InstShare[]);
      setCredits(cc.data as Credit[]);
    }
    setLoaded(true);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const curMonth = monthStartISO(todayISO());
  const expenseTypes = useMemo(
    () => types.filter((x) => x.effect === -1 && !x.archived),
    [types],
  );
  const expenseTypeIds = useMemo(
    () => new Set(types.filter((x) => x.effect === -1).map((x) => x.id)),
    [types],
  );
  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.archived),
    [accounts],
  );
  const catMap = useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats]);
  const accMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts],
  );
  const peopleMap = useMemo(
    () => new Map(people.map((p) => [p.id, p.name])),
    [people],
  );
  const purchaseMap = useMemo(
    () => new Map(purchases.map((p) => [p.id, p])),
    [purchases],
  );
  const creditMap = useMemo(
    () => new Map(credits.map((c) => [c.id, c])),
    [credits],
  );
  const instMap = useMemo(
    () => new Map(inst.map((i) => [`${i.purchase_id}-${i.number}`, i])),
    [inst],
  );

  const visible = useMemo(
    () =>
      invoices.filter(
        (i) => i.due_month >= curMonth || i.total_cents > i.paid_cents,
      ),
    [invoices, curMonth],
  );
  const nextKey = (
    visible.find((i) => i.total_cents > i.paid_cents) ?? visible[0]
  )?.due_month;
  const openDebt = invoices.reduce(
    (s, i) => s + Math.max(0, i.total_cents - i.paid_cents),
    0,
  );

  useEffect(() => {
    if (!pType && expenseTypes.length) setPType(expenseTypes[0].id);
  }, [pType, expenseTypes]);

  const parsedP = parseDateBR(pDate);
  const autoFirst = card && parsedP ? firstDueMonth(card, parsedP) : "";
  useEffect(() => {
    if (!pTouched && autoFirst) setPFirst(autoFirst);
  }, [autoFirst, pTouched]);

  const parsedC = parseDateBR(cDate);
  const autoFirstC = card && parsedC ? firstDueMonth(card, parsedC) : "";
  useEffect(() => {
    if (!cTouched && autoFirstC) setCFirst(autoFirstC);
  }, [autoFirstC, cTouched]);

  const faturaCat = (typeId: string) =>
    cats.find(
      (c) =>
        c.type_id === typeId && c.name === "Fatura de cartão" && !c.archived,
    )?.id ?? null;

  // abre a fatura e o dia indicados
  function reveal(month: string, date: string) {
    setOpen((o) => ({ ...o, [month]: true }));
    setOpenDays((d) => ({ ...d, [`${month}|${date}`]: true }));
  }

  // ---------- rateio ----------
  function buildShares(): Built {
    const total = parseMoneyToCents(pTotal);
    if (pPeople.length === 0) return { shares: [], own: total ?? 0 };
    if (total === null || total <= 0)
      return {
        shares: [],
        own: 0,
        error: "Informe o valor total antes de ratear.",
      };

    let list: { person_id: string; amount_cents: number }[] = [];
    if (pSplit === "equal") {
      const n = pPeople.length + (pIncludeMe ? 1 : 0);
      const base = Math.floor(total / n);
      let rem = total % n;
      // quando você participa, os centavos que sobram ficam primeiro com você
      if (pIncludeMe && rem > 0) rem -= 1;
      list = pPeople.map((pid) => {
        const extra = rem > 0 ? 1 : 0;
        if (rem > 0) rem -= 1;
        return { person_id: pid, amount_cents: base + extra };
      });
    } else {
      for (const pid of pPeople) {
        const c = parseMoneyToCents(pAmts[pid] ?? "");
        if (c === null || c <= 0)
          return {
            shares: [],
            own: 0,
            error: `Informe o valor de ${peopleMap.get(pid) ?? "cada pessoa"}. Use o formato 1.234,56`,
          };
        list.push({ person_id: pid, amount_cents: c });
      }
    }
    if (list.some((x) => x.amount_cents <= 0))
      return {
        shares: [],
        own: 0,
        error: "O valor é pequeno demais para dividir entre tantas pessoas.",
      };
    const sum = list.reduce((s, x) => s + x.amount_cents, 0);
    if (sum > total)
      return {
        shares: [],
        own: 0,
        error: "A soma das partes passa do total da compra.",
      };
    return { shares: list, own: total - sum };
  }

  function togglePerson(pid: string) {
    setPPeople((cur) =>
      cur.includes(pid) ? cur.filter((x) => x !== pid) : [...cur, pid],
    );
  }

  // ---------- compra ----------
  function resetSplit() {
    setPPeople([]);
    setPAmts({});
    setPSplit("equal");
    setPIncludeMe(true);
  }

  function openNewPurchase() {
    setError("");
    setPDesc("");
    setPDate(formatDateBR(todayISO()));
    setPTotal("");
    setPInst("1");
    setPCat(null);
    setPTouched(false);
    resetSplit();
    setPanel({ kind: "purchase", id: "new", anchor: null });
  }

  function editPurchase(purchaseId: string, anchor: string) {
    const p = purchaseMap.get(purchaseId);
    if (!p) return;
    setError("");
    setPDesc(p.description);
    setPDate(formatDateBR(p.purchase_date));
    setPTotal(centsToInput(p.total_cents));
    setPInst(String(p.installments));
    setPType(p.type_id);
    setPCat(p.category_id);
    setPFirst(p.first_due_month);
    setPTouched(true);
    const mine = shares.filter((s) => s.purchase_id === p.id);
    setPPeople(mine.map((s) => s.person_id));
    setPAmts(
      Object.fromEntries(
        mine.map((s) => [s.person_id, centsToInput(s.amount_cents)]),
      ),
    );
    setPSplit("custom");
    setPIncludeMe(true);
    const row = instMap.get(anchor);
    if (row) reveal(row.due_month, p.purchase_date);
    setPanel({ kind: "purchase", id: p.id, anchor });
  }

  function shiftInvoice(n: number) {
    const base = pTouched ? pFirst : autoFirst;
    if (!base) return;
    setPFirst(addMonths(base, n));
    setPTouched(true);
  }

  async function savePurchase() {
    if (!card || panel?.kind !== "purchase") return;
    setError("");
    if (!pDesc.trim()) return setError("Informe a descrição da compra.");
    if (!pType)
      return setError("Cadastre antes um tipo que subtraia (despesa).");
    const cents = parseMoneyToCents(pTotal);
    if (cents === null || cents <= 0)
      return setError(
        "Informe um valor total maior que zero. Use o formato 1.234,56",
      );
    const n = parseInt(pInst, 10);
    if (!Number.isInteger(n) || n < 1 || n > 120)
      return setError("Parcelas devem ser de 1 a 120.");
    const iso = parseDateBR(pDate);
    if (!iso) return setError("Data inválida. Use DD/MM/AAAA.");

    const built = buildShares();
    if (built.error) return setError(built.error);

    const firstMonth = pTouched ? pFirst : firstDueMonth(card, iso);
    const { error } = await supabase.rpc("save_card_purchase", {
      p_id: panel.id === "new" ? null : panel.id,
      p_card: card.id,
      p_type: pType,
      p_category: pCat,
      p_date: iso,
      p_description: pDesc.trim(),
      p_total: cents,
      p_installments: n,
      p_first_due_month: firstMonth,
      p_shares: built.shares,
    });
    if (error) return setError(friendlyError(error));
    setPanel(null);
    reveal(firstMonth, iso);
    load();
  }

  async function removePurchase(purchaseId: string) {
    const p = purchaseMap.get(purchaseId);
    if (!p) return;
    const msg = `Excluir a compra "${p.description}" (${p.installments}x)? Todas as parcelas serão removidas das faturas.`;
    if (!(await confirmAction(msg))) return;
    const { error } = await supabase
      .from("card_purchases")
      .delete()
      .eq("id", purchaseId);
    if (error) setError(friendlyError(error));
    else load();
  }

  // ---------- crédito ----------
  function openNewCredit() {
    setError("");
    setCDesc("");
    setCDate(formatDateBR(todayISO()));
    setCAmount("");
    setCCat(null);
    setCTouched(false);
    setPanel({ kind: "credit", id: "new", anchor: null });
  }

  function editCredit(creditId: string, anchor: string) {
    const c = creditMap.get(creditId);
    if (!c) return;
    setError("");
    setCDesc(c.description);
    setCDate(formatDateBR(c.credit_date));
    setCAmount(centsToInput(c.amount_cents));
    setCCat(c.category_id);
    setCFirst(c.invoice_month);
    setCTouched(true);
    reveal(c.invoice_month, c.credit_date);
    setPanel({ kind: "credit", id: c.id, anchor });
  }

  function shiftCreditInvoice(n: number) {
    const base = cTouched ? cFirst : autoFirstC;
    if (!base) return;
    setCFirst(addMonths(base, n));
    setCTouched(true);
  }

  async function saveCredit() {
    if (!card || panel?.kind !== "credit") return;
    setError("");
    if (!cDesc.trim())
      return setError("Informe a descrição do crédito (ex.: Estorno da loja).");
    const cents = parseMoneyToCents(cAmount);
    if (cents === null || cents <= 0)
      return setError(
        "Informe o valor do crédito, positivo. Ele será subtraído da fatura.",
      );
    const iso = parseDateBR(cDate);
    if (!iso) return setError("Data inválida. Use DD/MM/AAAA.");
    const month = cTouched ? cFirst : firstDueMonth(card, iso);
    const payload = {
      credit_date: iso,
      description: cDesc.trim(),
      category_id: cCat,
      amount_cents: cents,
      invoice_month: month,
    };
    const { error } =
      panel.id === "new"
        ? await supabase
            .from("card_credits")
            .insert({ ...payload, card_id: card.id })
        : await supabase
            .from("card_credits")
            .update(payload)
            .eq("id", panel.id);
    if (error) return setError(friendlyError(error));
    setPanel(null);
    reveal(month, iso);
    load();
  }

  async function removeCredit(creditId: string) {
    const c = creditMap.get(creditId);
    if (!c) return;
    if (
      !(await confirmAction(
        `Excluir o crédito "${c.description}" de ${formatCents(c.amount_cents)}?`,
      ))
    )
      return;
    const { error } = await supabase
      .from("card_credits")
      .delete()
      .eq("id", creditId);
    if (error) setError(friendlyError(error));
    else load();
  }

  // ---------- pagamento ----------
  function openPay(inv: Invoice) {
    if (!card) return;
    const typeId = expenseTypes[0]?.id ?? "";
    setError("");
    setPayAcc(card.pay_account_id ?? activeAccounts[0]?.id ?? "");
    setPayAmount(centsToInput(Math.max(0, inv.total_cents - inv.paid_cents)));
    setPayDate(formatDateBR(todayISO()));
    setPayType(typeId);
    setPayCat(typeId ? faturaCat(typeId) : null);
    setPanel({ kind: "pay", month: inv.due_month });
  }

  async function savePay() {
    if (!card || panel?.kind !== "pay") return;
    setError("");
    if (!payAcc) return setError("Escolha a conta que paga a fatura.");
    if (!payType)
      return setError("Cadastre antes um tipo que subtraia (despesa).");
    const cents = parseMoneyToCents(payAmount);
    if (cents === null || cents <= 0)
      return setError(
        "Informe um valor maior que zero. Use o formato 1.234,56",
      );
    const iso = parseDateBR(payDate);
    if (!iso) return setError("Data inválida. Use DD/MM/AAAA.");
    const { error } = await supabase.from("transactions").insert({
      account_id: payAcc,
      type_id: payType,
      category_id: payCat,
      amount_cents: cents,
      date: iso,
      description: `Fatura ${card.name} ${panel.month.slice(5, 7)}/${panel.month.slice(0, 4)}`,
      card_id: card.id,
      invoice_month: panel.month,
    });
    if (error) return setError(friendlyError(error));
    setPanel(null);
    load();
  }

  async function removePayment(p: Payment) {
    if (
      !(await confirmAction(
        `Excluir o pagamento de ${formatCents(p.amount_cents)}?`,
      ))
    )
      return;
    const { error } = await supabase
      .from("transactions")
      .delete()
      .eq("id", p.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  function statusOf(inv: Invoice) {
    const remaining = inv.total_cents - inv.paid_cents;
    if (inv.paid_cents === 0) {
      if (inv.total_cents < 0)
        return { text: "Saldo a seu favor", color: t.success };
      if (inv.total_cents === 0)
        return { text: "Sem valor a pagar", color: t.success };
      return inv.due_date < todayISO()
        ? { text: "Vencida", color: t.error }
        : { text: "Em aberto", color: t.textMuted };
    }
    if (remaining > 0) return { text: "Paga em parte", color: t.primary };
    if (remaining === 0) return { text: "Paga", color: t.success };
    return { text: "Paga a maior", color: t.error };
  }

  function personStatus(owed: number, received: number) {
    if (received === 0) return { text: "A receber", color: t.textMuted };
    if (received < owed) return { text: "Recebido em parte", color: t.primary };
    if (received === owed) return { text: "Recebido", color: t.success };
    return { text: "Recebido a maior", color: t.error };
  }

  if (!loaded) {
    return (
      <Screen>
        <Muted>Carregando...</Muted>
      </Screen>
    );
  }
  if (!card) {
    return (
      <Screen>
        <Muted>{error || "Cartão não encontrado."}</Muted>
      </Screen>
    );
  }

  // ---------- formulários ----------
  const nInst = parseInt(pInst, 10);
  const totalCents = parseMoneyToCents(pTotal);
  const shownFirst = pTouched ? pFirst : autoFirst;
  const shownFirstC = cTouched ? cFirst : autoFirstC;
  const instPreview =
    totalCents &&
    totalCents > 0 &&
    Number.isInteger(nInst) &&
    nInst >= 1 &&
    nInst <= 120
      ? `${nInst}x de ${formatCents(Math.floor(totalCents / nInst))}` +
        (totalCents % nInst
          ? ` (a 1ª parcela leva a diferença: ${formatCents(Math.floor(totalCents / nInst) + (totalCents % nInst))})`
          : "")
      : "";

  const preview = pPeople.length > 0 ? buildShares() : null;

  const purchaseForm =
    panel?.kind === "purchase" ? (
      <Card>
        <Title>
          {panel.id === "new" ? "Nova compra no cartão" : "Editar compra"}
        </Title>
        <Field
          label="Descrição"
          value={pDesc}
          onChangeText={setPDesc}
          placeholder="Ex.: Notebook"
        />
        <Field
          label="Valor total (R$)"
          value={pTotal}
          onChangeText={setPTotal}
          keyboardType="numbers-and-punctuation"
          placeholder="0,00"
        />
        <Field
          label="Número de parcelas"
          value={pInst}
          onChangeText={setPInst}
          keyboardType="number-pad"
        />
        {instPreview ? <Muted>{instPreview}</Muted> : null}
        <DateField label="Data da compra" value={pDate} onChange={setPDate} />
        <Muted>
          {shownFirst
            ? `A primeira parcela cai na fatura de ${monthLabel(shownFirst)}.`
            : "Informe a data para ver a fatura."}
        </Muted>
        <View style={wrap}>
          <Btn
            small
            variant="outline"
            label="Fatura anterior"
            onPress={() => shiftInvoice(-1)}
          />
          <Btn
            small
            variant="outline"
            label="Fatura seguinte"
            onPress={() => shiftInvoice(1)}
          />
          {pTouched ? (
            <Btn
              small
              variant="outline"
              label="Recalcular pela data"
              onPress={() => setPTouched(false)}
            />
          ) : null}
        </View>

        <Muted>
          Dividir com pessoas (opcional): toque para marcar uma ou mais
        </Muted>
        <View style={wrap}>
          {people
            .filter((p) => !p.archived || pPeople.includes(p.id))
            .map((p) => (
              <Chip
                key={p.id}
                label={p.name}
                selected={pPeople.includes(p.id)}
                onPress={() => togglePerson(p.id)}
              />
            ))}
        </View>
        {people.length === 0 ? (
          <Muted>
            Para ratear compras, cadastre as pessoas em Cadastros → Pessoas.
          </Muted>
        ) : null}
        {pPeople.length === 0 ? (
          <Muted>Ninguém marcado: a compra é só sua.</Muted>
        ) : (
          <>
            <Muted>Como dividir</Muted>
            <View style={wrap}>
              <Chip
                label="Igualmente"
                selected={pSplit === "equal"}
                onPress={() => setPSplit("equal")}
              />
              <Chip
                label="Valores separados"
                selected={pSplit === "custom"}
                onPress={() => setPSplit("custom")}
              />
            </View>
            {pSplit === "equal" ? (
              <>
                <Muted>Você participa da divisão?</Muted>
                <View style={wrap}>
                  <Chip
                    label="Sim, divido também"
                    selected={pIncludeMe}
                    onPress={() => setPIncludeMe(true)}
                  />
                  <Chip
                    label="Não, é só das pessoas"
                    selected={!pIncludeMe}
                    onPress={() => setPIncludeMe(false)}
                  />
                </View>
              </>
            ) : (
              pPeople.map((pid) => (
                <Field
                  key={pid}
                  label={`Valor de ${peopleMap.get(pid) ?? "pessoa"} (R$)`}
                  value={pAmts[pid] ?? ""}
                  onChangeText={(v) => setPAmts((a) => ({ ...a, [pid]: v }))}
                  keyboardType="numbers-and-punctuation"
                  placeholder="0,00"
                />
              ))
            )}
            {preview && !preview.error ? (
              <View style={{ gap: 2 }}>
                {preview.shares.map((s) => (
                  <Muted key={s.person_id}>
                    {peopleMap.get(s.person_id) ?? "Pessoa"}:{" "}
                    {formatCents(s.amount_cents)}
                  </Muted>
                ))}
                <Muted>Sua parte: {formatCents(preview.own)}</Muted>
              </View>
            ) : preview?.error && totalCents ? (
              <Text style={{ color: t.error }}>{preview.error}</Text>
            ) : null}
          </>
        )}

        <Muted>Tipo</Muted>
        {expenseTypes.length === 0 ? (
          <Muted>
            Nenhum tipo de despesa ativo. Cadastre um em Cadastros → Tipos.
          </Muted>
        ) : (
          <View style={wrap}>
            {expenseTypes.map((x) => (
              <Chip
                key={x.id}
                label={x.name}
                selected={pType === x.id}
                onPress={() => {
                  setPType(x.id);
                  setPCat(null);
                }}
              />
            ))}
          </View>
        )}
        <Muted>Categoria</Muted>
        <View style={wrap}>
          <Chip
            label="Sem categoria"
            selected={pCat === null}
            onPress={() => setPCat(null)}
          />
          {cats
            .filter(
              (c) => c.type_id === pType && (!c.archived || c.id === pCat),
            )
            .map((c) => (
              <Chip
                key={c.id}
                label={c.name}
                selected={pCat === c.id}
                onPress={() => setPCat(c.id)}
              />
            ))}
        </View>
        <ErrorText message={error} />
        <Btn label="Salvar compra" onPress={savePurchase} />
        <Btn
          label="Cancelar"
          variant="outline"
          onPress={() => {
            setPanel(null);
            setError("");
          }}
        />
      </Card>
    ) : null;

  const creditForm =
    panel?.kind === "credit" ? (
      <Card>
        <Title>
          {panel.id === "new" ? "Novo crédito no cartão" : "Editar crédito"}
        </Title>
        <Muted>
          Estornos, reembolsos e créditos do extrato. Informe o valor positivo:
          ele é subtraído do total da fatura.
        </Muted>
        <Field
          label="Descrição"
          value={cDesc}
          onChangeText={setCDesc}
          placeholder="Ex.: Estorno da loja"
        />
        <Field
          label="Valor do crédito (R$)"
          value={cAmount}
          onChangeText={setCAmount}
          keyboardType="numbers-and-punctuation"
          placeholder="0,00"
        />
        <DateField label="Data do crédito" value={cDate} onChange={setCDate} />
        <Muted>
          {shownFirstC
            ? `O crédito abate a fatura de ${monthLabel(shownFirstC)}.`
            : "Informe a data para ver a fatura."}
        </Muted>
        <View style={wrap}>
          <Btn
            small
            variant="outline"
            label="Fatura anterior"
            onPress={() => shiftCreditInvoice(-1)}
          />
          <Btn
            small
            variant="outline"
            label="Fatura seguinte"
            onPress={() => shiftCreditInvoice(1)}
          />
          {cTouched ? (
            <Btn
              small
              variant="outline"
              label="Recalcular pela data"
              onPress={() => setCTouched(false)}
            />
          ) : null}
        </View>
        <Muted>Categoria (opcional): o crédito reduz o gasto dela</Muted>
        <View style={wrap}>
          <Chip
            label="Sem categoria"
            selected={cCat === null}
            onPress={() => setCCat(null)}
          />
          {cats
            .filter(
              (c) =>
                expenseTypeIds.has(c.type_id) && (!c.archived || c.id === cCat),
            )
            .map((c) => (
              <Chip
                key={c.id}
                label={c.name}
                selected={cCat === c.id}
                onPress={() => setCCat(c.id)}
              />
            ))}
        </View>
        <Muted>
          O crédito é sempre seu: não reduz a parte de pessoas em compras
          rateadas.
        </Muted>
        <ErrorText message={error} />
        <Btn label="Salvar crédito" onPress={saveCredit} />
        <Btn
          label="Cancelar"
          variant="outline"
          onPress={() => {
            setPanel(null);
            setError("");
          }}
        />
      </Card>
    ) : null;

  const payForm =
    panel?.kind === "pay" ? (
      <View
        style={{
          gap: 12,
          borderTopWidth: 1,
          borderTopColor: t.border,
          paddingTop: 12,
        }}
      >
        <Title>Pagar fatura</Title>
        <Muted>Conta</Muted>
        {activeAccounts.length === 0 ? (
          <Muted>Cadastre uma conta primeiro.</Muted>
        ) : (
          <View style={wrap}>
            {activeAccounts.map((a) => (
              <Chip
                key={a.id}
                label={a.name}
                selected={payAcc === a.id}
                onPress={() => setPayAcc(a.id)}
              />
            ))}
          </View>
        )}
        <Field
          label="Valor pago (R$)"
          value={payAmount}
          onChangeText={setPayAmount}
          keyboardType="numbers-and-punctuation"
        />
        <DateField
          label="Data do pagamento"
          value={payDate}
          onChange={setPayDate}
        />
        {expenseTypes.length > 1 ? (
          <>
            <Muted>Tipo do lançamento</Muted>
            <View style={wrap}>
              {expenseTypes.map((x) => (
                <Chip
                  key={x.id}
                  label={x.name}
                  selected={payType === x.id}
                  onPress={() => {
                    setPayType(x.id);
                    setPayCat(faturaCat(x.id));
                  }}
                />
              ))}
            </View>
          </>
        ) : null}
        <ErrorText message={error} />
        <Btn
          label="Confirmar pagamento"
          onPress={savePay}
          disabled={activeAccounts.length === 0}
        />
        <Btn
          label="Cancelar"
          variant="outline"
          onPress={() => {
            setPanel(null);
            setError("");
          }}
        />
      </View>
    ) : null;

  const newPanelOpen = panel?.kind === "purchase" && panel.id === "new";
  const newCreditOpen = panel?.kind === "credit" && panel.id === "new";

  return (
    <Screen>
      <Card>
        <Title>
          {card.name}
          {card.archived ? " (arquivado)" : ""}
        </Title>
        <Muted>
          Fecha dia {card.closing_day} · vence dia {card.due_day}
        </Muted>
        <Muted>Em aberto nas faturas: {formatCents(openDebt)}</Muted>
        {card.limit_cents !== null ? (
          <Muted>
            Limite {formatCents(card.limit_cents)} · disponível{" "}
            {formatCents(card.limit_cents - openDebt)}
          </Muted>
        ) : null}
        <Muted>
          As faturas são agrupadas pelo mês de vencimento e os totais já
          descontam os créditos. Fatura quitada fica em cinza; o mês atual tem
          borda azul.
        </Muted>
      </Card>

      {newPanelOpen ? (
        purchaseForm
      ) : newCreditOpen ? (
        creditForm
      ) : (
        <View style={wrap}>
          <Btn label="+ Nova compra no cartão" onPress={openNewPurchase} />
          <Btn
            label="+ Crédito no cartão"
            variant="outline"
            onPress={openNewCredit}
          />
        </View>
      )}
      {panel === null ? <ErrorText message={error} /> : null}

      {visible.length === 0 ? (
        <Muted>Nenhuma fatura em aberto ou futura.</Muted>
      ) : null}

      {visible.map((inv) => {
        const isOpen =
          open[inv.due_month] ?? inv.due_month === (focusMonth ?? nextKey);
        const st = statusOf(inv);
        const remaining = inv.total_cents - inv.paid_cents;
        const settled = inv.paid_cents > 0 && remaining <= 0;
        const isCurrent = inv.due_month === curMonth;
        const rows = inst.filter((i) => i.due_month === inv.due_month);
        const creds = credits.filter((c) => c.invoice_month === inv.due_month);
        const pays = payments.filter((p) => p.invoice_month === inv.due_month);
        const pInv = personInvs.filter((x) => x.due_month === inv.due_month);
        const owedTotal = pInv.reduce((s, x) => s + x.owed_cents, 0);

        // agrupa por dia (data da compra ou do crédito), mais recente primeiro
        const dayMap = new Map<string, Day>();
        for (const r of rows) {
          const d = dayMap.get(r.purchase_date) ?? {
            date: r.purchase_date,
            rows: [],
            creds: [],
          };
          d.rows.push(r);
          dayMap.set(r.purchase_date, d);
        }
        for (const c of creds) {
          const d = dayMap.get(c.credit_date) ?? {
            date: c.credit_date,
            rows: [],
            creds: [],
          };
          d.creds.push(c);
          dayMap.set(c.credit_date, d);
        }
        const days = [...dayMap.values()].sort((a, b) =>
          a.date < b.date ? 1 : -1,
        );

        return (
          <View
            key={inv.due_month}
            style={{
              backgroundColor: settled
                ? t.border + "55"
                : isCurrent
                  ? BLUE + "14"
                  : t.card,
              borderRadius: 12,
              padding: 16,
              gap: 12,
              borderWidth: isCurrent ? 2 : 1,
              borderColor: isCurrent ? BLUE : t.border,
            }}
          >
            <Pressable
              onPress={() =>
                setOpen((o) => ({ ...o, [inv.due_month]: !isOpen }))
              }
              style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={{
                    color: settled ? t.textMuted : t.text,
                    fontWeight: "700",
                    fontSize: 16,
                  }}
                >
                  {monthLabel(inv.due_month)}
                  {inv.due_month === nextKey ? " · próxima fatura" : ""}
                </Text>
                {isCurrent ? (
                  <Text
                    style={{ color: BLUE, fontSize: 13, fontWeight: "700" }}
                  >
                    Mês atual
                  </Text>
                ) : null}
                <Muted>
                  Fecha {formatDateBR(inv.closing_date).slice(0, 5)} · vence{" "}
                  {formatDateBR(inv.due_date)}
                </Muted>
                {inv.credits_cents > 0 ? (
                  <Muted>
                    Compras {formatCents(inv.total_cents + inv.credits_cents)} ·
                    créditos − {formatCents(inv.credits_cents)}
                  </Muted>
                ) : null}
                {owedTotal > 0 ? (
                  <Muted>
                    Sua parte {formatCents(inv.total_cents - owedTotal)} · de
                    terceiros {formatCents(owedTotal)}
                  </Muted>
                ) : null}
              </View>
              <View style={{ alignItems: "flex-end", gap: 2 }}>
                <Text
                  style={{
                    color: settled
                      ? t.textMuted
                      : inv.total_cents < 0
                        ? t.success
                        : t.text,
                    fontWeight: "700",
                  }}
                >
                  {formatCents(inv.total_cents)}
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
              <View style={{ gap: 12 }}>
                {pInv.length > 0 ? (
                  <View
                    style={{
                      gap: 8,
                      borderTopWidth: 1,
                      borderTopColor: t.border,
                      paddingTop: 10,
                    }}
                  >
                    <Text style={{ color: t.text, fontWeight: "700" }}>
                      Divisão da fatura
                    </Text>
                    <View
                      style={{
                        flexDirection: "row",
                        justifyContent: "space-between",
                        gap: 12,
                      }}
                    >
                      <Text style={{ color: t.textMuted }}>Sua parte</Text>
                      <Text style={{ color: t.text, fontWeight: "600" }}>
                        {formatCents(inv.total_cents - owedTotal)}
                      </Text>
                    </View>
                    {pInv.map((x) => {
                      const key = `${inv.due_month}-${x.person_id}`;
                      const expanded = openPerson[key] ?? false;
                      const ps = personStatus(x.owed_cents, x.received_cents);
                      const theirs = instShares.filter(
                        (s) =>
                          s.person_id === x.person_id &&
                          s.due_month === inv.due_month,
                      );
                      return (
                        <View key={key} style={{ gap: 6 }}>
                          <Pressable
                            onPress={() =>
                              setOpenPerson((o) => ({ ...o, [key]: !expanded }))
                            }
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 8,
                            }}
                          >
                            <View style={{ flex: 1 }}>
                              <Text
                                style={{ color: t.text, fontWeight: "600" }}
                              >
                                {x.person_name}
                              </Text>
                              <Text
                                style={{
                                  color: ps.color,
                                  fontSize: 13,
                                  fontWeight: "600",
                                }}
                              >
                                {ps.text}
                                {x.received_cents > 0
                                  ? ` · recebido ${formatCents(x.received_cents)}`
                                  : ""}
                              </Text>
                            </View>
                            <Text style={{ color: t.text, fontWeight: "600" }}>
                              {formatCents(x.owed_cents)}
                            </Text>
                            <Ionicons
                              name={expanded ? "chevron-up" : "chevron-down"}
                              size={16}
                              color={t.textMuted}
                            />
                          </Pressable>
                          {expanded ? (
                            <View style={{ gap: 4, paddingLeft: 8 }}>
                              {theirs.length === 0 ? (
                                <Muted>
                                  Nenhuma parcela dela nesta fatura.
                                </Muted>
                              ) : null}
                              {theirs.map((s) => {
                                const r = instMap.get(
                                  `${s.purchase_id}-${s.number}`,
                                );
                                return (
                                  <View
                                    key={`${s.purchase_id}-${s.number}`}
                                    style={{
                                      flexDirection: "row",
                                      justifyContent: "space-between",
                                      gap: 12,
                                    }}
                                  >
                                    <Text
                                      style={{ color: t.textMuted, flex: 1 }}
                                    >
                                      {r
                                        ? `${formatDateBR(r.purchase_date).slice(0, 5)} · ${r.description} · `
                                        : ""}
                                      {s.number}/{r?.installments ?? ""}
                                    </Text>
                                    <Text style={{ color: t.text }}>
                                      {formatCents(s.amount_cents)}
                                    </Text>
                                  </View>
                                );
                              })}
                            </View>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                ) : null}

                {days.length === 0 ? (
                  <Muted>Nenhum movimento nesta fatura.</Muted>
                ) : null}
                {days.map((d) => {
                  const dk = `${inv.due_month}|${d.date}`;
                  const dayOpen = openDays[dk] ?? false;
                  const debits = d.rows.reduce((s, r) => s + r.amount_cents, 0);
                  const credTotal = d.creds.reduce(
                    (s, c) => s + c.amount_cents,
                    0,
                  );
                  return (
                    <View
                      key={dk}
                      style={{ borderTopWidth: 1, borderTopColor: t.border }}
                    >
                      <Pressable
                        accessibilityRole="button"
                        onPress={() =>
                          setOpenDays((o) => ({ ...o, [dk]: !dayOpen }))
                        }
                        style={({ pressed }) => ({
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 8,
                          paddingVertical: 10,
                          backgroundColor: pressed ? t.border : "transparent",
                        })}
                      >
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text
                            style={{
                              color: t.text,
                              fontWeight: "700",
                              fontSize: 16,
                            }}
                          >
                            {formatDateBR(d.date).slice(0, 5)} ·{" "}
                            {weekday(d.date)}
                          </Text>
                          <Text style={{ fontSize: 14 }}>
                            <Text style={{ color: t.text, fontWeight: "600" }}>
                              Débitos {formatCents(debits)}
                            </Text>
                            <Text style={{ color: t.textMuted }}> · </Text>
                            <Text
                              style={{ color: t.success, fontWeight: "600" }}
                            >
                              Créditos {formatCents(credTotal)}
                            </Text>
                          </Text>
                        </View>
                        <Ionicons
                          name={dayOpen ? "chevron-up" : "chevron-down"}
                          size={18}
                          color={t.textMuted}
                        />
                      </Pressable>

                      {dayOpen ? (
                        <View style={{ paddingLeft: 8 }}>
                          {d.rows.map((r) => {
                            const key = `${r.purchase_id}-${r.number}`;
                            if (
                              panel?.kind === "purchase" &&
                              panel.anchor === key
                            )
                              return <View key={key}>{purchaseForm}</View>;
                            const parts = instShares.filter(
                              (s) =>
                                s.purchase_id === r.purchase_id &&
                                s.number === r.number,
                            );
                            const partsText = parts
                              .map(
                                (s) =>
                                  `${peopleMap.get(s.person_id ?? "") ?? "pessoa"} ${formatCents(s.amount_cents)}`,
                              )
                              .join(" · ");
                            return (
                              <TapRow
                                key={key}
                                onPress={() =>
                                  setSheet({
                                    title: r.description,
                                    subtitle: `${formatDateBR(r.purchase_date)} · parcela ${r.number}/${r.installments}${
                                      parts.length > 0 ? " · rateada" : ""
                                    }`,
                                    amount: formatCents(r.amount_cents),
                                    actions: [
                                      {
                                        label: "Editar compra",
                                        icon: "create-outline",
                                        onPress: () =>
                                          editPurchase(r.purchase_id, key),
                                      },
                                      {
                                        label: "Excluir compra",
                                        icon: "trash-outline",
                                        danger: true,
                                        onPress: () =>
                                          removePurchase(r.purchase_id),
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
                                    <Text
                                      style={{
                                        color: t.text,
                                        fontWeight: "600",
                                      }}
                                    >
                                      {r.description}
                                    </Text>
                                    <Muted>
                                      Parcela {r.number}/{r.installments}
                                      {r.category_id
                                        ? ` · ${catMap.get(r.category_id)?.name ?? ""}`
                                        : ""}
                                    </Muted>
                                    {parts.length > 0 ? (
                                      <Muted>
                                        Rateio: {partsText} · sua parte{" "}
                                        {formatCents(
                                          r.amount_cents -
                                            r.person_amount_cents,
                                        )}
                                      </Muted>
                                    ) : null}
                                  </View>
                                  <Text
                                    style={{ color: t.text, fontWeight: "600" }}
                                  >
                                    {formatCents(r.amount_cents)}
                                  </Text>
                                </View>
                              </TapRow>
                            );
                          })}

                          {d.creds.map((c) => {
                            const key = `c-${c.id}`;
                            if (
                              panel?.kind === "credit" &&
                              panel.anchor === key
                            )
                              return <View key={key}>{creditForm}</View>;
                            return (
                              <TapRow
                                key={key}
                                onPress={() =>
                                  setSheet({
                                    title: c.description,
                                    subtitle: `${formatDateBR(c.credit_date)} · abate a fatura${
                                      c.category_id
                                        ? ` · ${catMap.get(c.category_id)?.name ?? ""}`
                                        : ""
                                    }`,
                                    amount: `− ${formatCents(c.amount_cents)}`,
                                    actions: [
                                      {
                                        label: "Editar crédito",
                                        icon: "create-outline",
                                        onPress: () => editCredit(c.id, key),
                                      },
                                      {
                                        label: "Excluir crédito",
                                        icon: "trash-outline",
                                        danger: true,
                                        onPress: () => removeCredit(c.id),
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
                                    <Text
                                      style={{
                                        color: t.text,
                                        fontWeight: "600",
                                      }}
                                    >
                                      {c.description}
                                    </Text>
                                    <Muted>
                                      Crédito
                                      {c.category_id
                                        ? ` · ${catMap.get(c.category_id)?.name ?? ""}`
                                        : ""}
                                    </Muted>
                                  </View>
                                  <Text
                                    style={{
                                      color: t.success,
                                      fontWeight: "700",
                                    }}
                                  >
                                    − {formatCents(c.amount_cents)}
                                  </Text>
                                </View>
                              </TapRow>
                            );
                          })}
                        </View>
                      ) : null}
                    </View>
                  );
                })}

                {pays.length > 0 ? (
                  <View
                    style={{
                      gap: 8,
                      borderTopWidth: 1,
                      borderTopColor: t.border,
                      paddingTop: 10,
                    }}
                  >
                    <Text style={{ color: t.text, fontWeight: "700" }}>
                      Pagamentos
                    </Text>
                    {pays.map((p) => (
                      <TapRow
                        key={p.id}
                        onPress={() =>
                          setSheet({
                            title: "Pagamento de fatura",
                            subtitle: `${formatDateBR(p.date)} · ${accMap.get(p.account_id)?.name ?? ""}`,
                            amount: formatCents(p.amount_cents),
                            actions: [
                              {
                                label: "Excluir pagamento",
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
                          <Text style={{ color: t.text, flex: 1 }}>
                            {formatDateBR(p.date)} ·{" "}
                            {accMap.get(p.account_id)?.name}
                          </Text>
                          <Text style={{ color: t.success, fontWeight: "600" }}>
                            {formatCents(p.amount_cents)}
                          </Text>
                        </View>
                      </TapRow>
                    ))}
                  </View>
                ) : null}

                {panel?.kind === "pay" && panel.month === inv.due_month ? (
                  payForm
                ) : remaining > 0 ? (
                  <Btn
                    label={`Pagar fatura (${formatCents(remaining)})`}
                    onPress={() => openPay(inv)}
                  />
                ) : null}
              </View>
            ) : null}
          </View>
        );
      })}

      <ActionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </Screen>
  );
}
