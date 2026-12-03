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
    monthLabel,
    parseDateBR,
    parseMoneyToCents,
    todayISO,
} from "@/utils";
import { Href, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { supabase } from "../../../../lib/supabase";

type Sim = {
  id: string;
  name: string;
  description: string | null;
  safety_margin_cents: number;
  horizon_months: number;
};
type Project = { id: string; name: string; status: "idea" | "analysis" };
type Summary = {
  project_id: string;
  items_count: number;
  net_cents: number;
  first_date: string | null;
  last_date: string | null;
};
type Included = { project_id: string; shift_months: number };
type Adj = {
  id: string;
  type_id: string;
  planned_date: string;
  description: string;
  amount_cents: number;
};
type TType = { id: string; name: string; effect: 1 | -1; archived: boolean };
type Row = {
  month: string;
  base_cents: number;
  cards_cents: number;
  deposits_cents: number;
  projects_cents: number;
  adjustments_cents: number;
  net_cents: number;
  baseline_balance_cents: number;
  balance_cents: number;
};

const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;

export default function Cenario() {
  const t = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [loaded, setLoaded] = useState(false);
  const [sim, setSim] = useState<Sim | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [summaries, setSummaries] = useState<Summary[]>([]);
  const [included, setIncluded] = useState<Included[]>([]);
  const [adjs, setAdjs] = useState<Adj[]>([]);
  const [types, setTypes] = useState<TType[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [opening, setOpening] = useState(0);
  const [error, setError] = useState("");

  // dados do cenário
  const [editHeader, setEditHeader] = useState(false);
  const [hName, setHName] = useState("");
  const [hMargin, setHMargin] = useState("");
  const [hHorizon, setHHorizon] = useState("");

  // ajustes: null (fechado) | "new" | id em edição
  const [mode, setMode] = useState<string | null>(null);
  const [aDesc, setADesc] = useState("");
  const [aType, setAType] = useState("");
  const [aAmount, setAAmount] = useState("");
  const [aDate, setADate] = useState(formatDateBR(todayISO()));
  const [aRepeat, setARepeat] = useState("1");

  useEffect(() => {
    setLoaded(false);
    setMode(null);
    setEditHeader(false);
    setError("");
  }, [id]);

  const load = useCallback(async () => {
    const [sm, pr, su, sp, aj, tp, bl, pj] = await Promise.all([
      supabase
        .from("simulations")
        .select("id,name,description,safety_margin_cents,horizon_months")
        .eq("id", id)
        .maybeSingle(),
      supabase
        .from("projects")
        .select("id,name,status")
        .in("status", ["idea", "analysis"])
        .order("name"),
      supabase
        .from("project_summary")
        .select("project_id,items_count,net_cents,first_date,last_date"),
      supabase
        .from("simulation_projects")
        .select("project_id,shift_months")
        .eq("simulation_id", id),
      supabase
        .from("simulation_adjustments")
        .select("id,type_id,planned_date,description,amount_cents")
        .eq("simulation_id", id)
        .order("planned_date"),
      supabase
        .from("transaction_types")
        .select("id,name,effect,archived")
        .order("name"),
      supabase.from("account_balances").select("balance_cents,archived"),
      supabase.rpc("simulation_projection", { p_simulation: id }),
    ]);
    const err =
      sm.error ??
      pr.error ??
      su.error ??
      sp.error ??
      aj.error ??
      tp.error ??
      bl.error ??
      pj.error;
    if (err) setError(friendlyError(err));
    else {
      setSim(sm.data as Sim | null);
      setProjects(pr.data as Project[]);
      setSummaries(su.data as Summary[]);
      setIncluded(sp.data as Included[]);
      setAdjs(aj.data as Adj[]);
      setTypes(tp.data as TType[]);
      setOpening(
        (bl.data as { balance_cents: number; archived: boolean }[])
          .filter((b) => !b.archived)
          .reduce((s, b) => s + b.balance_cents, 0),
      );
      setRows((pj.data ?? []) as Row[]);
    }
    setLoaded(true);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const activeTypes = useMemo(() => types.filter((x) => !x.archived), [types]);
  const typeMap = useMemo(() => new Map(types.map((x) => [x.id, x])), [types]);
  const sumMap = useMemo(
    () => new Map(summaries.map((s) => [s.project_id, s])),
    [summaries],
  );
  const incMap = useMemo(
    () => new Map(included.map((i) => [i.project_id, i.shift_months])),
    [included],
  );

  useEffect(() => {
    if (!aType && activeTypes.length) setAType(activeTypes[0].id);
  }, [aType, activeTypes]);

  // ---------- veredito ----------
  const verdict = useMemo(() => {
    if (!sim || rows.length === 0) return null;
    const margin = sim.safety_margin_cents;
    let min = rows[0];
    let baseMin = rows[0];
    for (const r of rows) {
      if (r.balance_cents < min.balance_cents) min = r;
      if (r.baseline_balance_cents < baseMin.baseline_balance_cents)
        baseMin = r;
    }
    const below = rows.filter((r) => r.balance_cents < margin);
    const negative = rows.filter((r) => r.balance_cents < 0);
    const baseBelow = rows.filter((r) => r.baseline_balance_cents < margin);
    const cost = rows.reduce(
      (s, r) => s + r.projects_cents + r.adjustments_cents,
      0,
    );
    return {
      margin,
      min,
      baseMin,
      below,
      negative,
      baseBelow,
      cost,
      fits: below.length === 0,
    };
  }, [sim, rows]);

  // ---------- cenário ----------
  function startEditHeader() {
    if (!sim) return;
    setHName(sim.name);
    setHMargin(centsToInput(sim.safety_margin_cents));
    setHHorizon(String(sim.horizon_months));
    setError("");
    setEditHeader(true);
  }

  async function saveHeader() {
    if (!sim) return;
    setError("");
    if (!hName.trim()) return setError("Informe o nome do cenário.");
    const m = hMargin.trim() === "" ? 0 : parseMoneyToCents(hMargin);
    if (m === null || m < 0)
      return setError("Margem inválida. Use o formato 1.234,56");
    const h = parseInt(hHorizon, 10);
    if (!Number.isInteger(h) || h < 1 || h > 120)
      return setError("O horizonte deve ser de 1 a 120 meses.");
    const { error } = await supabase
      .from("simulations")
      .update({ name: hName.trim(), safety_margin_cents: m, horizon_months: h })
      .eq("id", sim.id);
    if (error) return setError(friendlyError(error));
    setEditHeader(false);
    load();
  }

  async function removeSim() {
    if (!sim) return;
    if (
      !(await confirmAction(
        `Excluir o cenário "${sim.name}"? Seus projetos e planejamento não são afetados.`,
      ))
    )
      return;
    const { error } = await supabase
      .from("simulations")
      .delete()
      .eq("id", sim.id);
    if (error) setError(friendlyError(error));
    else router.replace("/simulacao" as Href);
  }

  // ---------- projetos ----------
  async function toggleProject(p: Project) {
    if (!sim) return;
    setError("");
    const { error } = incMap.has(p.id)
      ? await supabase
          .from("simulation_projects")
          .delete()
          .eq("simulation_id", sim.id)
          .eq("project_id", p.id)
      : await supabase
          .from("simulation_projects")
          .insert({ simulation_id: sim.id, project_id: p.id });
    if (error) setError(friendlyError(error));
    else load();
  }

  async function shiftProject(p: Project, delta: number) {
    if (!sim) return;
    const cur = incMap.get(p.id) ?? 0;
    const next = Math.min(60, Math.max(0, cur + delta));
    if (next === cur) return;
    setError("");
    const { error } = await supabase
      .from("simulation_projects")
      .update({ shift_months: next })
      .eq("simulation_id", sim.id)
      .eq("project_id", p.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  // ---------- ajustes ----------
  function resetAdj() {
    setMode(null);
    setADesc("");
    setAAmount("");
    setADate(formatDateBR(todayISO()));
    setARepeat("1");
    setError("");
  }

  function editAdj(a: Adj) {
    setMode(a.id);
    setADesc(a.description);
    setAType(a.type_id);
    setAAmount(centsToInput(a.amount_cents));
    setADate(formatDateBR(a.planned_date));
    setARepeat("1");
    setError("");
  }

  async function saveAdj() {
    if (!sim) return;
    setError("");
    if (!aDesc.trim()) return setError("Informe a descrição do ajuste.");
    if (!aType) return setError("Escolha o tipo.");
    const cents = parseMoneyToCents(aAmount);
    if (cents === null || cents <= 0)
      return setError(
        "Informe um valor maior que zero. Use o formato 1.234,56",
      );
    const iso = parseDateBR(aDate);
    if (!iso) return setError("Data inválida. Use DD/MM/AAAA.");

    let result;
    if (mode === "new") {
      const n = parseInt(aRepeat, 10);
      if (!Number.isInteger(n) || n < 1 || n > 120)
        return setError("Repetição deve ser entre 1 e 120 meses.");
      const list = Array.from({ length: n }, (_, k) => ({
        simulation_id: sim.id,
        type_id: aType,
        planned_date: addMonthsKeepDay(iso, k),
        description: aDesc.trim(),
        amount_cents: cents,
      }));
      result = await supabase.from("simulation_adjustments").insert(list);
    } else {
      result = await supabase
        .from("simulation_adjustments")
        .update({
          type_id: aType,
          planned_date: iso,
          description: aDesc.trim(),
          amount_cents: cents,
        })
        .eq("id", mode!);
    }
    if (result.error) return setError(friendlyError(result.error));
    resetAdj();
    load();
  }

  async function removeAdj(a: Adj) {
    if (!(await confirmAction(`Excluir o ajuste "${a.description}"?`))) return;
    const { error } = await supabase
      .from("simulation_adjustments")
      .delete()
      .eq("id", a.id);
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
  if (!sim) {
    return (
      <Screen>
        <Muted>{error || "Cenário não encontrado."}</Muted>
      </Screen>
    );
  }

  const repeatN = parseInt(aRepeat, 10);
  const firstIso = parseDateBR(aDate);
  const repeatPreview =
    mode === "new" && firstIso && repeatN > 1 && repeatN <= 120
      ? `Serão criados ${repeatN} ajustes, de ${formatDateBR(firstIso)} até ${formatDateBR(addMonthsKeepDay(firstIso, repeatN - 1))}.`
      : "";

  const adjForm = (
    <Card>
      <Title>
        {mode === "new" ? "Novo ajuste do cenário" : "Editar ajuste"}
      </Title>
      <Muted>Vale só neste cenário e nunca vira planejamento.</Muted>
      <Field
        label="Descrição"
        value={aDesc}
        onChangeText={setADesc}
        placeholder="Ex.: Cortar lazer"
      />
      <Muted>
        Tipo (use um tipo que subtrai para gasto extra, ou que soma para entrada
        ou economia)
      </Muted>
      <View style={wrap}>
        {types
          .filter((x) => !x.archived || x.id === aType)
          .map((x) => (
            <Chip
              key={x.id}
              label={`${x.name} ${x.effect === 1 ? "(+)" : "(−)"}`}
              selected={aType === x.id}
              onPress={() => setAType(x.id)}
            />
          ))}
      </View>
      <Field
        label="Valor (R$)"
        value={aAmount}
        onChangeText={setAAmount}
        placeholder="0,00"
        keyboardType="numbers-and-punctuation"
      />
      <Field
        label="Data (DD/MM/AAAA)"
        value={aDate}
        onChangeText={setADate}
        keyboardType="numbers-and-punctuation"
      />
      {mode === "new" ? (
        <>
          <Field
            label="Repetir por quantos meses? (1 = só este)"
            value={aRepeat}
            onChangeText={setARepeat}
            keyboardType="number-pad"
          />
          {repeatPreview ? <Muted>{repeatPreview}</Muted> : null}
        </>
      ) : null}
      <ErrorText message={error} />
      <Btn label="Salvar ajuste" onPress={saveAdj} />
      <Btn label="Cancelar" variant="outline" onPress={resetAdj} />
    </Card>
  );

  return (
    <Screen>
      <Card>
        {editHeader ? (
          <>
            <Title>Editar cenário</Title>
            <Field label="Nome" value={hName} onChangeText={setHName} />
            <Field
              label="Margem de segurança (R$)"
              value={hMargin}
              onChangeText={setHMargin}
              keyboardType="numbers-and-punctuation"
            />
            <Field
              label="Horizonte (meses, 1 a 120)"
              value={hHorizon}
              onChangeText={setHHorizon}
              keyboardType="number-pad"
            />
            <ErrorText message={error} />
            <Btn label="Salvar" onPress={saveHeader} />
            <Btn
              label="Cancelar"
              variant="outline"
              onPress={() => {
                setEditHeader(false);
                setError("");
              }}
            />
          </>
        ) : (
          <>
            <Title>{sim.name}</Title>
            <Muted>
              Margem de segurança {formatCents(sim.safety_margin_cents)} ·
              horizonte de {sim.horizon_months}{" "}
              {sim.horizon_months === 1 ? "mês" : "meses"}
            </Muted>
            <Muted>Saldo atual das contas ativas: {formatCents(opening)}</Muted>
            <View style={wrap}>
              <Btn
                small
                variant="outline"
                label="Editar"
                onPress={startEditHeader}
              />
              <Btn
                small
                variant="danger"
                label="Excluir cenário"
                onPress={removeSim}
              />
            </View>
          </>
        )}
      </Card>

      {verdict ? (
        <Card>
          <Text
            style={{
              color: verdict.fits ? t.success : t.error,
              fontWeight: "800",
              fontSize: 20,
            }}
          >
            {verdict.fits ? "Cabe no planejamento" : "Não cabe no planejamento"}
          </Text>
          <Muted>
            Menor saldo: {formatCents(verdict.min.balance_cents)} em{" "}
            {monthLabel(verdict.min.month)}
            {verdict.fits
              ? `, acima da margem de ${formatCents(verdict.margin)}.`
              : `, abaixo da margem de ${formatCents(verdict.margin)}.`}
          </Muted>
          {!verdict.fits ? (
            <Muted>
              {verdict.below.length}{" "}
              {verdict.below.length === 1 ? "mês fica" : "meses ficam"} abaixo
              da margem
              {verdict.negative.length > 0
                ? `, sendo ${verdict.negative.length} com saldo negativo (a partir de ${monthLabel(verdict.negative[0].month)})`
                : ""}
              . Primeiro mês abaixo da margem:{" "}
              {monthLabel(verdict.below[0].month)}.
            </Muted>
          ) : null}
          <Muted>
            Sem os projetos e ajustes, o menor saldo seria{" "}
            {formatCents(verdict.baseMin.baseline_balance_cents)} em{" "}
            {monthLabel(verdict.baseMin.month)}. Impacto total do cenário no
            período: {formatCents(verdict.cost)}.
          </Muted>
          {verdict.baseBelow.length > 0 ? (
            <Muted>
              Atenção: mesmo sem o cenário, {verdict.baseBelow.length}{" "}
              {verdict.baseBelow.length === 1
                ? "mês já fica"
                : "meses já ficam"}{" "}
              abaixo da margem. Confira se as receitas fixas estão previstas no
              Planejamento.
            </Muted>
          ) : null}
        </Card>
      ) : null}

      <Card>
        <Title>Projetos no cenário</Title>
        <Muted>
          Só projetos em ideia ou em análise aparecem aqui. Os contratados já
          estão no Planejamento.
        </Muted>
        {projects.length === 0 ? (
          <Muted>Nenhum projeto em andamento. Crie um em Projetos.</Muted>
        ) : null}
        {projects.map((p) => {
          const on = incMap.has(p.id);
          const s = sumMap.get(p.id);
          const shift = incMap.get(p.id) ?? 0;
          return (
            <View
              key={p.id}
              style={{
                gap: 8,
                borderTopWidth: 1,
                borderTopColor: t.border,
                paddingTop: 10,
              }}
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
                    {p.name}
                  </Text>
                  <Muted>
                    {s && s.items_count > 0
                      ? `${s.items_count} ${s.items_count === 1 ? "item" : "itens"} · resultado ${formatCents(s.net_cents)}${
                          s.first_date
                            ? ` · começa em ${formatDateBR(s.first_date)}`
                            : ""
                        }`
                      : "Sem cronograma: não terá efeito na simulação."}
                  </Muted>
                </View>
                <Chip
                  label={on ? "Incluído" : "Incluir"}
                  selected={on}
                  onPress={() => toggleProject(p)}
                />
              </View>
              {on ? (
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <Muted>Começar daqui a</Muted>
                  <Btn
                    small
                    variant="outline"
                    label="−"
                    onPress={() => shiftProject(p, -1)}
                  />
                  <Text
                    style={{
                      color: t.text,
                      fontWeight: "700",
                      minWidth: 80,
                      textAlign: "center",
                    }}
                  >
                    {shift} {shift === 1 ? "mês" : "meses"}
                  </Text>
                  <Btn
                    small
                    variant="outline"
                    label="+"
                    onPress={() => shiftProject(p, 1)}
                  />
                </View>
              ) : null}
            </View>
          );
        })}
      </Card>

      <Card>
        <Title>Ajustes do cenário</Title>
        <Muted>
          Itens avulsos que valem só aqui: um gasto extra, um corte ou a venda
          de um bem.
        </Muted>
      </Card>
      {mode === "new" ? (
        adjForm
      ) : (
        <Btn
          label="+ Novo ajuste"
          variant="outline"
          onPress={() => {
            resetAdj();
            setMode("new");
          }}
        />
      )}
      {mode === null ? <ErrorText message={error} /> : null}

      {adjs.map((a) => {
        if (mode === a.id) return <View key={a.id}>{adjForm}</View>;
        const tp = typeMap.get(a.type_id);
        return (
          <Card key={a.id}>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: t.text, fontWeight: "700" }}>
                  {a.description}
                </Text>
                <Muted>
                  {formatDateBR(a.planned_date)} · {tp?.name}
                </Muted>
              </View>
              <Text
                style={{
                  color: tp?.effect === 1 ? t.success : t.error,
                  fontWeight: "700",
                }}
              >
                {tp?.effect === 1 ? "+" : "−"} {formatCents(a.amount_cents)}
              </Text>
            </View>
            <View style={wrap}>
              <Btn
                small
                variant="outline"
                label="Editar"
                onPress={() => editAdj(a)}
              />
              <Btn
                small
                variant="danger"
                label="Excluir"
                onPress={() => removeAdj(a)}
              />
            </View>
          </Card>
        );
      })}

      <Card>
        <Title>Mês a mês</Title>
        <Muted>
          Saldo ao fim de cada mês. "Sem cenário" usa só o seu planejamento (o
          que ainda falta realizar, faturas e aportes). "Com cenário" soma os
          projetos e ajustes.
        </Muted>
        {rows.map((r) => {
          const bad = verdict ? r.balance_cents < verdict.margin : false;
          return (
            <View
              key={r.month}
              style={{
                gap: 2,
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
                <Text style={{ color: t.text, fontWeight: "700" }}>
                  {monthLabel(r.month)}
                </Text>
                <Text
                  style={{
                    color: bad ? t.error : t.success,
                    fontWeight: "700",
                  }}
                >
                  {formatCents(r.balance_cents)}
                </Text>
              </View>
              <Muted>
                Sem cenário {formatCents(r.baseline_balance_cents)} · movimento
                do mês com cenário {formatCents(r.net_cents)}
              </Muted>
              {r.projects_cents !== 0 || r.adjustments_cents !== 0 ? (
                <Muted>
                  Projetos {formatCents(r.projects_cents)} · ajustes{" "}
                  {formatCents(r.adjustments_cents)}
                </Muted>
              ) : null}
            </View>
          );
        })}
      </Card>
    </Screen>
  );
}
