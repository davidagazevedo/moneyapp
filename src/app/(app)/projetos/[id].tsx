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
import { Href, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { supabase } from "../../../../lib/supabase";

type Status = "idea" | "analysis" | "contracted" | "discarded";
type Project = {
  id: string;
  name: string;
  description: string | null;
  status: Status;
};
type Item = {
  id: string;
  type_id: string;
  category_id: string | null;
  account_id: string | null;
  planned_date: string;
  description: string;
  amount_cents: number;
};
type TType = { id: string; name: string; effect: 1 | -1; archived: boolean };
type Cat = { id: string; name: string; type_id: string; archived: boolean };
type Account = { id: string; name: string; archived: boolean };

const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;
const statusLabel: Record<Status, string> = {
  idea: "Ideia",
  analysis: "Em análise",
  contracted: "Contratado",
  discarded: "Descartado",
};

export default function ProjetoDetalhe() {
  const t = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [loaded, setLoaded] = useState(false);
  const [project, setProject] = useState<Project | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [types, setTypes] = useState<TType[]>([]);
  const [cats, setCats] = useState<Cat[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  // dados do projeto
  const [editHeader, setEditHeader] = useState(false);
  const [hName, setHName] = useState("");
  const [hDesc, setHDesc] = useState("");

  // item do cronograma: null (fechado) | "new" | id em edição
  const [mode, setMode] = useState<string | null>(null);
  const [iDesc, setIDesc] = useState("");
  const [iType, setIType] = useState("");
  const [iCat, setICat] = useState<string | null>(null);
  const [iAcc, setIAcc] = useState<string | null>(null);
  const [iAmount, setIAmount] = useState("");
  const [iDate, setIDate] = useState(formatDateBR(todayISO()));
  const [iRepeat, setIRepeat] = useState("1");

  useEffect(() => {
    setLoaded(false);
    setMode(null);
    setEditHeader(false);
    setError("");
    setInfo("");
  }, [id]);

  const load = useCallback(async () => {
    const [pr, it, tp, ct, ac] = await Promise.all([
      supabase
        .from("projects")
        .select("id,name,description,status")
        .eq("id", id)
        .maybeSingle(),
      supabase
        .from("project_items")
        .select(
          "id,type_id,category_id,account_id,planned_date,description,amount_cents",
        )
        .eq("project_id", id)
        .order("planned_date")
        .order("description"),
      supabase
        .from("transaction_types")
        .select("id,name,effect,archived")
        .order("name"),
      supabase
        .from("categories")
        .select("id,name,type_id,archived")
        .order("name"),
      supabase.from("accounts").select("id,name,archived").order("name"),
    ]);
    const err = pr.error ?? it.error ?? tp.error ?? ct.error ?? ac.error;
    if (err) setError(friendlyError(err));
    else {
      setProject(pr.data as Project | null);
      setItems(it.data as Item[]);
      setTypes(tp.data as TType[]);
      setCats(ct.data as Cat[]);
      setAccounts(ac.data as Account[]);
    }
    setLoaded(true);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const activeTypes = useMemo(() => types.filter((x) => !x.archived), [types]);
  const typeMap = useMemo(() => new Map(types.map((x) => [x.id, x])), [types]);
  const catMap = useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats]);
  const accMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts],
  );

  useEffect(() => {
    if (!iType && activeTypes.length) setIType(activeTypes[0].id);
  }, [iType, activeTypes]);

  const totals = useMemo(() => {
    let out = 0;
    let inc = 0;
    for (const i of items) {
      if (typeMap.get(i.type_id)?.effect === 1) inc += i.amount_cents;
      else out += i.amount_cents;
    }
    return { out, inc, net: inc - out };
  }, [items, typeMap]);

  const locked = project?.status === "contracted";

  // ---------- dados do projeto ----------
  function startEditHeader() {
    if (!project) return;
    setHName(project.name);
    setHDesc(project.description ?? "");
    setError("");
    setEditHeader(true);
  }

  async function saveHeader() {
    if (!project) return;
    setError("");
    if (!hName.trim()) return setError("Informe o nome do projeto.");
    const { error } = await supabase
      .from("projects")
      .update({ name: hName.trim(), description: hDesc.trim() || null })
      .eq("id", project.id);
    if (error) return setError(friendlyError(error));
    setEditHeader(false);
    load();
  }

  async function changeStatus(s: Status) {
    if (!project || project.status === s) return;
    setError("");
    setInfo("");
    const { error } = await supabase
      .from("projects")
      .update({ status: s })
      .eq("id", project.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  async function removeProject() {
    if (!project) return;
    const extra = locked
      ? " Os previstos já criados no Planejamento serão mantidos."
      : " O cronograma também será excluído.";
    if (!(await confirmAction(`Excluir o projeto "${project.name}"?${extra}`)))
      return;
    const { error } = await supabase
      .from("projects")
      .delete()
      .eq("id", project.id);
    if (error) setError(friendlyError(error));
    else router.replace("/projetos" as Href);
  }

  async function contract() {
    if (!project) return;
    setError("");
    setInfo("");
    const msg = `Contratar "${project.name}"? ${items.length} ${
      items.length === 1 ? "previsto será criado" : "previstos serão criados"
    } no Planejamento e o cronograma deixará de ser editável aqui.`;
    if (!(await confirmAction(msg, "Contratar"))) return;
    const { data, error } = await supabase.rpc("contract_project", {
      p_project: project.id,
    });
    if (error) return setError(friendlyError(error));
    setInfo(
      `Projeto contratado. ${data} ${data === 1 ? "previsto criado" : "previstos criados"} no Planejamento.`,
    );
    load();
  }

  // ---------- cronograma ----------
  function resetItem() {
    setMode(null);
    setIDesc("");
    setICat(null);
    setIAcc(null);
    setIAmount("");
    setIDate(formatDateBR(todayISO()));
    setIRepeat("1");
    setError("");
  }

  function openNewItem() {
    resetItem();
    setInfo("");
    setMode("new");
  }

  function editItem(i: Item) {
    setInfo("");
    setMode(i.id);
    setIDesc(i.description);
    setIType(i.type_id);
    setICat(i.category_id);
    setIAcc(i.account_id);
    setIAmount(centsToInput(i.amount_cents));
    setIDate(formatDateBR(i.planned_date));
    setIRepeat("1");
    setError("");
  }

  async function saveItem() {
    if (!project) return;
    setError("");
    if (!iDesc.trim()) return setError("Informe a descrição do item.");
    if (!iType) return setError("Escolha o tipo.");
    const cents = parseMoneyToCents(iAmount);
    if (cents === null || cents <= 0)
      return setError(
        "Informe um valor maior que zero. Use o formato 1.234,56",
      );
    const iso = parseDateBR(iDate);
    if (!iso) return setError("Data inválida. Use DD/MM/AAAA.");

    const base = {
      type_id: iType,
      category_id: iCat,
      account_id: iAcc,
      description: iDesc.trim(),
      amount_cents: cents,
    };
    let result;
    if (mode === "new") {
      const n = parseInt(iRepeat, 10);
      if (!Number.isInteger(n) || n < 1 || n > 120)
        return setError("Repetição deve ser entre 1 e 120 meses.");
      const rows = Array.from({ length: n }, (_, k) => ({
        ...base,
        project_id: project.id,
        planned_date: addMonthsKeepDay(iso, k),
        description: n > 1 ? `${iDesc.trim()} (${k + 1}/${n})` : iDesc.trim(),
      }));
      result = await supabase.from("project_items").insert(rows);
    } else {
      result = await supabase
        .from("project_items")
        .update({ ...base, planned_date: iso })
        .eq("id", mode!);
    }
    if (result.error) return setError(friendlyError(result.error));
    resetItem();
    load();
  }

  async function removeItem(i: Item) {
    if (!(await confirmAction(`Excluir o item "${i.description}"?`))) return;
    const { error } = await supabase
      .from("project_items")
      .delete()
      .eq("id", i.id);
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
  if (!project) {
    return (
      <Screen>
        <Muted>{error || "Projeto não encontrado."}</Muted>
      </Screen>
    );
  }

  const repeatN = parseInt(iRepeat, 10);
  const firstIso = parseDateBR(iDate);
  const repeatPreview =
    mode === "new" && firstIso && repeatN > 1 && repeatN <= 120
      ? `Serão criados ${repeatN} itens, de ${formatDateBR(firstIso)} até ${formatDateBR(addMonthsKeepDay(firstIso, repeatN - 1))}.`
      : "";

  const itemForm = (
    <Card>
      <Title>
        {mode === "new" ? "Novo item do cronograma" : "Editar item"}
      </Title>
      <Field
        label="Descrição"
        value={iDesc}
        onChangeText={setIDesc}
        placeholder="Ex.: Entrada"
      />

      <Muted>Tipo</Muted>
      <View style={wrap}>
        {types
          .filter((x) => !x.archived || x.id === iType)
          .map((x) => (
            <Chip
              key={x.id}
              label={`${x.name} ${x.effect === 1 ? "(+)" : "(−)"}`}
              selected={iType === x.id}
              onPress={() => {
                setIType(x.id);
                setICat(null);
              }}
            />
          ))}
      </View>

      <Muted>Categoria</Muted>
      <View style={wrap}>
        <Chip
          label="Sem categoria"
          selected={iCat === null}
          onPress={() => setICat(null)}
        />
        {cats
          .filter((c) => c.type_id === iType && (!c.archived || c.id === iCat))
          .map((c) => (
            <Chip
              key={c.id}
              label={c.name}
              selected={iCat === c.id}
              onPress={() => setICat(c.id)}
            />
          ))}
      </View>

      <Muted>Conta (opcional)</Muted>
      <View style={wrap}>
        <Chip
          label="Sem conta"
          selected={iAcc === null}
          onPress={() => setIAcc(null)}
        />
        {accounts
          .filter((a) => !a.archived || a.id === iAcc)
          .map((a) => (
            <Chip
              key={a.id}
              label={a.name}
              selected={iAcc === a.id}
              onPress={() => setIAcc(a.id)}
            />
          ))}
      </View>

      <Field
        label="Valor (R$)"
        value={iAmount}
        onChangeText={setIAmount}
        placeholder="0,00"
        keyboardType="numbers-and-punctuation"
      />
      <Field
        label="Data prevista (DD/MM/AAAA)"
        value={iDate}
        onChangeText={setIDate}
        placeholder="05/03/2027"
        keyboardType="numbers-and-punctuation"
      />
      {mode === "new" ? (
        <>
          <Field
            label="Repetir por quantos meses? (1 = só este)"
            value={iRepeat}
            onChangeText={setIRepeat}
            keyboardType="number-pad"
          />
          {repeatPreview ? <Muted>{repeatPreview}</Muted> : null}
        </>
      ) : null}
      <ErrorText message={error} />
      <Btn label="Salvar item" onPress={saveItem} />
      <Btn label="Cancelar" variant="outline" onPress={resetItem} />
    </Card>
  );

  return (
    <Screen>
      <Card>
        {editHeader ? (
          <>
            <Title>Editar projeto</Title>
            <Field label="Nome" value={hName} onChangeText={setHName} />
            <Field
              label="Descrição (opcional)"
              value={hDesc}
              onChangeText={setHDesc}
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
            <Title>{project.name}</Title>
            {project.description ? <Muted>{project.description}</Muted> : null}
            <Text
              style={{ color: locked ? t.success : t.text, fontWeight: "700" }}
            >
              {statusLabel[project.status]}
            </Text>
            {!locked ? (
              <>
                <Muted>Status</Muted>
                <View style={wrap}>
                  <Chip
                    label="Ideia"
                    selected={project.status === "idea"}
                    onPress={() => changeStatus("idea")}
                  />
                  <Chip
                    label="Em análise"
                    selected={project.status === "analysis"}
                    onPress={() => changeStatus("analysis")}
                  />
                  <Chip
                    label="Descartado"
                    selected={project.status === "discarded"}
                    onPress={() => changeStatus("discarded")}
                  />
                </View>
              </>
            ) : (
              <Muted>
                Contratado: o cronograma virou previstos no Planejamento. Para
                corrigir valores ou datas, use o Planejamento.
              </Muted>
            )}
            <View style={wrap}>
              <Btn
                small
                variant="outline"
                label="Editar dados"
                onPress={startEditHeader}
              />
              <Btn
                small
                variant="danger"
                label="Excluir projeto"
                onPress={removeProject}
              />
            </View>
          </>
        )}
      </Card>

      <Card>
        <Title>Resumo do cronograma</Title>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: t.textMuted }}>Saídas</Text>
          <Text style={{ color: t.error, fontWeight: "600" }}>
            {formatCents(totals.out)}
          </Text>
        </View>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: t.textMuted }}>Entradas</Text>
          <Text style={{ color: t.success, fontWeight: "600" }}>
            {formatCents(totals.inc)}
          </Text>
        </View>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: t.text, fontWeight: "700" }}>Resultado</Text>
          <Text
            style={{
              color: totals.net < 0 ? t.error : t.text,
              fontWeight: "700",
            }}
          >
            {formatCents(totals.net)}
          </Text>
        </View>
        {items.length > 0 ? (
          <Muted>
            {items.length} {items.length === 1 ? "item" : "itens"} · de{" "}
            {formatDateBR(items[0].planned_date)} até{" "}
            {formatDateBR(items[items.length - 1].planned_date)}
          </Muted>
        ) : null}
      </Card>

      {info ? <Text style={{ color: t.success }}>{info}</Text> : null}
      {!editHeader && mode === null ? <ErrorText message={error} /> : null}

      {!locked && project.status !== "discarded" && items.length > 0 ? (
        <Btn label="Contratar projeto" onPress={contract} />
      ) : null}
      {locked ? (
        <Btn
          label="Abrir Planejamento"
          variant="outline"
          onPress={() => router.push("/planejamento" as Href)}
        />
      ) : null}

      {!locked ? (
        mode === "new" ? (
          itemForm
        ) : (
          <Btn
            label="+ Novo item do cronograma"
            variant="outline"
            onPress={openNewItem}
          />
        )
      ) : null}

      {items.length === 0 ? (
        <Muted>Nenhum item no cronograma ainda.</Muted>
      ) : null}

      {items.map((i) => {
        if (mode === i.id) return <View key={i.id}>{itemForm}</View>;
        const tp = typeMap.get(i.type_id);
        return (
          <Card key={i.id}>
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
                  {i.description}
                </Text>
                <Muted>
                  {formatDateBR(i.planned_date)} · {tp?.name}
                  {i.category_id
                    ? ` · ${catMap.get(i.category_id)?.name ?? ""}`
                    : ""}
                  {i.account_id
                    ? ` · ${accMap.get(i.account_id)?.name ?? ""}`
                    : ""}
                </Muted>
              </View>
              <Text
                style={{
                  color: tp?.effect === 1 ? t.success : t.error,
                  fontWeight: "700",
                }}
              >
                {tp?.effect === 1 ? "+" : "−"} {formatCents(i.amount_cents)}
              </Text>
            </View>
            {!locked ? (
              <View style={wrap}>
                <Btn
                  small
                  variant="outline"
                  label="Editar"
                  onPress={() => editItem(i)}
                />
                <Btn
                  small
                  variant="danger"
                  label="Excluir"
                  onPress={() => removeItem(i)}
                />
              </View>
            ) : null}
          </Card>
        );
      })}
    </Screen>
  );
}
