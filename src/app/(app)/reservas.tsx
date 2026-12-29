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
  monthStartISO,
  parseDateBR,
  parseMoneyToCents,
  todayISO,
} from "@/utils";
import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { supabase } from "../../../lib/supabase";

type Kind = "reserve" | "investment";
type MoveKind = "deposit" | "withdrawal" | "yield";
type Reserve = {
  id: string;
  name: string;
  kind: Kind;
  initial_balance_cents: number;
  goal_cents: number | null;
  goal_date: string | null;
  archived: boolean;
  balance_cents: number;
};
type Account = { id: string; name: string; archived: boolean };
type Move = {
  id: string;
  reserve_id: string;
  kind: MoveKind;
  account_id: string | null;
  amount_cents: number;
  date: string;
  description: string | null;
};
type Planned = {
  planned_deposit_id: string;
  reserve_id: string;
  description: string;
  planned_date: string;
  planned_cents: number;
  realized_cents: number;
};
type Panel = {
  reserveId: string;
  mode: "deposit" | "withdrawal" | "yield" | "plan";
} | null;

const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;
const kindLabel = (k: Kind) => (k === "reserve" ? "Reserva" : "Investimento");
const moveLabel: Record<MoveKind, string> = {
  deposit: "Aporte",
  withdrawal: "Resgate",
  yield: "Rendimento",
};

function monthsUntil(iso: string): number {
  const [y, m] = iso.split("-").map(Number);
  const [cy, cm] = monthStartISO(todayISO()).split("-").map(Number);
  return y * 12 + m - (cy * 12 + cm);
}

