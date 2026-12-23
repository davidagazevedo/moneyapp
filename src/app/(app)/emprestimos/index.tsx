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
  addMonthsKeepDay,
  centsToInput,
  formatCents,
  formatDateBR,
  friendlyError,
  parseDateBR,
  parseMoneyToCents,
  todayISO,
} from "@/utils";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { supabase } from "../../../../lib/supabase";

type Dir = "lent" | "borrowed";
type Role = "debtor" | "creditor" | "both";
type Loan = {
  id: string;
  person_id: string;
  direction: Dir;
  description: string;
  principal_cents: number;
  total_cents: number;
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
type Person = { id: string; name: string; archived: boolean; role: Role };
type Account = { id: string; name: string; archived: boolean };
type Panel =
  | { loanId: string; kind: "settle"; instId: string }
  | { loanId: string; kind: "inst"; instId: string | null }
  | { loanId: string; kind: "move"; moveId: string; src: "receipt" | "payment" }
  | { loanId: string; kind: "rebuild" }
  | null;

const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;

function eligible(people: Person[], dir: Dir): Person[] {
  return people.filter(
    (p) =>
      !p.archived &&
      (p.role === "both" ||
        p.role === (dir === "lent" ? "debtor" : "creditor")),
  );
}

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

  // painéis dentro do empréstimo
  const [panel, setPanel] = useState<Panel>(null);
  const [sAcc, setSAcc] = useState("");
  const [sAmount, setSAmount] = useState("");
  const [sDate, setSDate] = useState(formatDateBR(todayISO()));
  const [sDesc, setSDesc] = useState("");
  const [xDue, setXDue] = useState("");
  const [xAmount, setXAmount] = useState("");
  const [bCount, setBCount] = useState("1");
  const [bFirst, setBFirst] = useState(
    formatDateBR(addMonthsKeepDay(todayISO(), 1)),
  );

  useEffect(() => {
    if (openParam) setOpen((o) => ({ ...o, [openParam]: true }));
  }, [openParam]);

  const load = useCallback(async () => {
    const [ln, it, rc, pg, pe, ac] = await Promise.all([
      supabase
        .from("loans")
        .select(
          "id,person_id,direction,description,principal_cents,total_cents,account_id,start_date,archived",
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
      supabase.from("people").select("id,name,archived,role").order("name"),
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
    const sum = list.reduce((s, i) => s + i.amount_cents, 0);
    const settled = mv.reduce((s, m) => s + m.amount_cents, 0);
    const withMoves = new Set(mv.map((m) => m.installment_id));
    const keptSum = list
      .filter((i) => withMoves.has(i.id))
      .reduce((s, i) => s + i.amount_cents, 0);
    return { list, mv, sum, settled, rest: sum - settled, withMoves, keptSum };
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

  function pickDir(d: Dir) {
    setLDir(d);
    const list = eligible(people, d);
    if (!list.some((p) => p.id === lPerson)) setLPerson(list[0]?.id ?? "");
  }

  function openNewLoan() {
    resetLoan();
    setPanel(null);
    setLDir("lent");
    setLPerson(eligible(people, "lent")[0]?.id ?? "");
    setLMode("new");
  }

  function editLoan(l: Loan) {
    setPanel(null);
    setLMode(l.id);
    setLDir(l.direction);
    setLPerson(l.person_id);
    setLDesc(l.description);
    setLPrincipal(centsToInput(l.principal_cents));
    setLTotal(centsToInput(l.total_cents));
    setLStart(formatDateBR(l.start_date));
    setLAcc(l.account_id);
    setError("");
  }

  async function saveLoan() {
    setError("");
    if (!lPerson)
      return setError(
        "Escolha a pessoa. Ajuste o papel dela em Cadastros → Pessoas, se preciso.",
      );
    if (!lDesc.trim()) return setError("Informe a descrição do empréstimo.");
    const principal = parseMoneyToCents(lPrincipal);
    if (principal === null || principal <= 0)
      return setError("Informe o valor emprestado. Use o formato 1.234,56");
    const start = parseDateBR(lStart);
    if (!start) return setError("Data do empréstimo inválida. Use DD/MM/AAAA.");

    let total = principal;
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

    let count = 1;
    let first = start;
    if (lMode === "new") {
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
    const { error } = await supabase.rpc("save_loan", {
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
    resetLoan();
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
    const msg = `Excluir o empréstimo "${l.description}"? As parcelas saem do Planejamento, e o valor emprestado deixa de movimentar a conta. Recebimentos e pagamentos já feitos continuam registrados, só desvinculados.`;
    if (!(await confirmAction(msg))) return;
    const { error } = await supabase.from("loans").delete().eq("id", l.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  // ---------- recebimento / pagamento ----------
  function openSettle(l: Loan, i: Inst, rest: number) {
    resetLoan();
    setError("");
    setSAcc(l.account_id ?? activeAccounts[0]?.id ?? "");
    setSAmount(centsToInput(Math.max(rest, 0)));
    setSDate(formatDateBR(todayISO()));
    setSDesc(`${l.description} (${i.number})`);
    setPanel({ loanId: l.id, kind: "settle", instId: i.id });
  }

  function openEditMove(l: Loan, m: Move) {
    resetLoan();
    setError("");
    setSAcc(m.account_id);
    setSAmount(centsToInput(m.amount_cents));
    setSDate(formatDateBR(m.date));
    setSDesc(m.description ?? "");
    setPanel({ loanId: l.id, kind: "move", moveId: m.id, src: m.src });
  }

  async function savePayment() {
    if (!panel || (panel.kind !== "settle" && panel.kind !== "move")) return;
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
    const fields = {
      account_id: sAcc,
      amount_cents: cents,
      date: iso,
      description: sDesc.trim() || null,
    };
    let result;
    if (panel.kind === "move") {
      result = await supabase
        .from(panel.src === "receipt" ? "person_receipts" : "person_payments")
        .update(fields)
        .eq("id", panel.moveId);
    } else {
      const row = {
        ...fields,
        person_id: l.person_id,
        loan_installment_id: panel.instId,
      };
      result =
        l.direction === "lent"
          ? await supabase.from("person_receipts").insert(row)
          : await supabase.from("person_payments").insert(row);
    }
    if (result.error) return setError(friendlyError(result.error));
    setPanel(null);
    load();
  }

  async function removeMove(m: Move) {
    if (
      !(await confirmAction(
        `Excluir o registro de ${formatCents(m.amount_cents)}? O saldo da conta será ajustado.`,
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

  // ---------- parcelas ----------
  function openInst(i: Inst | null, l: Loan, list: Inst[]) {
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
    const msg = `Excluir a parcela ${i.number} (${formatCents(i.amount_cents)})? Recebimentos ou pagamentos dela ficam sem vínculo.`;
    if (!(await confirmAction(msg))) return;
    const { error } = await supabase
      .from("loan_installments")
      .delete()
      .eq("id", i.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  // ---------- refazer parcelas em aberto ----------
  function openRebuild(l: Loan, c: ReturnType<typeof calc>) {
    resetLoan();
    setError("");
    const rest = l.total_cents - c.keptSum;
    const openList = c.list.filter((i) => !c.withMoves.has(i.id));
    setBCount(String(rest > 0 ? Math.max(openList.length, 1) : 0));
    setBFirst(
      formatDateBR(
        openList.length
          ? openList[0].due_date
          : addMonthsKeepDay(todayISO(), 1),
      ),
    );
    setPanel({ loanId: l.id, kind: "rebuild" });
  }

  async function saveRebuild(l: Loan, c: ReturnType<typeof calc>) {
    setError("");
    const rest = l.total_cents - c.keptSum;
    const n = parseInt(bCount, 10);
    if (!Number.isInteger(n) || n < 0 || n > 360)
      return setError("As parcelas devem ser de 0 a 360.");
    if (rest < 0)
      return setError(
        "As parcelas que já têm movimento passam do total. Corrija o total ou o valor delas.",
      );
    if (rest > 0 && n === 0)
      return setError(
        `Ainda faltam ${formatCents(rest)}: informe quantas parcelas criar.`,
      );
    if (rest === 0 && n > 0)
      return setError(
        "Não falta nada: use 0 parcelas para apagar as que estão em aberto.",
      );
    let iso = todayISO();
    if (n > 0) {
      const f = parseDateBR(bFirst);
      if (!f)
        return setError(
          "Data do primeiro vencimento inválida. Use DD/MM/AAAA.",
        );
      iso = f;
    }
    const { error } = await supabase.rpc("rebuild_open_installments", {
      p_loan: l.id,
      p_count: n,
      p_first_due: iso,
    });
    if (error) return setError(friendlyError(error));
    setPanel(null);
    load();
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
        (totalCents % nCount ? " (a 1ª leva a diferença de centavos)" : "") +
        (totalCents > principalCents
          ? ` · juros de ${formatCents(totalCents - principalCents)}`
          : "")
      : "";

  const candidates = eligible(people, lDir);
  const editingLoan =
    lMode && lMode !== "new" ? loans.find((x) => x.id === lMode) : null;
  const editingSum = editingLoan ? calc(editingLoan).sum : 0;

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
              onPress={() => pickDir("lent")}
            />
            <Chip
              label="Peguei emprestado (a pagar)"
              selected={lDir === "borrowed"}
              onPress={() => pickDir("borrowed")}
            />
          </View>
          <Muted>{lDir === "lent" ? "Quem me deve" : "De quem peguei"}</Muted>
          {candidates.length === 0 ? (
            <Muted>
              Nenhum cadastro com o papel{" "}
              {lDir === "lent" ? '"Me deve"' : '"Eu devo"'} ou "Ambos". Cadastre
              ou ajuste em Cadastros → Pessoas.
            </Muted>
          ) : (
            <View style={wrap}>
              {candidates.map((p) => (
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
        label={
          lDir === "lent"
            ? "Valor que saiu da conta (emprestado)"
            : "Valor que entrou na conta (recebido)"
        }
        value={lPrincipal}
        onChangeText={setLPrincipal}
        placeholder="0,00"
        keyboardType="numbers-and-punctuation"
      />
      <Field
        label="Total a devolver (soma das parcelas). Vazio = igual ao valor emprestado"
        value={lTotal}
        onChangeText={setLTotal}
        placeholder="0,00"
        keyboardType="numbers-and-punctuation"
      />
      {lMode === "new" ? (
        <Field
          label="Número de parcelas"
          value={lCount}
          onChangeText={setLCount}
          keyboardType="number-pad"
        />
      ) : (
        <Muted>
          Soma atual das parcelas: {formatCents(editingSum)}. Mudar o total aqui
          não altera as parcelas: depois use "Refazer parcelas em aberto".
        </Muted>
      )}
      <DateField
        label="Data do empréstimo"
        value={lStart}
        onChange={setLStart}
      />
      {lMode === "new" ? (
        <DateField
          label="Primeiro vencimento"
          value={lFirst}
          onChange={setLFirst}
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
        Com uma conta escolhida, o valor emprestado movimenta o saldo dela na
        data do empréstimo: sai se você emprestou, entra se você pegou. Use "Não
        movimentar" para empréstimos que já existiam antes do app. O juros é só
        informativo e não vira despesa.
      </Muted>
      <ErrorText message={error} />
      <Btn label="Salvar" onPress={saveLoan} />
      <Btn label="Cancelar" variant="outline" onPress={resetLoan} />
    </Card>
  );

  function paymentForm(l: Loan, title: string) {
    return (
      <View
        style={{
          gap: 12,
          borderTopWidth: 1,
          borderTopColor: t.border,
          paddingTop: 12,
        }}
      >
        <Title>{title}</Title>
        <Muted>
          {l.direction === "lent" ? "Conta que recebeu" : "Conta que pagou"}
        </Muted>
        <View style={wrap}>
          {accounts
            .filter((a) => !a.archived || a.id === sAcc)
            .map((a) => (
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
        <DateField label="Data" value={sDate} onChange={setSDate} />
        <Field
          label="Descrição (opcional)"
          value={sDesc}
          onChangeText={setSDesc}
        />
        <Muted>Não é receita nem despesa: só move o saldo da conta.</Muted>
        <ErrorText message={error} />
        <Btn
          label="Salvar"
          onPress={savePayment}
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
    );
  }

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
          Planejamento, no Painel e na Simulação. Toque num empréstimo para ver
          as parcelas.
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
          c.sum > 0 ? Math.min(100, Math.round((c.settled / c.sum) * 100)) : 0;
        const interest = l.total_cents - l.principal_cents;
        const diff = l.total_cents - c.sum;
        const who = personMap.get(l.person_id) ?? "pessoa";
        const word =
          l.direction === "lent" ? "Emprestei para" : "Peguei emprestado de";
        const openInstList = c.list.filter((i) => !c.withMoves.has(i.id));
        const restTotal = l.total_cents - c.keptSum;
        return (
          <Card key={l.id}>
            <View
              style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}
            >
              <Pressable
                accessibilityRole="button"
                onPress={() => setOpen((o) => ({ ...o, [l.id]: !isOpen }))}
                style={{ flex: 1, gap: 6 }}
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
                      style={{ color: t.text, fontWeight: "700", fontSize: 16 }}
                    >
                      {l.description}
                    </Text>
                    <Muted>
                      {word} {who} · {formatDateBR(l.start_date)}
                      {l.archived ? " · arquivado" : ""}
                    </Muted>
                    <Muted>
                      {l.direction === "lent"
                        ? "Saiu da conta"
                        : "Entrou na conta"}{" "}
                      {formatCents(l.principal_cents)} · total a devolver{" "}
                      {formatCents(l.total_cents)}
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
                </View>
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
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <Muted>
                    {pct}% {l.direction === "lent" ? "recebido" : "pago"} ·{" "}
                    {c.list.length}{" "}
                    {c.list.length === 1 ? "parcela" : "parcelas"}
                  </Muted>
                  <Ionicons
                    name={isOpen ? "chevron-up" : "chevron-down"}
                    size={18}
                    color={t.textMuted}
                  />
                </View>
              </Pressable>
              <Pressable
                accessibilityLabel="Opções do empréstimo"
                hitSlop={8}
                onPress={() =>
                  setSheet({
                    title: l.description,
                    subtitle: `${word} ${who}${l.archived ? " · arquivado" : ""}`,
                    amount: formatCents(l.total_cents),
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
                style={{ padding: 6 }}
              >
                <Ionicons
                  name="ellipsis-horizontal"
                  size={20}
                  color={t.textMuted}
                />
              </Pressable>
            </View>

            {isOpen ? (
              <View
                style={{
                  gap: 8,
                  borderTopWidth: 1,
                  borderTopColor: t.border,
                  paddingTop: 10,
                }}
              >
                {diff !== 0 ? (
                  <View style={{ gap: 8 }}>
                    <Text style={{ color: t.error, fontWeight: "600" }}>
                      A soma das parcelas ({formatCents(c.sum)}){" "}
                      {diff > 0 ? "está abaixo" : "está acima"} do total
                      combinado ({formatCents(l.total_cents)}) em{" "}
                      {formatCents(Math.abs(diff))}.
                    </Text>
                    <Muted>
                      Refaça as parcelas em aberto para fechar a conta, ou edite
                      o empréstimo para corrigir o total.
                    </Muted>
                  </View>
                ) : null}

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
                  const done = got >= i.amount_cents;
                  if (
                    panel &&
                    panel.loanId === l.id &&
                    panel.kind === "inst" &&
                    panel.instId === i.id
                  ) {
                    return (
                      <View
                        key={i.id}
                        style={{
                          gap: 12,
                          borderTopWidth: 1,
                          borderTopColor: t.border,
                          paddingTop: 12,
                        }}
                      >
                        <Title>Editar parcela {i.number}</Title>
                        {got > 0 ? (
                          <Muted>
                            Esta parcela já tem{" "}
                            {l.direction === "lent"
                              ? "recebimento"
                              : "pagamento"}
                            . Mudar valor ou data não altera o movimento da
                            conta: para corrigir o saldo, edite o registro
                            abaixo.
                          </Muted>
                        ) : null}
                        <DateField
                          label="Vencimento"
                          value={xDue}
                          onChange={setXDue}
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
                    );
                  }

                  return (
                    <View key={i.id}>
                      <View
                        style={
                          done
                            ? {
                                backgroundColor: t.success + "1A",
                                borderLeftWidth: 4,
                                borderLeftColor: t.success,
                                borderRadius: 8,
                                paddingLeft: 8,
                                marginTop: 4,
                              }
                            : undefined
                        }
                      >
                        <TapRow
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
                                  onPress: () => openInst(i, l, c.list),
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
                              <Text
                                style={{
                                  color: done ? t.success : t.text,
                                  fontWeight: "600",
                                }}
                              >
                                Parcela {i.number} · vence{" "}
                                {formatDateBR(i.due_date)}
                              </Text>
                              <Muted>
                                {l.direction === "lent" ? "Recebido" : "Pago"}{" "}
                                {formatCents(got)}
                              </Muted>
                            </View>
                            <View style={{ alignItems: "flex-end", gap: 2 }}>
                              <Text
                                style={{
                                  color: done ? t.success : t.text,
                                  fontWeight: "700",
                                }}
                              >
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
                      </View>
                      {panel &&
                      panel.loanId === l.id &&
                      panel.kind === "settle" &&
                      panel.instId === i.id
                        ? paymentForm(
                            l,
                            l.direction === "lent"
                              ? "Registrar recebimento"
                              : "Registrar pagamento",
                          )
                        : null}
                    </View>
                  );
                })}

                {panel &&
                panel.loanId === l.id &&
                panel.kind === "inst" &&
                panel.instId === null ? (
                  <View
                    style={{
                      gap: 12,
                      borderTopWidth: 1,
                      borderTopColor: t.border,
                      paddingTop: 12,
                    }}
                  >
                    <Title>Nova parcela</Title>
                    <DateField
                      label="Vencimento"
                      value={xDue}
                      onChange={setXDue}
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

                {panel && panel.loanId === l.id && panel.kind === "rebuild" ? (
                  <View
                    style={{
                      gap: 12,
                      borderTopWidth: 1,
                      borderTopColor: t.border,
                      paddingTop: 12,
                    }}
                  >
                    <Title>Refazer parcelas em aberto</Title>
                    <Muted>
                      Total combinado {formatCents(l.total_cents)} · parcelas
                      com movimento (mantidas) {formatCents(c.keptSum)} · falta
                      distribuir {formatCents(restTotal)}.
                    </Muted>
                    <Muted>
                      As {openInstList.length}{" "}
                      {openInstList.length === 1
                        ? "parcela em aberto será apagada"
                        : "parcelas em aberto serão apagadas"}{" "}
                      e substituídas pelas novas.
                    </Muted>
                    <Field
                      label="Quantas parcelas novas? (0 só apaga)"
                      value={bCount}
                      onChangeText={setBCount}
                      keyboardType="number-pad"
                    />
                    <DateField
                      label="Primeiro vencimento"
                      value={bFirst}
                      onChange={setBFirst}
                    />
                    {(() => {
                      const n = parseInt(bCount, 10);
                      return restTotal > 0 &&
                        Number.isInteger(n) &&
                        n >= 1 &&
                        n <= 360 ? (
                        <Muted>
                          {n}x de {formatCents(Math.floor(restTotal / n))}
                          {restTotal % n
                            ? " (a 1ª leva a diferença de centavos)"
                            : ""}
                        </Muted>
                      ) : null;
                    })()}
                    <ErrorText message={error} />
                    <Btn
                      label="Refazer parcelas"
                      onPress={() => saveRebuild(l, c)}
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
                      onPress={() => openInst(null, l, c.list)}
                    />
                    <Btn
                      small
                      variant={diff !== 0 ? "primary" : "outline"}
                      label="Refazer parcelas em aberto"
                      onPress={() => openRebuild(l, c)}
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
                {c.mv.map((m) => {
                  if (
                    panel &&
                    panel.loanId === l.id &&
                    panel.kind === "move" &&
                    panel.moveId === m.id
                  )
                    return (
                      <View key={m.id}>
                        {paymentForm(l, "Editar registro")}
                      </View>
                    );
                  const instNo = c.list.find(
                    (i) => i.id === m.installment_id,
                  )?.number;
                  const sub = `${formatDateBR(m.date)} · ${accMap.get(m.account_id) ?? ""}${
                    instNo ? ` · parcela ${instNo}` : ""
                  }${m.description ? ` · ${m.description}` : ""}`;
                  return (
                    <TapRow
                      key={m.id}
                      onPress={() =>
                        setSheet({
                          title:
                            l.direction === "lent"
                              ? "Recebimento"
                              : "Pagamento",
                          subtitle: sub,
                          amount: formatCents(m.amount_cents),
                          actions: [
                            {
                              label: "Editar",
                              icon: "create-outline",
                              onPress: () => openEditMove(l, m),
                            },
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
                        <Text style={{ color: t.text, flex: 1 }}>{sub}</Text>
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
                  );
                })}
              </View>
            ) : null}
          </Card>
        );
      })}

      <ActionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </Screen>
  );
}
