import {
    Btn,
    Card,
    confirmAction,
    ErrorText,
    Field,
    Muted,
    Screen,
    Title,
} from "@/components/ui";
import { useTheme } from "@/theme";
import { formatCents, friendlyError, parseMoneyToCents } from "@/utils";
import { Href, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Text, View } from "react-native";
import { supabase } from "../../../../lib/supabase";

type Sim = {
  id: string;
  name: string;
  description: string | null;
  safety_margin_cents: number;
  horizon_months: number;
};

const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;

export default function Simulacoes() {
  const t = useTheme();
  const router = useRouter();
  const [sims, setSims] = useState<Sim[]>([]);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [margin, setMargin] = useState("");
  const [horizon, setHorizon] = useState("12");

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("simulations")
      .select("id,name,description,safety_margin_cents,horizon_months")
      .order("created_at", { ascending: false });
    if (error) setError(friendlyError(error));
    else setSims(data as Sim[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function create() {
    setError("");
    if (!name.trim()) return setError("Informe o nome do cenário.");
    const m = margin.trim() === "" ? 0 : parseMoneyToCents(margin);
    if (m === null || m < 0)
      return setError("Margem inválida. Use o formato 1.234,56");
    const h = parseInt(horizon, 10);
    if (!Number.isInteger(h) || h < 1 || h > 120)
      return setError("O horizonte deve ser de 1 a 120 meses.");
    const { data, error } = await supabase
      .from("simulations")
      .insert({ name: name.trim(), safety_margin_cents: m, horizon_months: h })
      .select("id")
      .single();
    if (error) return setError(friendlyError(error));
    setCreating(false);
    setName("");
    setMargin("");
    setHorizon("12");
    router.push(`/simulacao/${data.id}` as Href);
  }

  async function duplicate(s: Sim) {
    setError("");
    const { data, error } = await supabase
      .from("simulations")
      .insert({
        name: `${s.name} (cópia)`,
        description: s.description,
        safety_margin_cents: s.safety_margin_cents,
        horizon_months: s.horizon_months,
      })
      .select("id")
      .single();
    if (error) return setError(friendlyError(error));

    const [sp, aj] = await Promise.all([
      supabase
        .from("simulation_projects")
        .select("project_id,shift_months")
        .eq("simulation_id", s.id),
      supabase
        .from("simulation_adjustments")
        .select("type_id,planned_date,description,amount_cents")
        .eq("simulation_id", s.id),
    ]);
    if (sp.error ?? aj.error)
      return setError(friendlyError((sp.error ?? aj.error)!));

    if (sp.data && sp.data.length > 0) {
      const { error: e1 } = await supabase
        .from("simulation_projects")
        .insert(sp.data.map((r) => ({ ...r, simulation_id: data.id })));
      if (e1) return setError(friendlyError(e1));
    }
    if (aj.data && aj.data.length > 0) {
      const { error: e2 } = await supabase
        .from("simulation_adjustments")
        .insert(aj.data.map((r) => ({ ...r, simulation_id: data.id })));
      if (e2) return setError(friendlyError(e2));
    }
    load();
  }

  async function remove(s: Sim) {
    if (
      !(await confirmAction(
        `Excluir o cenário "${s.name}"? Seus projetos e planejamento não são afetados.`,
      ))
    )
      return;
    const { error } = await supabase
      .from("simulations")
      .delete()
      .eq("id", s.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  return (
    <Screen>
      <Card>
        <Title>Simulação</Title>
        <Muted>
          Teste se um projeto cabe no seu planejamento. Os cenários leem o
          Planejamento ao vivo e nada do que você simula vira planejamento.
          Descarte o cenário quando decidir não seguir.
        </Muted>
      </Card>

      {creating ? (
        <Card>
          <Title>Novo cenário</Title>
          <Field
            label="Nome"
            value={name}
            onChangeText={setName}
            placeholder="Ex.: Reforma + viagem"
          />
          <Field
            label="Margem de segurança (R$): saldo mínimo que você aceita ter"
            value={margin}
            onChangeText={setMargin}
            placeholder="2.000,00"
            keyboardType="numbers-and-punctuation"
          />
          <Field
            label="Horizonte (meses a partir de hoje, 1 a 120)"
            value={horizon}
            onChangeText={setHorizon}
            keyboardType="number-pad"
          />
          <ErrorText message={error} />
          <Btn label="Criar e escolher projetos" onPress={create} />
          <Btn
            label="Cancelar"
            variant="outline"
            onPress={() => {
              setCreating(false);
              setError("");
            }}
          />
        </Card>
      ) : (
        <Btn
          label="+ Novo cenário"
          onPress={() => {
            setError("");
            setCreating(true);
          }}
        />
      )}
      {!creating ? <ErrorText message={error} /> : null}

      {sims.length === 0 ? <Muted>Nenhum cenário criado ainda.</Muted> : null}

      {sims.map((s) => (
        <Card key={s.id}>
          <Text style={{ color: t.text, fontWeight: "700", fontSize: 16 }}>
            {s.name}
          </Text>
          <Muted>
            Margem {formatCents(s.safety_margin_cents)} · horizonte de{" "}
            {s.horizon_months} {s.horizon_months === 1 ? "mês" : "meses"}
          </Muted>
          <View style={wrap}>
            <Btn
              small
              variant="outline"
              label="Abrir"
              onPress={() => router.push(`/simulacao/${s.id}` as Href)}
            />
            <Btn
              small
              variant="outline"
              label="Duplicar"
              onPress={() => duplicate(s)}
            />
            <Btn
              small
              variant="danger"
              label="Excluir"
              onPress={() => remove(s)}
            />
          </View>
        </Card>
      ))}
    </Screen>
  );
}
