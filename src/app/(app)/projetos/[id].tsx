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
  addMonthsKeepDay,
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
  series_id: string | null;
};
type TType = { id: string; name: string; effect: 1 | -1; archived: boolean };
type Cat = { id: string; name: string; type_id: string; archived: boolean };
type Account = { id: string; name: string; archived: boolean };
type Group = { key: string; title: string; items: Item[] };
type Contracted = {
  total_cents: number;
  paid_cents: number;
  entries_count: number;
  card_cents: number;
};
type PE = {
  id: string;
  description: string;
  planned_date: string;
  amount_cents: number;
  type_id: string;
  category_id: string | null;
  account_id: string | null;
  card_purchase_id: string | null;
  realized: number;
};
type EGroup = { key: string; title: string; entries: PE[] };
type CardRow = {
  id: string;
  name: string;
  closing_day: number;
  due_day: number;
};
type Purchase = {
  id: string;
  description: string;
  purchase_date: string;
  total_cents: number;
  installments: number;
};

const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;
const statusLabel: Record<Status, string> = {
  idea: "Ideia",
  analysis: "Em análise",
  contracted: "Contratado",
  discarded: "Descartado",
};

function uuid4(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// "Entrada (3/10)" -> "Entrada"
function baseOf(desc: string): string | null {
  const m = desc.match(/^(.*) \((\d+)\/(\d+)\)$/);
  return m ? m[1] : null;
}

// Mesma regra do cartão: fechamento no dia ou depois vai para a fatura seguinte
function firstDueMonth(card: CardRow, iso: string): string {
  let m = monthStartISO(iso);
  if (Number(iso.slice(8, 10)) >= card.closing_day) m = addMonths(m, 1);
  if (card.due_day <= card.closing_day) m = addMonths(m, 1);
  return m;
}

function entryState(e: PE): "card" | "paid" | "part" | "open" {
  if (e.card_purchase_id) return "card";
  if (e.realized >= e.amount_cents) return "paid";
  if (e.realized > 0) return "part";
  return "open";
}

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
  const [contracted, setContracted] = useState<Contracted | null>(null);
  const [pentries, setPentries] = useState<PE[]>([]);
  const [cards, setCards] = useState<CardRow[]>([]);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [sheet, setSheet] = useState<SheetState>(null);
  const [openG, setOpenG] = useState<Record<string, boolean>>({});
  const [sel, setSel] = useState<Record<string, boolean>>({});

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

  // pagar no cartão
  const [fOpen, setFOpen] = useState(false);
  const [fEntries, setFEntries] = useState<PE[]>([]);
  const [fMode, setFMode] = useState<"new" | "link">("new");
  const [fCard, setFCard] = useState("");
  const [fDesc, setFDesc] = useState("");
  const [fTotal, setFTotal] = useState("");
  const [fInst, setFInst] = useState("1");
  const [fDate, setFDate] = useState(formatDateBR(todayISO()));
  const [fFirst, setFFirst] = useState("");
  const [fTouched, setFTouched] = useState(false);
  const [fPurchases, setFPurchases] = useState<Purchase[]>([]);
  const [fPick, setFPick] = useState<string | null>(null);

  useEffect(() => {
    setLoaded(false);
    setMode(null);
    setEditHeader(false);
    setOpenG({});
    setSel({});
    setFOpen(false);
    setSheet(null);
    setError("");
    setInfo("");
  }, [id]);

  const load = useCallback(async () => {
    const [pr, it, tp, ct, ac, pc, pe0, cd] = await Promise.all([
      supabase
        .from("projects")
        .select("id,name,description,status")
        .eq("id", id)
        .maybeSingle(),
      supabase
        .from("project_items")
        .select(
          "id,type_id,category_id,account_id,planned_date,description,amount_cents,series_id",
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
      supabase
        .from("project_contracted")
        .select("total_cents,paid_cents,entries_count,card_cents")
        .eq("project_id", id)
        .maybeSingle(),
      supabase
        .from("planned_entries")
        .select(
          "id,description,planned_date,amount_cents,type_id,category_id,account_id,card_purchase_id",
        )
        .eq("project_id", id)
        .order("planned_date")
        .order("description"),
      supabase
        .from("credit_cards")
        .select("id,name,closing_day,due_day")
        .eq("archived", false)
        .order("name"),
    ]);
    const err =
      pr.error ??
      it.error ??
      tp.error ??
      ct.error ??
      ac.error ??
      pe0.error ??
      cd.error;
    if (err) {
      setError(friendlyError(err));
      setLoaded(true);
      return;
    }

    const rows = (pe0.data ?? []) as Omit<PE, "realized">[];
    const realized = new Map<string, number>();
    if (rows.length > 0) {
      const rv = await supabase
        .from("planned_vs_actual")
        .select("planned_entry_id,realized_cents")
        .in(
          "planned_entry_id",
          rows.map((r) => r.id),
        );
      if (rv.error) {
        setError(friendlyError(rv.error));
        setLoaded(true);
        return;
      }
      for (const r of rv.data as {
        planned_entry_id: string;
        realized_cents: number;
      }[])
        realized.set(r.planned_entry_id, r.realized_cents);
    }

    setProject(pr.data as Project | null);
    setItems(it.data as Item[]);
    setTypes(tp.data as TType[]);
    setCats(ct.data as Cat[]);
    setAccounts(ac.data as Account[]);
    setContracted(pc.error ? null : (pc.data as Contracted | null));
    setPentries(rows.map((r) => ({ ...r, realized: realized.get(r.id) ?? 0 })));
    setCards(cd.data as CardRow[]);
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

  // itens do cronograma (projeto ainda não contratado)
  const groups = useMemo(() => {
    const map = new Map<string, Group>();
    for (const i of items) {
      const base = baseOf(i.description);
      const key =
        i.series_id ??
        (base
          ? `L|${base}|${i.type_id}|${i.category_id}|${i.account_id}|${i.amount_cents}`
          : `S|${i.id}`);
      const g = map.get(key) ?? {
        key,
        title: base ?? i.description,
        items: [],
      };
      g.items.push(i);
      map.set(key, g);
    }
    return [...map.values()].sort((a, b) =>
      a.items[0].planned_date < b.items[0].planned_date ? -1 : 1,
    );
  }, [items]);

  // parcelas reais (projeto contratado)
  const egroups = useMemo(() => {
    if (!project) return [];
    const prefix = `${project.name} · `;
    const map = new Map<string, EGroup>();
    for (const e of pentries) {
      const d = e.description.startsWith(prefix)
        ? e.description.slice(prefix.length)
        : e.description;
      const base = baseOf(d);
      const key = base
        ? `L|${base}|${e.type_id}|${e.category_id}|${e.account_id}|${e.amount_cents}`
        : `S|${e.id}`;
      const g = map.get(key) ?? { key, title: base ?? d, entries: [] };
      g.entries.push(e);
      map.set(key, g);
    }
    return [...map.values()].sort((a, b) =>
      a.entries[0].planned_date < b.entries[0].planned_date ? -1 : 1,
    );
  }, [pentries, project]);

  const locked = project?.status === "contracted";

  const selected = pentries.filter(
    (e) => sel[e.id] && entryState(e) === "open",
  );
  const selTotal = selected.reduce((s, e) => s + e.amount_cents, 0);

  // compras já lançadas no cartão escolhido (para ligar)
  useEffect(() => {
    if (!fOpen || fMode !== "link" || !fCard) {
      setFPurchases([]);
      return;
    }
    supabase
      .from("card_purchases")
      .select("id,description,purchase_date,total_cents,installments")
      .eq("card_id", fCard)
      .order("purchase_date", { ascending: false })
      .limit(40)
      .then(({ data }) => setFPurchases((data ?? []) as Purchase[]));
  }, [fOpen, fMode, fCard]);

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
    } no Planejamento (bloco Projetos) e o cronograma deixará de ser editável aqui.`;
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

  // ---------- cronograma (antes de contratar) ----------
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

  function editItem(i: Item, groupKey: string) {
    setInfo("");
    setOpenG((o) => ({ ...o, [groupKey]: true }));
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
      const sid = n > 1 ? uuid4() : null;
      const rows = Array.from({ length: n }, (_, k) => ({
        ...base,
        project_id: project.id,
        series_id: sid,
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
    if (!(await confirmAction(`Excluir a parcela "${i.description}"?`))) return;
    const { error } = await supabase
      .from("project_items")
      .delete()
      .eq("id", i.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  async function removeGroup(g: Group) {
    const msg = `Excluir "${g.title}" com ${g.items.length} ${
      g.items.length === 1 ? "parcela" : "parcelas"
    }?`;
    if (!(await confirmAction(msg))) return;
    const { error } = await supabase
      .from("project_items")
      .delete()
      .in(
        "id",
        g.items.map((x) => x.id),
      );
    if (error) setError(friendlyError(error));
    else load();
  }

  // ---------- pagar no cartão (projeto contratado) ----------
  function titleOfEntries(list: PE[]): string {
    if (!project) return "";
    const titles = new Set<string>();
    for (const g of egroups)
      if (g.entries.some((e) => list.some((x) => x.id === e.id)))
        titles.add(g.title);
    return titles.size === 1
      ? `${project.name} · ${[...titles][0]}`
      : project.name;
  }

  function openForm(list: PE[]) {
    if (list.length === 0) return;
    setError("");
    setInfo("");
    setFEntries(list);
    setFMode("new");
    setFCard(cards[0]?.id ?? "");
    setFDesc(titleOfEntries(list));
    setFTotal(centsToInput(list.reduce((s, e) => s + e.amount_cents, 0)));
    setFInst("1");
    setFDate(formatDateBR(todayISO()));
    setFTouched(false);
    setFPick(null);
    setFOpen(true);
  }

  function closeForm() {
    setFOpen(false);
    setFEntries([]);
    setError("");
  }

  function toggleSel(e: PE) {
    setSel((s) => ({ ...s, [e.id]: !s[e.id] }));
  }

  async function saveForm() {
    setError("");
    if (!fCard) return setError("Escolha o cartão.");
    const ids = fEntries.map((e) => e.id);

    if (fMode === "link") {
      if (!fPick) return setError("Escolha a compra do cartão.");
      const { error } = await supabase.rpc("link_planned_to_purchase", {
        p_entries: ids,
        p_purchase: fPick,
      });
      if (error) return setError(friendlyError(error));
    } else {
      if (!fDesc.trim()) return setError("Informe a descrição da compra.");
      const cents = parseMoneyToCents(fTotal);
      if (cents === null || cents <= 0)
        return setError(
          "Informe o valor total no cartão. Use o formato 1.234,56",
        );
      const n = parseInt(fInst, 10);
      if (!Number.isInteger(n) || n < 1 || n > 120)
        return setError("Parcelas devem ser de 1 a 120.");
      const iso = parseDateBR(fDate);
      if (!iso) return setError("Data inválida. Use DD/MM/AAAA.");
      const card = cards.find((c) => c.id === fCard);
      if (!card) return setError("Cartão não encontrado.");
      const { error } = await supabase.rpc("pay_planned_with_card", {
        p_entries: ids,
        p_card: fCard,
        p_date: iso,
        p_description: fDesc.trim(),
        p_total: cents,
        p_installments: n,
        p_first_due_month: fTouched ? fFirst : firstDueMonth(card, iso),
      });
      if (error) return setError(friendlyError(error));
    }
    setInfo(
      `${ids.length} ${ids.length === 1 ? "parcela marcada" : "parcelas marcadas"} como paga no cartão.`,
    );
    setSel({});
    closeForm();
    load();
  }

  async function unlinkEntries(list: PE[]) {
    const msg = `Desfazer o pagamento no cartão de ${list.length} ${
      list.length === 1 ? "parcela" : "parcelas"
    }? Elas voltam a ficar a pagar. A compra do cartão não é excluída.`;
    if (!(await confirmAction(msg))) return;
    const { error } = await supabase.rpc("unlink_planned_card", {
      p_entries: list.map((e) => e.id),
    });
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
      ? `Serão criadas ${repeatN} parcelas, de ${formatDateBR(firstIso)} até ${formatDateBR(addMonthsKeepDay(firstIso, repeatN - 1))}.`
      : "";

  // formulário do cartão: cálculos de apoio
  const fCardRow = cards.find((c) => c.id === fCard) ?? null;
  const fParsed = parseDateBR(fDate);
  const fAuto = fCardRow && fParsed ? firstDueMonth(fCardRow, fParsed) : "";
  const fShown = fTouched ? fFirst : fAuto;
  const fSum = fEntries.reduce((s, e) => s + e.amount_cents, 0);
  const fCents = parseMoneyToCents(fTotal);
  const fDiff = fCents !== null ? fCents - fSum : 0;

  function shiftFirst(n: number) {
    const base = fTouched ? fFirst : fAuto;
    if (!base) return;
    setFFirst(addMonths(base, n));
    setFTouched(true);
  }

  const itemForm = (
    <Card>
      <Title>
        {mode === "new" ? "Novo item do cronograma" : "Editar parcela"}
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
        label={mode === "new" ? "Valor de cada parcela (R$)" : "Valor (R$)"}
        value={iAmount}
        onChangeText={setIAmount}
        placeholder="0,00"
        keyboardType="numbers-and-punctuation"
      />

      <DateField
        label={mode === "new" ? "Data da primeira parcela" : "Data prevista"}
        value={iDate}
        onChange={setIDate}
      />

      {mode === "new" ? (
        <>
          <Field
            label="Parcelas mensais (1 = só este)"
            value={iRepeat}
            onChangeText={setIRepeat}
            keyboardType="number-pad"
          />
          {repeatPreview ? <Muted>{repeatPreview}</Muted> : null}
        </>
      ) : null}
      <ErrorText message={error} />
      <Btn label="Salvar" onPress={saveItem} />
      <Btn label="Cancelar" variant="outline" onPress={resetItem} />
    </Card>
  );

  const cardForm = fOpen ? (
    <Card>
      <Title>Pagar no cartão</Title>
      <Muted>
        {fEntries.length} {fEntries.length === 1 ? "parcela" : "parcelas"} do
        projeto, somando {formatCents(fSum)}. Elas saem do que falta pagar no
        Planejamento, e o valor passa a existir só na fatura do cartão.
      </Muted>

      <View style={wrap}>
        <Chip
          label="Nova compra"
          selected={fMode === "new"}
          onPress={() => setFMode("new")}
        />
        <Chip
          label="Compra já lançada"
          selected={fMode === "link"}
          onPress={() => setFMode("link")}
        />
      </View>

      <Muted>Cartão</Muted>
      {cards.length === 0 ? (
        <Muted>Nenhum cartão ativo. Cadastre em Cadastros → Cartões.</Muted>
      ) : (
        <View style={wrap}>
          {cards.map((c) => (
            <Chip
              key={c.id}
              label={c.name}
              selected={fCard === c.id}
              onPress={() => {
                setFCard(c.id);
                setFPick(null);
              }}
            />
          ))}
        </View>
      )}

      {fMode === "new" ? (
        <>
          <Field
            label="Descrição da compra"
            value={fDesc}
            onChangeText={setFDesc}
          />
          <Field
            label="Valor total no cartão (R$)"
            value={fTotal}
            onChangeText={setFTotal}
            keyboardType="numbers-and-punctuation"
          />
          {fCents !== null && fDiff !== 0 ? (
            <Muted>
              O cartão fica {formatCents(Math.abs(fDiff))}{" "}
              {fDiff > 0 ? "acima" : "abaixo"} da soma das parcelas (
              {formatCents(fSum)}), por exemplo juros do parcelamento. Vale o
              valor do cartão.
            </Muted>
          ) : null}
          <Field
            label="Número de parcelas no cartão"
            value={fInst}
            onChangeText={setFInst}
            keyboardType="number-pad"
          />
          <DateField label="Data da compra" value={fDate} onChange={setFDate} />
          <Muted>
            {fShown
              ? `A primeira parcela cai na fatura de ${monthLabel(fShown)}.`
              : "Informe a data para ver a fatura."}
          </Muted>
          <View style={wrap}>
            <Btn
              small
              variant="outline"
              label="Fatura anterior"
              onPress={() => shiftFirst(-1)}
            />
            <Btn
              small
              variant="outline"
              label="Fatura seguinte"
              onPress={() => shiftFirst(1)}
            />
            {fTouched ? (
              <Btn
                small
                variant="outline"
                label="Recalcular pela data"
                onPress={() => setFTouched(false)}
              />
            ) : null}
          </View>
        </>
      ) : (
        <>
          <Muted>Escolha a compra já lançada neste cartão</Muted>
          {fPurchases.length === 0 ? (
            <Muted>Nenhuma compra encontrada neste cartão.</Muted>
          ) : (
            <View style={wrap}>
              {fPurchases.map((p) => (
                <Chip
                  key={p.id}
                  label={`${formatDateBR(p.purchase_date).slice(0, 5)} · ${p.description} · ${formatCents(p.total_cents)}${
                    p.installments > 1 ? ` · ${p.installments}x` : ""
                  }`}
                  selected={fPick === p.id}
                  onPress={() => setFPick(fPick === p.id ? null : p.id)}
                />
              ))}
            </View>
          )}
          <Muted>
            As parcelas ficam ligadas a essa compra. Se você excluir a compra no
            cartão, elas voltam a ficar a pagar.
          </Muted>
        </>
      )}

      <ErrorText message={error} />
      <Btn
        label="Confirmar pagamento no cartão"
        onPress={saveForm}
        disabled={cards.length === 0}
      />
      <Btn label="Cancelar" variant="outline" onPress={closeForm} />
    </Card>
  ) : null;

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
                Contratado: as parcelas estão no Planejamento, no bloco 5 ·
                Projetos. Para corrigir valores ou datas, use o Planejamento.
                Aqui você marca as parcelas pagas no cartão.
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
        <Title>{locked ? "Valor contratado" : "Resumo do cronograma"}</Title>
        {locked && contracted ? (
          <>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <Text style={{ color: t.textMuted }}>Total contratado</Text>
              <Text style={{ color: t.text, fontWeight: "700" }}>
                {formatCents(contracted.total_cents)}
              </Text>
            </View>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <Text style={{ color: t.textMuted }}>Já pago</Text>
              <Text style={{ color: t.success, fontWeight: "600" }}>
                {formatCents(contracted.paid_cents)}
              </Text>
            </View>
            {contracted.card_cents > 0 ? (
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                }}
              >
                <Text style={{ color: t.textMuted }}>
                  {" "}
                  · dos quais no cartão
                </Text>
                <Text style={{ color: t.text, fontWeight: "600" }}>
                  {formatCents(contracted.card_cents)}
                </Text>
              </View>
            ) : null}
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <Text style={{ color: t.text, fontWeight: "700" }}>
                Falta pagar
              </Text>
              <Text style={{ color: t.error, fontWeight: "700" }}>
                {formatCents(
                  Math.max(contracted.total_cents - contracted.paid_cents, 0),
                )}
              </Text>
            </View>
            <Muted>
              {contracted.entries_count}{" "}
              {contracted.entries_count === 1 ? "parcela" : "parcelas"} no
              Planejamento. Parcelas pagas no cartão contam como pagas aqui e
              aparecem só na fatura.
            </Muted>
          </>
        ) : (
          <>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <Text style={{ color: t.textMuted }}>Saídas</Text>
              <Text style={{ color: t.error, fontWeight: "600" }}>
                {formatCents(totals.out)}
              </Text>
            </View>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <Text style={{ color: t.textMuted }}>Entradas</Text>
              <Text style={{ color: t.success, fontWeight: "600" }}>
                {formatCents(totals.inc)}
              </Text>
            </View>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <Text style={{ color: t.text, fontWeight: "700" }}>
                Resultado
              </Text>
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
                {groups.length} {groups.length === 1 ? "item" : "itens"} ·{" "}
                {items.length} {items.length === 1 ? "parcela" : "parcelas"} ·
                de {formatDateBR(items[0].planned_date)} até{" "}
                {formatDateBR(items[items.length - 1].planned_date)}
              </Muted>
            ) : null}
          </>
        )}
      </Card>

      {info ? <Text style={{ color: t.success }}>{info}</Text> : null}
      {!editHeader && mode === null && !fOpen ? (
        <ErrorText message={error} />
      ) : null}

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

      {locked && selected.length > 0 && !fOpen ? (
        <Card>
          <Text style={{ color: t.text, fontWeight: "700" }}>
            {selected.length}{" "}
            {selected.length === 1
              ? "parcela escolhida"
              : "parcelas escolhidas"}{" "}
            · {formatCents(selTotal)}
          </Text>
          <View style={wrap}>
            <Btn
              small
              label="Pagar no cartão"
              onPress={() => openForm(selected)}
            />
            <Btn
              small
              variant="outline"
              label="Limpar escolha"
              onPress={() => setSel({})}
            />
          </View>
        </Card>
      ) : null}
      {cardForm}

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
      ) : (
        <Muted>
          Toque numa parcela pendente para escolhê-la e pagar no cartão.
        </Muted>
      )}

      {/* ---------- projeto contratado: parcelas reais ---------- */}
      {locked
        ? egroups.map((g) => {
            const first = g.entries[0];
            const last = g.entries[g.entries.length - 1];
            const tp = typeMap.get(first.type_id);
            const income = tp?.effect === 1;
            const total = g.entries.reduce((s, x) => s + x.amount_cents, 0);
            const n = g.entries.length;
            const doneCount = g.entries.filter(
              (e) => entryState(e) !== "open",
            ).length;
            const openOnes = g.entries.filter((e) => entryState(e) === "open");
            const covered = g.entries.filter((e) => e.card_purchase_id);
            const isOpen = openG[g.key] ?? false;
            const detail = `${tp?.name ?? ""}${
              first.category_id
                ? ` · ${catMap.get(first.category_id)?.name ?? ""}`
                : ""
            }${first.account_id ? ` · ${accMap.get(first.account_id)?.name ?? ""}` : ""}`;
            const actions = [
              {
                label: "Ver parcelas",
                icon: "list-outline" as const,
                onPress: () => setOpenG((o) => ({ ...o, [g.key]: true })),
              },
              ...(openOnes.length > 0 && !income
                ? [
                    {
                      label: `Pagar ${openOnes.length === 1 ? "a parcela pendente" : "todas as pendentes"} no cartão`,
                      icon: "card-outline" as const,
                      onPress: () => openForm(openOnes),
                    },
                  ]
                : []),
              ...(covered.length > 0
                ? [
                    {
                      label: "Desfazer pagamento no cartão",
                      icon: "arrow-undo-outline" as const,
                      danger: true,
                      onPress: () => unlinkEntries(covered),
                    },
                  ]
                : []),
            ];
            return (
              <Card key={g.key}>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "flex-start",
                    gap: 8,
                  }}
                >
                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      setOpenG((o) => ({ ...o, [g.key]: !isOpen }))
                    }
                    style={{
                      flex: 1,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text
                        style={{
                          color: t.text,
                          fontWeight: "700",
                          fontSize: 16,
                        }}
                      >
                        {g.title}
                      </Text>
                      <Muted>
                        {n === 1
                          ? formatDateBR(first.planned_date)
                          : `${n} parcelas · ${formatDateBR(first.planned_date).slice(0, 5)} a ${formatDateBR(last.planned_date)}`}
                        {" · "}
                        {doneCount} de {n} {doneCount === 1 ? "paga" : "pagas"}
                      </Muted>
                    </View>
                    <Text
                      style={{
                        color: income ? t.success : t.error,
                        fontWeight: "700",
                      }}
                    >
                      {income ? "+" : "−"} {formatCents(total)}
                    </Text>
                    <Ionicons
                      name={isOpen ? "chevron-up" : "chevron-down"}
                      size={18}
                      color={t.textMuted}
                    />
                  </Pressable>
                  <Pressable
                    accessibilityLabel="Opções do item"
                    hitSlop={8}
                    onPress={() =>
                      setSheet({
                        title: g.title,
                        subtitle: `${n} ${n === 1 ? "parcela" : "parcelas"}`,
                        amount: `${income ? "+" : "−"} ${formatCents(total)}`,
                        actions,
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
                      gap: 6,
                      borderTopWidth: 1,
                      borderTopColor: t.border,
                      paddingTop: 10,
                    }}
                  >
                    <Muted>{detail}</Muted>
                    {g.entries.map((e, k) => {
                      const st = entryState(e);
                      const checked = !!sel[e.id];
                      const label =
                        st === "card"
                          ? { text: "Pago no cartão", color: t.success }
                          : st === "paid"
                            ? { text: "Pago", color: t.success }
                            : st === "part"
                              ? { text: "Pago em parte", color: t.primary }
                              : e.planned_date < todayISO()
                                ? { text: "Atrasada", color: t.error }
                                : { text: "A pagar", color: t.textMuted };
                      return (
                        <Pressable
                          key={e.id}
                          accessibilityRole="button"
                          onPress={() => {
                            if (st === "open" && !income) toggleSel(e);
                            else if (st === "card")
                              setSheet({
                                title: e.description,
                                subtitle: `${formatDateBR(e.planned_date)} · pago no cartão`,
                                amount: formatCents(e.amount_cents),
                                actions: [
                                  {
                                    label: "Desfazer pagamento no cartão",
                                    icon: "arrow-undo-outline",
                                    danger: true,
                                    onPress: () => unlinkEntries([e]),
                                  },
                                ],
                              });
                          }}
                          style={({ pressed }) => ({
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 10,
                            paddingVertical: 8,
                            paddingHorizontal: 8,
                            borderRadius: 8,
                            backgroundColor: checked
                              ? t.primary + "22"
                              : st === "card" || st === "paid"
                                ? t.success + "1A"
                                : pressed
                                  ? t.border
                                  : "transparent",
                          })}
                        >
                          {st === "open" && !income ? (
                            <Ionicons
                              name={checked ? "checkbox" : "square-outline"}
                              size={20}
                              color={checked ? t.primary : t.textMuted}
                            />
                          ) : (
                            <Ionicons
                              name={st === "card" ? "card" : "checkmark-circle"}
                              size={20}
                              color={st === "open" ? t.textMuted : t.success}
                            />
                          )}
                          <View style={{ flex: 1 }}>
                            <Text style={{ color: t.text }}>
                              {n > 1 ? `${k + 1}/${n} · ` : ""}
                              {formatDateBR(e.planned_date)}
                            </Text>
                            <Text
                              style={{
                                color: label.color,
                                fontSize: 13,
                                fontWeight: "600",
                              }}
                            >
                              {label.text}
                            </Text>
                          </View>
                          <Text
                            style={{
                              color: income ? t.success : t.error,
                              fontWeight: "600",
                            }}
                          >
                            {formatCents(e.amount_cents)}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
              </Card>
            );
          })
        : null}

      {/* ---------- projeto ainda não contratado: cronograma ---------- */}
      {!locked && groups.length === 0 ? (
        <Muted>Nenhum item no cronograma ainda.</Muted>
      ) : null}
      {locked && egroups.length === 0 ? (
        <Muted>Nenhuma parcela encontrada no Planejamento.</Muted>
      ) : null}

      {!locked
        ? groups.map((g) => {
            const first = g.items[0];
            const last = g.items[g.items.length - 1];
            const tp = typeMap.get(first.type_id);
            const income = tp?.effect === 1;
            const total = g.items.reduce((s, x) => s + x.amount_cents, 0);
            const isOpen = openG[g.key] ?? false;
            const detail = `${tp?.name ?? ""}${
              first.category_id
                ? ` · ${catMap.get(first.category_id)?.name ?? ""}`
                : ""
            }${first.account_id ? ` · ${accMap.get(first.account_id)?.name ?? ""}` : ""}`;
            return (
              <Card key={g.key}>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "flex-start",
                    gap: 8,
                  }}
                >
                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      setOpenG((o) => ({ ...o, [g.key]: !isOpen }))
                    }
                    style={{
                      flex: 1,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text
                        style={{
                          color: t.text,
                          fontWeight: "700",
                          fontSize: 16,
                        }}
                      >
                        {g.title}
                      </Text>
                      <Muted>
                        {g.items.length === 1
                          ? formatDateBR(first.planned_date)
                          : `${g.items.length} parcelas · ${formatDateBR(first.planned_date).slice(0, 5)} a ${formatDateBR(last.planned_date)}`}
                      </Muted>
                    </View>
                    <Text
                      style={{
                        color: income ? t.success : t.error,
                        fontWeight: "700",
                      }}
                    >
                      {income ? "+" : "−"} {formatCents(total)}
                    </Text>
                    <Ionicons
                      name={isOpen ? "chevron-up" : "chevron-down"}
                      size={18}
                      color={t.textMuted}
                    />
                  </Pressable>
                  <Pressable
                    accessibilityLabel="Opções do item"
                    hitSlop={8}
                    onPress={() =>
                      setSheet({
                        title: g.title,
                        subtitle: `${g.items.length} ${g.items.length === 1 ? "parcela" : "parcelas"}`,
                        amount: `${income ? "+" : "−"} ${formatCents(total)}`,
                        actions: [
                          {
                            label: "Ver parcelas",
                            icon: "list-outline",
                            onPress: () =>
                              setOpenG((o) => ({ ...o, [g.key]: true })),
                          },
                          {
                            label:
                              g.items.length === 1
                                ? "Excluir item"
                                : "Excluir todas as parcelas",
                            icon: "trash-outline",
                            danger: true,
                            onPress: () => removeGroup(g),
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
                      gap: 6,
                      borderTopWidth: 1,
                      borderTopColor: t.border,
                      paddingTop: 10,
                    }}
                  >
                    <Muted>{detail}</Muted>
                    {g.items.map((i, k) => {
                      if (mode === i.id)
                        return <View key={i.id}>{itemForm}</View>;
                      return (
                        <TapRow
                          key={i.id}
                          onPress={() =>
                            setSheet({
                              title: i.description,
                              subtitle: formatDateBR(i.planned_date),
                              amount: formatCents(i.amount_cents),
                              actions: [
                                {
                                  label: "Editar parcela",
                                  icon: "create-outline",
                                  onPress: () => editItem(i, g.key),
                                },
                                {
                                  label: "Excluir parcela",
                                  icon: "trash-outline",
                                  danger: true,
                                  onPress: () => removeItem(i),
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
                              {g.items.length > 1
                                ? `${k + 1}/${g.items.length} · `
                                : ""}
                              {formatDateBR(i.planned_date)}
                            </Text>
                            <Text
                              style={{
                                color: income ? t.success : t.error,
                                fontWeight: "600",
                              }}
                            >
                              {formatCents(i.amount_cents)}
                            </Text>
                          </View>
                        </TapRow>
                      );
                    })}
                  </View>
                ) : null}
              </Card>
            );
          })
        : null}

      <ActionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </Screen>
  );
}
