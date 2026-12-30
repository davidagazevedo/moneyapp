import {
  Btn,
  Card,
  Chip,
  ErrorText,
  Field,
  Muted,
  Screen,
  Title,
} from "@/components/ui";
import { useTheme } from "@/theme";
import { formatCents, formatDateBR, friendlyError } from "@/utils";
import { Ionicons } from "@expo/vector-icons";
import { Href, useRouter } from "expo-router";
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
type Summary = {
  project_id: string;
  items_count: number;
  out_cents: number;
  in_cents: number;
  net_cents: number;
  first_date: string | null;
  last_date: string | null;
};
type Contracted = {
  project_id: string;
  total_cents: number;
  paid_cents: number;
};
type Filter = "open" | "contracted" | "discarded" | "all";

const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;
const statusLabel: Record<Status, string> = {
  idea: "Ideia",
  analysis: "Em análise",
  contracted: "Contratado",
  discarded: "Descartado",
};

export default function Projetos() {
  const t = useTheme();
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [summaries, setSummaries] = useState<Summary[]>([]);
  const [contracts, setContracts] = useState<Contracted[]>([]);
  const [filter, setFilter] = useState<Filter>("open");
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");

  const load = useCallback(async () => {
    const [pr, sm, pc] = await Promise.all([
      supabase
        .from("projects")
        .select("id,name,description,status")
        .order("name"),
      supabase
        .from("project_summary")
        .select(
          "project_id,items_count,out_cents,in_cents,net_cents,first_date,last_date",
        ),
      supabase
        .from("project_contracted")
        .select("project_id,total_cents,paid_cents"),
    ]);
    const err = pr.error ?? sm.error ?? pc.error;
    if (err) return setError(friendlyError(err));
    setProjects(pr.data as Project[]);
    setSummaries(sm.data as Summary[]);
    setContracts(pc.data as Contracted[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const sumMap = useMemo(
    () => new Map(summaries.map((s) => [s.project_id, s])),
    [summaries],
  );
  const conMap = useMemo(
    () => new Map(contracts.map((c) => [c.project_id, c])),
    [contracts],
  );
  const contractedTotal = contracts.reduce((s, c) => s + c.total_cents, 0);
  const contractedPaid = contracts.reduce((s, c) => s + c.paid_cents, 0);

  const shown = projects.filter((p) => {
    if (filter === "all") return true;
    if (filter === "open")
      return p.status === "idea" || p.status === "analysis";
    return p.status === filter;
  });

  async function create() {
    setError("");
    if (!name.trim()) return setError("Informe o nome do projeto.");
    const { data, error } = await supabase
      .from("projects")
      .insert({ name: name.trim(), description: desc.trim() || null })
      .select("id")
      .single();
    if (error) return setError(friendlyError(error));
    setCreating(false);
    setName("");
    setDesc("");
    router.push(`/projetos/${data.id}` as Href);
  }

  function statusColor(s: Status) {
    if (s === "contracted") return t.success;
    if (s === "discarded") return t.textMuted;
    if (s === "analysis") return t.primary;
    return t.text;
  }

  return (
    <Screen>
      <Card>
        <Title>Projetos</Title>
        <Muted>
          Enquanto não forem contratados, os projetos só aparecem na Simulação.
          Ao contratar, as parcelas entram no Planejamento, no bloco Projetos.
        </Muted>
        {contracts.length > 0 ? (
          <View style={{ gap: 2 }}>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <Text style={{ color: t.textMuted }}>
                Total dos projetos contratados
              </Text>
              <Text style={{ color: t.text, fontWeight: "700" }}>
                {formatCents(contractedTotal)}
              </Text>
            </View>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <Text style={{ color: t.textMuted }}>Já pago</Text>
              <Text style={{ color: t.success, fontWeight: "600" }}>
                {formatCents(contractedPaid)}
              </Text>
            </View>
          </View>
        ) : null}
      </Card>

      {creating ? (
        <Card>
          <Title>Novo projeto</Title>
          <Field
            label="Nome"
            value={name}
            onChangeText={setName}
            placeholder="Ex.: Reforma da cozinha"
          />
          <Field
            label="Descrição (opcional)"
            value={desc}
            onChangeText={setDesc}
            placeholder="Ex.: Armários, bancada e pintura"
          />
          <ErrorText message={error} />
          <Btn label="Criar e montar cronograma" onPress={create} />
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
          label="+ Novo projeto"
          onPress={() => {
            setError("");
            setCreating(true);
          }}
        />
      )}
      {!creating ? <ErrorText message={error} /> : null}

      <View style={wrap}>
        <Chip
          label="Em andamento"
          selected={filter === "open"}
          onPress={() => setFilter("open")}
        />
        <Chip
          label="Contratados"
          selected={filter === "contracted"}
          onPress={() => setFilter("contracted")}
        />
        <Chip
          label="Descartados"
          selected={filter === "discarded"}
          onPress={() => setFilter("discarded")}
        />
        <Chip
          label="Todos"
          selected={filter === "all"}
          onPress={() => setFilter("all")}
        />
      </View>

      {shown.length === 0 ? <Muted>Nenhum projeto neste filtro.</Muted> : null}

      {shown.map((p) => {
        const s = sumMap.get(p.id);
        const c = conMap.get(p.id);
        return (
          <Card key={p.id}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push(`/projetos/${p.id}` as Href)}
              style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={{ color: t.text, fontWeight: "700", fontSize: 16 }}
                >
                  {p.name}
                </Text>
                <Text
                  style={{
                    color: statusColor(p.status),
                    fontWeight: "600",
                    fontSize: 13,
                  }}
                >
                  {statusLabel[p.status]}
                </Text>
                {c ? (
                  <Muted>
                    Contratado {formatCents(c.total_cents)} · pago{" "}
                    {formatCents(c.paid_cents)}
                  </Muted>
                ) : s && s.items_count > 0 ? (
                  <Muted>
                    Resultado {formatCents(s.net_cents)} · {s.items_count}{" "}
                    {s.items_count === 1 ? "parcela" : "parcelas"}
                    {s.first_date && s.last_date
                      ? ` · ${formatDateBR(s.first_date).slice(0, 5)} a ${formatDateBR(s.last_date)}`
                      : ""}
                  </Muted>
                ) : (
                  <Muted>Sem cronograma ainda.</Muted>
                )}
              </View>
              <Ionicons name="chevron-forward" size={18} color={t.textMuted} />
            </Pressable>
          </Card>
        );
      })}
    </Screen>
  );
}
