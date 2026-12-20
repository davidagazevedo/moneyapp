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
    addMonthsKeepDay,
    centsToInput,
    formatCents,
    formatDateBR,
    friendlyError,
    parseDateBR,
    parseMoneyToCents,
    todayISO,
} from "@/utils";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { supabase } from "../../../../lib/supabase";

type Dir = "lent" | "borrowed";
type Loan = {
  id: string;
  person_id: string;
  direction: Dir;
  description: string;
  principal_cents: number;
  account_id: string | null;
  start_date: string;
  archived: boolean;
};
type Inst = {
  id: string;
  loan_id: string;
  number: number;
  due_date: string;
  amount_cents: number;
};
type Move = {
  id: string;
  src: "receipt" | "payment";
  installment_id: string;
  amount_cents: number;
  date: string;
  account_id: string;
  description: string | null;
};
type Person = { id: string; name: string; archived: boolean };
type Account = { id: string; name: string; archived: boolean };
type Panel = {
  loanId: string;
  kind: "settle" | "inst";
  instId: string | null;
} | null;

const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;

export default function Emprestimos() {
  const t = useTheme();
  const { open: openParam } = useLocalSearchParams<{ open?: string }>();
  const [loans, setLoans] = useState<Loan[]>([]);
  const [insts, setInsts] = useState<Inst[]>([]);
  const [moves, setMoves] = useState<Move[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<SheetState>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [showArchived, setShowArchived] = useState(false);

  // empréstimo: null (fechado) | "new" | id em edição
  const [lMode, setLMode] = useState<string | null>(null);
  const [lDir, setLDir] = useState<Dir>("lent");
  const [lPerson, setLPerson] = useState("");
  const [lDesc, setLDesc] = useState("");
  const [lPrincipal, setLPrincipal] = useState("");
  const [lTotal, setLTotal] = useState("");
  const [lCount, setLCount] = useState("1");
  const [lStart, setLStart] = useState(formatDateBR(todayISO()));
  const [lFirst, setLFirst] = useState(
    formatDateBR(addMonthsKeepDay(todayISO(), 1)),
  );
  const [lAcc, setLAcc] = useState<string | null>(null);

  // painel de parcela / pagamento
  const [panel, setPanel] = useState<Panel>(null);
  const [sAcc, setSAcc] = useState("");
  const [sAmount, setSAmount] = useState("");
  const [sDate, setSDate] = useState(formatDateBR(todayISO()));
  const [sDesc, setSDesc] = useState("");
  const [xDue, setXDue] = useState("");
  const [xAmount, setXAmount] = useState("");

  useEffect(() => {
    if (openParam) setOpen((o) => ({ ...o, [openParam]: true }));
  }, [openParam]);

  const load = useCallback(async () => {
    const [ln, it, rc, pg, pe, ac] = await Promise.all([
      supabase
        .from("loans")
        .select(
          "id,person_id,direction,description,principal_cents,account_id,start_date,archived",
        )
        .order("archived")
        .order("start_date", { ascending: false }),
      supabase
        .from("loan_installments")
        .select("id,loan_id,number,due_date,amount_cents")
        .order("number"),
      supabase
        .from("person_receipts")
        .select(
          "id,loan_installment_id,amount_cents,date,account_id,description",
        )
        .not("loan_installment_id", "is", null),
      supabase
        .from("person_payments")
        .select(
          "id,loan_installment_id,amount_cents,date,account_id,description",
        )
        .not("loan_installment_id", "is", null),
      supabase.from("people").select("id,name,archived").order("name"),
      supabase.from("accounts").select("id,name,archived").order("name"),
    ]);
    const err =
      ln.error ?? it.error ?? rc.error ?? pg.error ?? pe.error ?? ac.error;
    if (err) return setError(friendlyError(err));
    type Raw = {
      id: string;
      loan_installment_id: string;
      amount_cents: number;
      date: string;
      account_id: string;
      description: string | null;
    };
    const toMove = (r: Raw, src: "receipt" | "payment"): Move => ({
      id: r.id,
      src,
      installment_id: r.loan_installment_id,
      amount_cents: r.amount_cents,
      date: r.date,
      account_id: r.account_id,
      description: r.description,
    });
    setLoans(ln.data as Loan[]);
    setInsts(it.data as Inst[]);
    setMoves([
      ...(rc.data as Raw[]).map((r) => toMove(r, "receipt")),
      ...(pg.data as Raw[]).map((r) => toMove(r, "payment")),
    ]);
    setPeople(pe.data as Person[]);
    setAccounts(ac.data as Account[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.archived),
    [accounts],
  );
  const personMap = useMemo(
    () => new Map(people.map((p) => [p.id, p.name])),
    [people],
  );
  const accMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a.name])),
    [accounts],
  );

  function calc(l: Loan) {
    const list = insts
      .filter((i) => i.loan_id === l.id)
      .sort((a, b) => a.number - b.number);
    const ids = new Set(list.map((i) => i.id));
    const mv = moves
      .filter((m) => ids.has(m.installment_id))
      .sort((a, b) => (a.date < b.date ? 1 : -1));
    const total = list.reduce((s, i) => s + i.amount_cents, 0);
    const settled = mv.reduce((s, m) => s + m.amount_cents, 0);
    return { list, mv, total, settled, rest: total - settled };
  }

  const totals = useMemo(() => {
    let toReceive = 0;
    let toPay = 0;
    for (const l of loans) {
      if (l.archived) continue;
      const c = calc(l);
      if (l.direction === "lent") toReceive += Math.max(c.rest, 0);
      else toPay += Math.max(c.rest, 0);
    }
    return { toReceive, toPay };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loans, insts, moves]);

  function instStatus(amount: number, settled: number, due: string, dir: Dir) {
    if (settled === 0)
      return due < todayISO()
        ? { text: "Atrasada", color: t.error }
        : { text: "Em aberto", color: t.textMuted };
    if (settled < amount)
      return {
        text: dir === "lent" ? "Recebida em parte" : "Paga em parte",
        color: t.primary,
      };
    if (settled === amount)
      return { text: dir === "lent" ? "Recebida" : "Paga", color: t.success };
    return { text: "Acima do valor", color: t.error };
  }

  // ---------- empréstimo ----------
  function resetLoan() {
    setLMode(null);
    setLDesc("");
    setLPrincipal("");
    setLTotal("");
    setLCount("1");
    setLStart(formatDateBR(todayISO()));
    setLFirst(formatDateBR(addMonthsKeepDay(todayISO(), 1)));
    setLAcc(null);
    setError("");
  }

  function openNewLoan() {
    resetLoan();
    setPanel(null);
    setLDir("lent");
    setLPerson(people.find((p) => !p.archived)?.id ?? "");
    setLMode("new");
  }

  function editLoan(l: Loan) {
    setPanel(null);
    setLMode(l.id);
    setLDir(l.direction);
    setLPerson(l.person_id);
    setLDesc(l.description);
    setLPrincipal(centsToInput(l.principal_cents));
    setLStart(formatDateBR(l.start_date));
    setLAcc(l.account_id);
    setError("");
  }

  async function saveLoan() {
    setError("");
    if (!lPerson)
      return setError(
        "Escolha a pessoa. Cadastre em Cadastros → Pessoas, se preciso.",
      );
    if (!lDesc.trim()) return setError("Informe a descrição do empréstimo.");
    const principal = parseMoneyToCents(lPrincipal);
    if (principal === null || principal <= 0)
      return setError("Informe o valor emprestado. Use o formato 1.234,56");
    const start = parseDateBR(lStart);
    if (!start) return setError("Data do empréstimo inválida. Use DD/MM/AAAA.");

    let total = principal;
    let count = 1;
    let first = start;
    if (lMode === "new") {
      if (lTotal.trim() !== "") {
        const v = parseMoneyToCents(lTotal);
        if (v === null || v <= 0)
          return setError("Total a devolver inválido. Use o formato 1.234,56");
        total = v;
      }
      if (total < principal)
        return setError(
          "O total a devolver não pode ser menor que o valor emprestado.",
        );
      count = parseInt(lCount, 10);
      if (!Number.isInteger(count) || count < 1 || count > 360)
        return setError("As parcelas devem ser de 1 a 360.");
      const f = parseDateBR(lFirst);
      if (!f)
        return setError(
          "Data do primeiro vencimento inválida. Use DD/MM/AAAA.",
        );
      first = f;
    }
    const { data, error } = await supabase.rpc("save_loan", {
      p_id: lMode === "new" ? null : lMode,
      p_person: lPerson,
      p_direction: lDir,
      p_description: lDesc.trim(),
      p_principal: principal,
      p_account: lAcc,
      p_start: start,
      p_count: count,
      p_total: total,
      p_first_due: first,
    });
    if (error) return setError(friendlyError(error));
    const id = data as string;
    resetLoan();
    setOpen((o) => ({ ...o, [id]: true }));
    load();
  }

  async function toggleArchive(l: Loan) {
    const { error } = await supabase
      .from("loans")
      .update({ archived: !l.archived })
      .eq("id", l.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  async function removeLoan(l: Loan) {
    const msg = `Excluir o empréstimo "${l.description}"? As parcelas saem do Planejamento, e o valor emprestado deixa de movimentar a conta. Pagamentos já feitos continuam registrados, só desvinculados.`;
    if (!(await confirmAction(msg))) return;
    const { error } = await supabase.from("loans").delete().eq("id", l.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  // ---------- parcelas e pagamentos ----------
  function openSettle(l: Loan, i: Inst, rest: number) {
    resetLoan();
    setError("");
    setSAcc(l.account_id ?? activeAccounts[0]?.id ?? "");
    setSAmount(centsToInput(Math.max(rest, 0)));
    setSDate(formatDateBR(todayISO()));
    setSDesc(`${l.description} (${i.number})`);
    setPanel({ loanId: l.id, kind: "settle", instId: i.id });
  }

  async function saveSettle() {
    if (!panel || panel.kind !== "settle") return;
    const l = loans.find((x) => x.id === panel.loanId);
    if (!l) return;
    setError("");
    if (!sAcc) return setError("Escolha a conta.");
    const cents = parseMoneyToCents(sAmount);
    if (cents === null || cents <= 0)
      return setError(
        "Informe um valor maior que zero. Use o formato 1.234,56",
      );
    const iso = parseDateBR(sDate);
    if (!iso) return setError("Data inválida. Use DD/MM/AAAA.");
    const row = {
      person_id: l.person_id,
      account_id: sAcc,
      amount_cents: cents,
      date: iso,
      description: sDesc.trim() || null,
      loan_installment_id: panel.instId,
    };
    const { error } =
      l.direction === "lent"
        ? await supabase.from("person_receipts").insert(row)
        : await supabase.from("person_payments").insert(row);
    if (error) return setError(friendlyError(error));
    setPanel(null);
    load();
  }

  function openInst(l: Loan, i: Inst | null, list: Inst[]) {
    resetLoan();
    setError("");
    if (i) {
      setXDue(formatDateBR(i.due_date));
      setXAmount(centsToInput(i.amount_cents));
    } else {
      const last = list[list.length - 1];
      setXDue(
        formatDateBR(last ? addMonthsKeepDay(last.due_date, 1) : todayISO()),
      );
      setXAmount("");
    }
    setPanel({ loanId: l.id, kind: "inst", instId: i ? i.id : null });
  }

  async function saveInst(list: Inst[]) {
    if (!panel || panel.kind !== "inst") return;
    setError("");
    const cents = parseMoneyToCents(xAmount);
    if (cents === null || cents <= 0)
      return setError(
        "Informe um valor maior que zero. Use o formato 1.234,56",
      );
    const iso = parseDateBR(xDue);
    if (!iso) return setError("Data inválida. Use DD/MM/AAAA.");
    const { error } = panel.instId
      ? await supabase
          .from("loan_installments")
          .update({ due_date: iso, amount_cents: cents })
          .eq("id", panel.instId)
      : await supabase.from("loan_installments").insert({
          loan_id: panel.loanId,
          number:
            (list.length ? Math.max(...list.map((x) => x.number)) : 0) + 1,
          due_date: iso,
          amount_cents: cents,
        });
    if (error) return setError(friendlyError(error));
    setPanel(null);
    load();
  }

  async function removeInst(i: Inst) {
    if (
      !(await confirmAction(
        `Excluir a parcela ${i.number} (${formatCents(i.amount_cents)})?`,
      ))
    )
      return;
    const { error } = await supabase
      .from("loan_installments")
      .delete()
      .eq("id", i.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  async function removeMove(m: Move) {
    if (
      !(await confirmAction(
        `Excluir o pagamento de ${formatCents(m.amount_cents)}?`,
      ))
    )
      return;
    const { error } = await supabase
      .from(m.src === "receipt" ? "person_receipts" : "person_payments")
      .delete()
      .eq("id", m.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  // ---------- formulário do empréstimo ----------
  const principalCents = parseMoneyToCents(lPrincipal);
  const totalCents =
    lTotal.trim() === "" ? principalCents : parseMoneyToCents(lTotal);
  const nCount = parseInt(lCount, 10);
  const preview =
    lMode === "new" &&
    principalCents &&
    totalCents &&
    totalCents >= principalCents &&
    Number.isInteger(nCount) &&
    nCount >= 1 &&
    nCount <= 360
      ? `${nCount}x de ${formatCents(Math.floor(totalCents / nCount))}` +
        (totalCents % nCount ? ` (a 1ª leva a diferença de centavos)` : "") +
        (totalCents > principalCents
          ? ` · juros de ${formatCents(totalCents - principalCents)}`
          : "")
      : "";

  const loanForm = (
    <Card>
      <Title>{lMode === "new" ? "Novo empréstimo" : "Editar empréstimo"}</Title>
      {lMode === "new" ? (
        <>
          <Muted>Sentido</Muted>
          <View style={wrap}>
            <Chip
              label="Eu emprestei (a receber)"
              selected={lDir === "lent"}
              onPress={() => setLDir("lent")}
            />
            <Chip
              label="Peguei emprestado (a pagar)"
              selected={lDir === "borrowed"}
              onPress={() => setLDir("borrowed")}
            />
          </View>
          <Muted>Pessoa</Muted>
          {people.filter((p) => !p.archived).length === 0 ? (
            <Muted>Cadastre a pessoa em Cadastros → Pessoas.</Muted>
          ) : (
            <View style={wrap}>
              {people
                .filter((p) => !p.archived)
                .map((p) => (
                  <Chip
                    key={p.id}
                    label={p.name}
                    selected={lPerson === p.id}
                    onPress={() => setLPerson(p.id)}
                  />
                ))}
            </View>
          )}
        </>
      ) : (
        <Muted>
          {lDir === "lent" ? "Emprestei para" : "Peguei emprestado de"}{" "}
          {personMap.get(lPerson) ?? ""} (a pessoa e o sentido não mudam depois
          de criado)
        </Muted>
      )}
      <Field
        label="Descrição"
        value={lDesc}
        onChangeText={setLDesc}
        placeholder="Ex.: Empréstimo para o carro"
      />
      <Field
        label="Valor emprestado (R$)"
        value={lPrincipal}
        onChangeText={setLPrincipal}
        placeholder="0,00"
        keyboardType="numbers-and-punctuation"
      />
      {lMode === "new" ? (
        <>
          <Field
            label="Total a devolver (R$). Vazio = igual ao emprestado"
            value={lTotal}
            onChangeText={setLTotal}
            placeholder="0,00"
            keyboardType="numbers-and-punctuation"
          />
          <Field
            label="Número de parcelas"
            value={lCount}
            onChangeText={setLCount}
            keyboardType="number-pad"
          />
        </>
      ) : null}
      <Field
        label="Data do empréstimo (DD/MM/AAAA)"
        value={lStart}
        onChangeText={setLStart}
        keyboardType="numbers-and-punctuation"
      />
      {lMode === "new" ? (
        <Field
          label="Primeiro vencimento (DD/MM/AAAA)"
          value={lFirst}
          onChangeText={setLFirst}
          keyboardType="numbers-and-punctuation"
        />
      ) : null}
      {preview ? <Muted>{preview}</Muted> : null}
      <Muted>Conta do empréstimo</Muted>
      <View style={wrap}>
        <Chip
          label="Não movimentar conta"
          selected={lAcc === null}
          onPress={() => setLAcc(null)}
        />
        {accounts
          .filter((a) => !a.archived || a.id === lAcc)
          .map((a) => (
            <Chip
              key={a.id}
              label={a.name}
              selected={lAcc === a.id}
              onPress={() => setLAcc(a.id)}
            />
          ))}
      </View>
      <Muted>
        Com uma conta escolhida, o valor movimenta o saldo dela na data do
        empréstimo: sai se você emprestou, entra se você pegou. Use "Não
        movimentar" para empréstimos que já existiam antes do app.
      </Muted>
      {lMode !== "new" ? (
        <Muted>
          As parcelas não mudam ao editar. Ajuste cada parcela dentro do
          empréstimo.
        </Muted>
      ) : null}
      <ErrorText message={error} />
      <Btn label="Salvar" onPress={saveLoan} />
      <Btn label="Cancelar" variant="outline" onPress={resetLoan} />
    </Card>
  );

  const shown = loans.filter((l) => (showArchived ? l.archived : !l.archived));

  return (
    <Screen>
      <Card>
        <Title>Empréstimos</Title>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: t.textMuted }}>
            Ainda a receber (eu emprestei)
          </Text>
          <Text style={{ color: t.success, fontWeight: "700" }}>
            {formatCents(totals.toReceive)}
          </Text>
        </View>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: t.textMuted }}>
            Ainda a pagar (peguei emprestado)
          </Text>
          <Text style={{ color: t.error, fontWeight: "700" }}>
            {formatCents(totals.toPay)}
          </Text>
        </View>
        <Muted>
          Empréstimos não são receita nem despesa. As parcelas aparecem no
          Planejamento, no Painel e na Simulação.
        </Muted>
      </Card>

      {lMode === "new" ? (
        loanForm
      ) : (
        <Btn label="+ Novo empréstimo" onPress={openNewLoan} />
      )}
      {lMode === null && panel === null ? <ErrorText message={error} /> : null}

      <View style={wrap}>
        <Chip
          label="Ativos"
          selected={!showArchived}
          onPress={() => setShowArchived(false)}
        />
        <Chip
          label="Arquivados"
          selected={showArchived}
          onPress={() => setShowArchived(true)}
        />
      </View>

      {shown.length === 0 ? (
        <Muted>Nenhum empréstimo neste filtro.</Muted>
      ) : null}

      {shown.map((l) => {
        if (lMode === l.id) return <View key={l.id}>{loanForm}</View>;
        const c = calc(l);
        const isOpen = open[l.id] ?? false;
        const pct =
          c.total > 0
            ? Math.min(100, Math.round((c.settled / c.total) * 100))
            : 0;
        const interest = c.total - l.principal_cents;
        const who = personMap.get(l.person_id) ?? "pessoa";
        return (
          <Card key={l.id}>
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                setSheet({
                  title: l.description,
                  subtitle: `${l.direction === "lent" ? "Emprestei para" : "Peguei emprestado de"} ${who}${
                    l.archived ? " · arquivado" : ""
                  }`,
                  amount: formatCents(l.principal_cents),
                  actions: [
                    {
                      label: "Editar",
                      icon: "create-outline",
                      onPress: () => editLoan(l),
                    },
                    {
                      label: l.archived ? "Reativar" : "Arquivar",
                      icon: l.archived
                        ? "arrow-undo-outline"
                        : "archive-outline",
                      onPress: () => toggleArchive(l),
                    },
                    {
                      label: "Excluir",
                      icon: "trash-outline",
                      danger: true,
                      onPress: () => removeLoan(l),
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
                  {l.description}
                </Text>
                <Muted>
                  {l.direction === "lent"
                    ? "Emprestei para"
                    : "Peguei emprestado de"}{" "}
                  {who} · {formatDateBR(l.start_date)}
                </Muted>
                <Muted>
                  Emprestado {formatCents(l.principal_cents)} · total a devolver{" "}
                  {formatCents(c.total)}
                  {interest > 0 ? ` · juros ${formatCents(interest)}` : ""}
                </Muted>
                {l.account_id ? (
                  <Muted>
                    Movimentou a conta {accMap.get(l.account_id) ?? ""}
                  </Muted>
                ) : null}
              </View>
              <View style={{ alignItems: "flex-end", gap: 2 }}>
                <Text style={{ color: t.text, fontWeight: "700" }}>
                  {formatCents(Math.max(c.rest, 0))}
                </Text>
                <Muted>
                  {l.direction === "lent" ? "a receber" : "a pagar"}
                </Muted>
              </View>
            </Pressable>

            <View style={{ gap: 4 }}>
              <View
                style={{
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: t.border,
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    height: 8,
                    width: `${pct}%`,
                    backgroundColor: t.primary,
                  }}
                />
              </View>
              <Muted>
                {pct}% {l.direction === "lent" ? "recebido" : "pago"} ·{" "}
                {formatCents(c.settled)} de {formatCents(c.total)}
              </Muted>
            </View>

            <View style={wrap}>
              <Btn
                small
                variant="outline"
                label={isOpen ? "Ocultar parcelas" : "Ver parcelas"}
                onPress={() => setOpen((o) => ({ ...o, [l.id]: !isOpen }))}
              />
            </View>

            {isOpen ? (
              <View style={{ gap: 8 }}>
                <Text style={{ color: t.text, fontWeight: "700" }}>
                  Parcelas
                </Text>
                {c.list.length === 0 ? <Muted>Nenhuma parcela.</Muted> : null}
                {c.list.map((i) => {
                  const got = c.mv
                    .filter((m) => m.installment_id === i.id)
                    .reduce((s, m) => s + m.amount_cents, 0);
                  const st = instStatus(
                    i.amount_cents,
                    got,
                    i.due_date,
                    l.direction,
                  );
                  const rest = i.amount_cents - got;
                  return (
                    <TapRow
                      key={i.id}
                      onPress={() =>
                        setSheet({
                          title: `Parcela ${i.number} · ${l.description}`,
                          subtitle: `Vence ${formatDateBR(i.due_date)} · ${st.text}`,
                          amount: formatCents(i.amount_cents),
                          actions: [
                            ...(rest > 0
                              ? [
                                  {
                                    label:
                                      l.direction === "lent"
                                        ? "Registrar recebimento"
                                        : "Registrar pagamento",
                                    icon: "cash-outline" as const,
                                    onPress: () => openSettle(l, i, rest),
                                  },
                                ]
                              : []),
                            {
                              label: "Editar parcela",
                              icon: "create-outline",
                              onPress: () => openInst(l, i, c.list),
                            },
                            {
                              label: "Excluir parcela",
                              icon: "trash-outline",
                              danger: true,
                              onPress: () => removeInst(i),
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
                            Parcela {i.number} · vence{" "}
                            {formatDateBR(i.due_date)}
                          </Text>
                          <Muted>
                            {l.direction === "lent" ? "Recebido" : "Pago"}{" "}
                            {formatCents(got)}
                          </Muted>
                        </View>
                        <View style={{ alignItems: "flex-end", gap: 2 }}>
                          <Text style={{ color: t.text, fontWeight: "700" }}>
                            {formatCents(i.amount_cents)}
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
                  );
                })}

                {panel && panel.loanId === l.id && panel.kind === "settle" ? (
                  <View
                    style={{
                      gap: 12,
                      borderTopWidth: 1,
                      borderTopColor: t.border,
                      paddingTop: 12,
                    }}
                  >
                    <Title>
                      {l.direction === "lent"
                        ? "Registrar recebimento"
                        : "Registrar pagamento"}
                    </Title>
                    <Muted>
                      {l.direction === "lent"
                        ? "Conta que recebeu"
                        : "Conta que pagou"}
                    </Muted>
                    <View style={wrap}>
                      {activeAccounts.map((a) => (
                        <Chip
                          key={a.id}
                          label={a.name}
                          selected={sAcc === a.id}
                          onPress={() => setSAcc(a.id)}
                        />
                      ))}
                    </View>
                    <Field
                      label="Valor (R$)"
                      value={sAmount}
                      onChangeText={setSAmount}
                      keyboardType="numbers-and-punctuation"
                    />
                    <Field
                      label="Data (DD/MM/AAAA)"
                      value={sDate}
                      onChangeText={setSDate}
                      keyboardType="numbers-and-punctuation"
                    />
                    <Field
                      label="Descrição (opcional)"
                      value={sDesc}
                      onChangeText={setSDesc}
                    />
                    <Muted>
                      Não é receita nem despesa: só move o saldo da conta.
                    </Muted>
                    <ErrorText message={error} />
                    <Btn
                      label="Salvar"
                      onPress={saveSettle}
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
                ) : null}

                {panel && panel.loanId === l.id && panel.kind === "inst" ? (
                  <View
                    style={{
                      gap: 12,
                      borderTopWidth: 1,
                      borderTopColor: t.border,
                      paddingTop: 12,
                    }}
                  >
                    <Title>
                      {panel.instId ? "Editar parcela" : "Nova parcela"}
                    </Title>
                    <Field
                      label="Vencimento (DD/MM/AAAA)"
                      value={xDue}
                      onChangeText={setXDue}
                      keyboardType="numbers-and-punctuation"
                    />
                    <Field
                      label="Valor (R$)"
                      value={xAmount}
                      onChangeText={setXAmount}
                      keyboardType="numbers-and-punctuation"
                    />
                    <ErrorText message={error} />
                    <Btn
                      label="Salvar parcela"
                      onPress={() => saveInst(c.list)}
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
                ) : null}

                {!panel || panel.loanId !== l.id ? (
                  <View style={wrap}>
                    <Btn
                      small
                      variant="outline"
                      label="+ Adicionar parcela"
                      onPress={() => openInst(l, null, c.list)}
                    />
                  </View>
                ) : null}

                <Text
                  style={{ color: t.text, fontWeight: "700", marginTop: 4 }}
                >
                  {l.direction === "lent" ? "Recebimentos" : "Pagamentos"}
                </Text>
                {c.mv.length === 0 ? (
                  <Muted>Nenhum registro ainda.</Muted>
                ) : null}
                {c.mv.map((m) => (
                  <TapRow
                    key={m.id}
                    onPress={() =>
                      setSheet({
                        title:
                          l.direction === "lent" ? "Recebimento" : "Pagamento",
                        subtitle: `${formatDateBR(m.date)} · ${accMap.get(m.account_id) ?? ""}`,
                        amount: formatCents(m.amount_cents),
                        actions: [
                          {
                            label: "Excluir",
                            icon: "trash-outline",
                            danger: true,
                            onPress: () => removeMove(m),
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
                        {formatDateBR(m.date)} ·{" "}
                        {accMap.get(m.account_id) ?? ""}
                        {m.description ? ` · ${m.description}` : ""}
                      </Text>
                      <Text
                        style={{
                          color: l.direction === "lent" ? t.success : t.error,
                          fontWeight: "600",
                        }}
                      >
                        {formatCents(m.amount_cents)}
                      </Text>
                    </View>
                  </TapRow>
                ))}
              </View>
            ) : null}
          </Card>
        );
      })}

      <ActionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </Screen>
  );
}
