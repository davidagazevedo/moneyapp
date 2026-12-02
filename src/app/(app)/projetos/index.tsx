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
import { Href, useRouter } from "expo-router";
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
type Summary = {
  project_id: string;
  items_count: number;
  out_cents: number;
  in_cents: number;
  net_cents: number;
  first_date: string | null;
  last_date: string | null;
};
type Filter = "open" | "contracted" | "discarded" | "all";

const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;
export const statusLabel: Record<Status, string> = {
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
  const [filter, setFilter] = useState<Filter>("open");
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");

  const load = useCallback(async () => {
    const [pr, sm] = await Promise.all([
      supabase
        .from("projects")
        .select("id,name,description,status")
        .order("name"),
      supabase
        .from("project_summary")
        .select(
          "project_id,items_count,out_cents,in_cents,net_cents,first_date,last_date",
        ),
    ]);
    const err = pr.error ?? sm.error;
    if (err) return setError(friendlyError(err));
    setProjects(pr.data as Project[]);
    setSummaries(sm.data as Summary[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const sumMap = useMemo(
    () => new Map(summaries.map((s) => [s.project_id, s])),
    [summaries],
  );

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
          Ideias que você ainda não decidiu fazer. Enquanto não forem
          contratadas, não aparecem no Planejamento, e serão usadas na
          Simulação.
        </Muted>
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
        return (
          <Card key={p.id}>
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
                  {p.name}
                </Text>
                {p.description ? <Muted>{p.description}</Muted> : null}
              </View>
              <Text style={{ color: statusColor(p.status), fontWeight: "700" }}>
                {statusLabel[p.status]}
              </Text>
            </View>
            {s && s.items_count > 0 ? (
              <View style={{ gap: 2 }}>
                <Muted>
                  Saídas {formatCents(s.out_cents)}
                  {s.in_cents > 0
                    ? ` · Entradas ${formatCents(s.in_cents)}`
                    : ""}{" "}
                  · Resultado {formatCents(s.net_cents)}
                </Muted>
                {s.first_date && s.last_date ? (
                  <Muted>
                    {s.items_count} {s.items_count === 1 ? "item" : "itens"} ·
                    de {formatDateBR(s.first_date)} até{" "}
                    {formatDateBR(s.last_date)}
                  </Muted>
                ) : null}
              </View>
            ) : (
              <Muted>Sem cronograma ainda.</Muted>
            )}
            <View style={wrap}>
              <Btn
                small
                variant="outline"
                label="Abrir"
                onPress={() => router.push(`/projetos/${p.id}` as Href)}
              />
            </View>
          </Card>
        );
      })}
    </Screen>
  );
}