export default function Reservas() {
  const t = useTheme();
  const [reserves, setReserves] = useState<Reserve[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [moves, setMoves] = useState<Move[]>([]);
  const [planned, setPlanned] = useState<Planned[]>([]);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [sheet, setSheet] = useState<SheetState>(null);

  // formulário da reserva: null (fechado) | "new" | id em edição
  const [rMode, setRMode] = useState<string | null>(null);
  const [rName, setRName] = useState("");
  const [rKind, setRKind] = useState<Kind>("reserve");
  const [rInitial, setRInitial] = useState("");
  const [rGoal, setRGoal] = useState("");
  const [rGoalDate, setRGoalDate] = useState("");

  // painel de movimento ou de aportes previstos
  const [panel, setPanel] = useState<Panel>(null);
  const [mAccount, setMAccount] = useState("");
  const [mAmount, setMAmount] = useState("");
  const [mDate, setMDate] = useState(formatDateBR(todayISO()));
  const [mDesc, setMDesc] = useState("");
  const [mPlanned, setMPlanned] = useState<string | null>(null);
  const [pRepeat, setPRepeat] = useState("12");

  const load = useCallback(async () => {
    const [rs, bl, ac, mv, pl] = await Promise.all([
      supabase
        .from("reserves")
        .select(
          "id,name,kind,initial_balance_cents,goal_cents,goal_date,archived",
        )
        .order("archived")
        .order("name"),
      supabase.from("reserve_balances").select("reserve_id,balance_cents"),
      supabase.from("accounts").select("id,name,archived").order("name"),
      supabase
        .from("reserve_movements")
        .select("id,reserve_id,kind,account_id,amount_cents,date,description")
        .order("date", { ascending: false })
        .order("created_at", { ascending: false }),
      supabase
        .from("planned_deposits_vs_actual")
        .select(
          "planned_deposit_id,reserve_id,description,planned_date,planned_cents,realized_cents",
        )
        .order("planned_date"),
    ]);
    const err = rs.error ?? bl.error ?? ac.error ?? mv.error ?? pl.error;
    if (err) return setError(friendlyError(err));
    const bal = new Map(
      (bl.data as { reserve_id: string; balance_cents: number }[]).map((b) => [
        b.reserve_id,
        b.balance_cents,
      ]),
    );
    setReserves(
      (rs.data as Omit<Reserve, "balance_cents">[]).map((r) => ({
        ...r,
        balance_cents: bal.get(r.id) ?? r.initial_balance_cents,
      })),
    );
    setAccounts(ac.data as Account[]);
    setMoves(mv.data as Move[]);
    setPlanned(pl.data as Planned[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.archived),
    [accounts],
  );
  const accMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts],
  );

  const totals = useMemo(() => {
    let reserve = 0;
    let invest = 0;
    for (const r of reserves) {
      if (r.archived) continue;
      if (r.kind === "reserve") reserve += r.balance_cents;
      else invest += r.balance_cents;
    }
    return { reserve, invest };
  }, [reserves]);

  // ---------- reserva ----------
  function resetReserve() {
    setRMode(null);
    setRName("");
    setRKind("reserve");
    setRInitial("");
    setRGoal("");
    setRGoalDate("");
    setError("");
  }

  function editReserve(r: Reserve) {
    setPanel(null);
    setRMode(r.id);
    setRName(r.name);
    setRKind(r.kind);
    setRInitial(centsToInput(r.initial_balance_cents));
    setRGoal(r.goal_cents === null ? "" : centsToInput(r.goal_cents));
    setRGoalDate(r.goal_date ? formatDateBR(r.goal_date) : "");
    setError("");
  }

  async function saveReserve() {
    setError("");
    if (!rName.trim()) return setError("Informe o nome.");
    const initial = rInitial.trim() === "" ? 0 : parseMoneyToCents(rInitial);
    if (initial === null || initial < 0)
      return setError("Saldo inicial inválido. Use o formato 1.234,56");
    let goal: number | null = null;
    if (rGoal.trim() !== "") {
      goal = parseMoneyToCents(rGoal);
      if (goal === null || goal <= 0)
        return setError("Meta inválida. Use o formato 1.234,56");
    }
    let goalDate: string | null = null;
    if (rGoalDate.trim() !== "") {
      goalDate = parseDateBR(rGoalDate);
      if (!goalDate) return setError("Prazo inválido. Use DD/MM/AAAA.");
    }
    const payload = {
      name: rName.trim(),
      kind: rKind,
      initial_balance_cents: initial,
      goal_cents: goal,
      goal_date: goalDate,
    };
    const { error } =
      rMode === "new"
        ? await supabase.from("reserves").insert(payload)
        : await supabase.from("reserves").update(payload).eq("id", rMode!);
    if (error) return setError(friendlyError(error));
    resetReserve();
    load();
  }

  async function toggleArchive(r: Reserve) {
    const { error } = await supabase
      .from("reserves")
      .update({ archived: !r.archived })
      .eq("id", r.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  async function removeReserve(r: Reserve) {
    if (!(await confirmAction(`Excluir "${r.name}"?`))) return;
    const { error } = await supabase.from("reserves").delete().eq("id", r.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  // ---------- movimentos ----------
  function openPanel(
    r: Reserve,
    mode: "deposit" | "withdrawal" | "yield" | "plan",
  ) {
    resetReserve();
    setError("");
    setMAccount(activeAccounts[0]?.id ?? "");
    setMAmount("");
    setMDate(formatDateBR(todayISO()));
    setMDesc("");
    setMPlanned(null);
    setPRepeat("12");
    setOpen((o) => ({ ...o, [r.id]: true }));
    setPanel({ reserveId: r.id, mode });
  }

  function pickPlanned(p: Planned) {
    if (mPlanned === p.planned_deposit_id) return setMPlanned(null);
    setMPlanned(p.planned_deposit_id);
    if (!mDesc.trim()) setMDesc(p.description);
    const rest = p.planned_cents - p.realized_cents;
    if (!mAmount.trim() && rest > 0) setMAmount(centsToInput(rest));
  }

  async function savePanel() {
    if (!panel) return;
    setError("");
    const cents = parseMoneyToCents(mAmount);
    if (cents === null || cents <= 0)
      return setError(
        "Informe um valor maior que zero. Use o formato 1.234,56",
      );
    const iso = parseDateBR(mDate);
    if (!iso) return setError("Data inválida. Use DD/MM/AAAA.");

    if (panel.mode === "plan") {
      if (!mDesc.trim())
        return setError("Informe a descrição do aporte previsto.");
      const n = parseInt(pRepeat, 10);
      if (!Number.isInteger(n) || n < 1 || n > 120)
        return setError("Repetição deve ser entre 1 e 120 meses.");
      const rows = Array.from({ length: n }, (_, k) => ({
        reserve_id: panel.reserveId,
        account_id: mAccount || null,
        planned_date: addMonthsKeepDay(iso, k),
        amount_cents: cents,
        description: mDesc.trim(),
      }));
      const { error } = await supabase
        .from("planned_reserve_deposits")
        .insert(rows);
      if (error) return setError(friendlyError(error));
    } else {
      if (panel.mode === "withdrawal" && !mAccount)
        return setError("Escolha a conta que recebe o resgate.");
      const { error } = await supabase.from("reserve_movements").insert({
        reserve_id: panel.reserveId,
        kind: panel.mode,
        account_id: panel.mode === "yield" ? null : mAccount || null,
        amount_cents: cents,
        date: iso,
        description: mDesc.trim() || null,
        planned_deposit_id:
          panel.mode === "deposit" && mAccount ? mPlanned : null,
      });
      if (error) return setError(friendlyError(error));
    }
    setPanel(null);
    load();
  }

  async function removeMove(m: Move) {
    if (
      !(await confirmAction(
        `Excluir o ${moveLabel[m.kind].toLowerCase()} de ${formatCents(m.amount_cents)}?`,
      ))
    )
      return;
    const { error } = await supabase
      .from("reserve_movements")
      .delete()
      .eq("id", m.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  async function removePlanned(p: Planned) {
    const msg = `Excluir o aporte previsto "${p.description}"? Os aportes já feitos serão mantidos, apenas desvinculados.`;
    if (!(await confirmAction(msg))) return;
    const { error } = await supabase
      .from("planned_reserve_deposits")
      .delete()
      .eq("id", p.planned_deposit_id);
    if (error) setError(friendlyError(error));
    else load();
  }

  // ---------- formulários ----------
  const reserveForm = (
    <Card>
      <Title>
        {rMode === "new" ? "Nova reserva ou investimento" : "Editar"}
      </Title>
      <Field
        label="Nome"
        value={rName}
        onChangeText={setRName}
        placeholder="Ex.: Reserva de emergência"
      />
      <View style={wrap}>
        <Chip
          label="Reserva"
          selected={rKind === "reserve"}
          onPress={() => setRKind("reserve")}
        />
        <Chip
          label="Investimento"
          selected={rKind === "investment"}
          onPress={() => setRKind("investment")}
        />
      </View>
      <Field
        label="Saldo inicial (R$)"
        value={rInitial}
        onChangeText={setRInitial}
        placeholder="0,00"
        keyboardType="numbers-and-punctuation"
      />
      <Field
        label="Meta (R$, opcional)"
        value={rGoal}
        onChangeText={setRGoal}
        placeholder="30.000,00"
        keyboardType="numbers-and-punctuation"
      />

      <DateField
        label="Prazo da meta (opcional)"
        value={rGoalDate}
        onChange={setRGoalDate}
      />

      <ErrorText message={error} />
      <Btn label="Salvar" onPress={saveReserve} />
      <Btn label="Cancelar" variant="outline" onPress={resetReserve} />
    </Card>
  );

  function panelForm(r: Reserve) {
    if (!panel || panel.reserveId !== r.id) return null;
    const mode = panel.mode;
    const title =
      mode === "plan"
        ? "Prever aportes"
        : mode === "yield"
          ? "Registrar rendimento"
          : mode === "deposit"
            ? "Novo aporte"
            : "Novo resgate";
    const options = planned.filter(
      (p) => p.reserve_id === r.id && p.realized_cents < p.planned_cents,
    );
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
        {mode !== "yield" ? (
          <>
            <Muted>
              {mode === "withdrawal"
                ? "Conta que recebe o resgate"
                : mode === "plan"
                  ? "Conta (opcional)"
                  : 'Conta que faz o aporte (ou "Sem conta" se o dinheiro veio de fora)'}
            </Muted>
            {activeAccounts.length === 0 && mode !== "deposit" ? (
              <Muted>Cadastre uma conta primeiro.</Muted>
            ) : (
              <View style={wrap}>
                {mode === "plan" ? (
                  <Chip
                    label="Sem conta"
                    selected={mAccount === ""}
                    onPress={() => setMAccount("")}
                  />
                ) : null}
                {mode === "deposit" ? (
                  <Chip
                    label="Sem conta (dinheiro de fora)"
                    selected={mAccount === ""}
                    onPress={() => {
                      setMAccount("");
                      setMPlanned(null);
                    }}
                  />
                ) : null}
                {activeAccounts.map((a) => (
                  <Chip
                    key={a.id}
                    label={a.name}
                    selected={mAccount === a.id}
                    onPress={() => setMAccount(a.id)}
                  />
                ))}
              </View>
            )}
          </>
        ) : null}
        <Field
          label={mode === "plan" ? "Valor previsto por mês (R$)" : "Valor (R$)"}
          value={mAmount}
          onChangeText={setMAmount}
          placeholder="0,00"
          keyboardType="numbers-and-punctuation"
        />

        <DateField
          label={mode === "plan" ? "Data do primeiro aporte" : "Data"}
          value={mDate}
          onChange={setMDate}
        />

        <Field
          label={mode === "plan" ? "Descrição" : "Descrição (opcional)"}
          value={mDesc}
          onChangeText={setMDesc}
          placeholder={mode === "plan" ? "Ex.: Aporte mensal" : ""}
        />
        {mode === "plan" ? (
          <Field
            label="Repetir por quantos meses? (1 = só este)"
            value={pRepeat}
            onChangeText={setPRepeat}
            keyboardType="number-pad"
          />
        ) : null}
        {mode === "deposit" && mAccount !== "" ? (
          <>
            <Muted>Cumpre qual aporte previsto? (opcional)</Muted>
            {options.length === 0 ? (
              <Muted>Nenhum aporte previsto pendente.</Muted>
            ) : (
              <View style={wrap}>
                {options.map((p) => (
                  <Chip
                    key={p.planned_deposit_id}
                    label={`${formatDateBR(p.planned_date).slice(0, 5)} · ${p.description} · ${formatCents(p.planned_cents - p.realized_cents)}`}
                    selected={mPlanned === p.planned_deposit_id}
                    onPress={() => pickPlanned(p)}
                  />
                ))}
              </View>
            )}
          </>
        ) : null}
        {mode === "deposit" && mAccount === "" ? (
          <Muted>
            Aporte de fora: aumenta a reserva e não movimenta nenhuma conta
            bancária.
          </Muted>
        ) : null}
        <ErrorText message={error} />
        <Btn label="Salvar" onPress={savePanel} />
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
    <Screen>
      <Card>
        <Title>Resumo</Title>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: t.textMuted }}>Em reservas</Text>
          <Text style={{ color: t.text, fontWeight: "600" }}>
            {formatCents(totals.reserve)}
          </Text>
        </View>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: t.textMuted }}>Em investimentos</Text>
          <Text style={{ color: t.text, fontWeight: "600" }}>
            {formatCents(totals.invest)}
          </Text>
        </View>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: t.text, fontWeight: "700" }}>
            Total guardado
          </Text>
          <Text style={{ color: t.text, fontWeight: "700" }}>
            {formatCents(totals.reserve + totals.invest)}
          </Text>
        </View>
        <Muted>
          Aportes e resgates movem dinheiro entre conta e reserva e não contam
          como despesa. Um aporte sem conta (dinheiro de fora) só aumenta a
          reserva.
        </Muted>
      </Card>

      {rMode === "new" ? (
        reserveForm
      ) : (
        <Btn
          label="+ Nova reserva ou investimento"
          onPress={() => {
            resetReserve();
            setPanel(null);
            setRMode("new");
          }}
        />
      )}
      {rMode === null ? (
        <ErrorText message={panel === null ? error : ""} />
      ) : null}

      {reserves.length === 0 ? (
        <Muted>Nenhuma reserva cadastrada ainda.</Muted>
      ) : null}

      {reserves.map((r) => {
        if (rMode === r.id) return <View key={r.id}>{reserveForm}</View>;
        const isOpen = open[r.id] ?? false;
        const pct = r.goal_cents
          ? Math.min(100, Math.round((r.balance_cents / r.goal_cents) * 100))
          : null;
        const missing = r.goal_cents
          ? Math.max(0, r.goal_cents - r.balance_cents)
          : 0;
        let hint = "";
        if (r.goal_cents && missing > 0 && r.goal_date) {
          const n = monthsUntil(r.goal_date);
          hint =
            n >= 1
              ? `Para chegar na meta até ${formatDateBR(r.goal_date)}: ${formatCents(Math.ceil(missing / n))} por mês durante ${n} ${n === 1 ? "mês" : "meses"} (sem contar rendimentos).`
              : `O prazo da meta (${formatDateBR(r.goal_date)}) já chegou. Faltam ${formatCents(missing)}.`;
        }
        const rMoves = moves.filter((m) => m.reserve_id === r.id);
        const rPlanned = planned.filter(
          (p) =>
            p.reserve_id === r.id &&
            (p.realized_cents < p.planned_cents ||
              p.planned_date >= monthStartISO(todayISO())),
        );
        return (
          <Card key={r.id}>
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                setSheet({
                  title: r.name,
                  subtitle: `${kindLabel(r.kind)}${r.archived ? " · arquivada" : ""}`,
                  amount: formatCents(r.balance_cents),
                  actions: [
                    {
                      label: "Editar",
                      icon: "create-outline",
                      onPress: () => editReserve(r),
                    },
                    {
                      label: r.archived ? "Reativar" : "Arquivar",
                      icon: r.archived
                        ? "arrow-undo-outline"
                        : "archive-outline",
                      onPress: () => toggleArchive(r),
                    },
                    {
                      label: "Excluir",
                      icon: "trash-outline",
                      danger: true,
                      onPress: () => removeReserve(r),
                    },
                  ],
                })
              }
              style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={{ color: t.text, fontWeight: "700", fontSize: 16 }}
                >
                  {r.name}
                  {r.archived ? " (arquivada)" : ""}
                </Text>
                <Muted>
                  {kindLabel(r.kind)} · toque para editar, arquivar ou excluir
                </Muted>
              </View>
              <Text style={{ color: t.text, fontWeight: "700", fontSize: 16 }}>
                {formatCents(r.balance_cents)}
              </Text>
              <Ionicons
                name="ellipsis-horizontal"
                size={18}
                color={t.textMuted}
              />
            </Pressable>

            {r.goal_cents ? (
              <View style={{ gap: 6 }}>
                <View
                  style={{
                    height: 10,
                    borderRadius: 5,
                    backgroundColor: t.border,
                    overflow: "hidden",
                  }}
                >
                  <View
                    style={{
                      height: 10,
                      width: `${pct}%`,
                      backgroundColor: t.primary,
                    }}
                  />
                </View>
                <Muted>
                  {pct}% da meta de {formatCents(r.goal_cents)}
                  {missing > 0
                    ? ` · faltam ${formatCents(missing)}`
                    : " · meta atingida"}
                </Muted>
                {hint ? <Muted>{hint}</Muted> : null}
              </View>
            ) : null}

            {!r.archived ? (
              <View style={wrap}>
                <Btn
                  small
                  label="Aporte"
                  onPress={() => openPanel(r, "deposit")}
                />
                <Btn
                  small
                  variant="outline"
                  label="Resgate"
                  onPress={() => openPanel(r, "withdrawal")}
                />
                <Btn
                  small
                  variant="outline"
                  label="Rendimento"
                  onPress={() => openPanel(r, "yield")}
                />
                <Btn
                  small
                  variant="outline"
                  label="Prever aportes"
                  onPress={() => openPanel(r, "plan")}
                />
              </View>
            ) : null}

            {panelForm(r)}

            <View style={wrap}>
              <Btn
                small
                variant="outline"
                label={isOpen ? "Ocultar histórico" : "Ver histórico"}
                onPress={() => setOpen((o) => ({ ...o, [r.id]: !isOpen }))}
              />
            </View>

            {isOpen ? (
              <View
                style={{
                  gap: 10,
                  borderTopWidth: 1,
                  borderTopColor: t.border,
                  paddingTop: 12,
                }}
              >
                <Text style={{ color: t.text, fontWeight: "700" }}>
                  Aportes previstos
                </Text>
                {rPlanned.length === 0 ? (
                  <Muted>Nenhum aporte previsto.</Muted>
                ) : null}
                {rPlanned.map((p) => (
                  <TapRow
                    key={p.planned_deposit_id}
                    onPress={() =>
                      setSheet({
                        title: p.description,
                        subtitle: formatDateBR(p.planned_date),
                        amount: `${formatCents(p.realized_cents)} de ${formatCents(p.planned_cents)}`,
                        actions: [
                          {
                            label: "Excluir previsto",
                            icon: "trash-outline",
                            danger: true,
                            onPress: () => removePlanned(p),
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
                        {formatDateBR(p.planned_date)} · {p.description}
                      </Text>
                      <Text style={{ color: t.textMuted }}>
                        {formatCents(p.realized_cents)} /{" "}
                        {formatCents(p.planned_cents)}
                      </Text>
                    </View>
                  </TapRow>
                ))}

                <Text
                  style={{ color: t.text, fontWeight: "700", marginTop: 4 }}
                >
                  Movimentos
                </Text>
                {rMoves.length === 0 ? <Muted>Nenhum movimento.</Muted> : null}
                {rMoves.map((m) => (
                  <TapRow
                    key={m.id}
                    onPress={() =>
                      setSheet({
                        title: moveLabel[m.kind],
                        subtitle: `${formatDateBR(m.date)}${
                          m.account_id
                            ? ` · ${accMap.get(m.account_id)?.name ?? ""}`
                            : m.kind === "deposit"
                              ? " · dinheiro de fora"
                              : ""
                        }`,
                        amount: `${m.kind === "withdrawal" ? "−" : "+"} ${formatCents(m.amount_cents)}`,
                        actions: [
                          {
                            label: "Excluir movimento",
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
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: t.text }}>
                          {formatDateBR(m.date)} · {moveLabel[m.kind]}
                          {m.account_id
                            ? ` · ${accMap.get(m.account_id)?.name ?? ""}`
                            : m.kind === "deposit"
                              ? " · dinheiro de fora"
                              : ""}
                        </Text>
                        {m.description ? <Muted>{m.description}</Muted> : null}
                      </View>
                      <Text
                        style={{
                          color: m.kind === "withdrawal" ? t.error : t.success,
                          fontWeight: "600",
                        }}
                      >
                        {m.kind === "withdrawal" ? "−" : "+"}{" "}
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
