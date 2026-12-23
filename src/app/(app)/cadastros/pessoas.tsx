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
import { friendlyError } from "@/utils";
import { useCallback, useEffect, useState } from "react";
import { Text, View } from "react-native";
import { supabase } from "../../../../lib/supabase";

type Kind = "person" | "company";
type Role = "debtor" | "creditor" | "both";
type Person = {
  id: string;
  name: string;
  email: string | null;
  archived: boolean;
  kind: Kind;
  role: Role;
};

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const KIND_LABEL: Record<Kind, string> = {
  person: "Pessoa física",
  company: "Pessoa jurídica",
};
const ROLE_LABEL: Record<Role, string> = {
  debtor: "Me deve",
  creditor: "Eu devo",
  both: "Ambos",
};
const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;

export default function Pessoas() {
  const t = useTheme();
  const [items, setItems] = useState<Person[]>([]);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<SheetState>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [kind, setKind] = useState<Kind>("person");
  const [role, setRole] = useState<Role>("both");

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("people")
      .select("id,name,email,archived,kind,role")
      .order("archived")
      .order("name");
    if (error) setError(friendlyError(error));
    else setItems(data as Person[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function reset() {
    setEditingId(null);
    setName("");
    setEmail("");
    setKind("person");
    setRole("both");
    setError("");
  }

  function edit(p: Person) {
    setEditingId(p.id);
    setName(p.name);
    setEmail(p.email ?? "");
    setKind(p.kind);
    setRole(p.role);
    setError("");
  }

  async function save() {
    setError("");
    if (!name.trim()) return setError("Informe o nome.");
    const mail = email.trim().toLowerCase();
    if (mail !== "" && !EMAIL_RE.test(mail))
      return setError("E-mail inválido.");
    const payload = {
      name: name.trim(),
      email: mail === "" ? null : mail,
      kind,
      role,
    };
    const { error } = editingId
      ? await supabase.from("people").update(payload).eq("id", editingId)
      : await supabase.from("people").insert(payload);
    if (error) return setError(friendlyError(error));
    reset();
    load();
  }

  async function toggleArchive(p: Person) {
    const { error } = await supabase
      .from("people")
      .update({ archived: !p.archived })
      .eq("id", p.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  async function remove(p: Person) {
    if (!(await confirmAction(`Excluir "${p.name}"?`))) return;
    const { error } = await supabase.from("people").delete().eq("id", p.id);
    if (error) setError(friendlyError(error));
    else load();
  }

  function describe(p: Person) {
    return `${KIND_LABEL[p.kind]} · ${ROLE_LABEL[p.role]}`;
  }

  function openSheet(p: Person) {
    setSheet({
      title: p.name,
      subtitle: `${describe(p)} · ${p.email ?? "sem e-mail"}${p.archived ? " · arquivada" : ""}`,
      actions: [
        { label: "Editar", icon: "create-outline", onPress: () => edit(p) },
        {
          label: p.archived ? "Reativar" : "Arquivar",
          icon: p.archived ? "arrow-undo-outline" : "archive-outline",
          onPress: () => toggleArchive(p),
        },
        {
          label: "Excluir",
          icon: "trash-outline",
          danger: true,
          onPress: () => remove(p),
        },
      ],
    });
  }

  return (
    <Screen>
      <Card>
        <Title>{editingId ? "Editar cadastro" : "Novo cadastro"}</Title>
        <Field
          label="Nome"
          value={name}
          onChangeText={setName}
          placeholder="Ex.: Maria ou Banco Itaú"
        />

        <Muted>Tipo</Muted>
        <View style={wrap}>
          <Chip
            label="Pessoa física"
            selected={kind === "person"}
            onPress={() => setKind("person")}
          />
          <Chip
            label="Pessoa jurídica"
            selected={kind === "company"}
            onPress={() => setKind("company")}
          />
        </View>

        <Muted>Papel nos empréstimos</Muted>
        <View style={wrap}>
          <Chip
            label="Me deve"
            selected={role === "debtor"}
            onPress={() => setRole("debtor")}
          />
          <Chip
            label="Eu devo"
            selected={role === "creditor"}
            onPress={() => setRole("creditor")}
          />
          <Chip
            label="Ambos"
            selected={role === "both"}
            onPress={() => setRole("both")}
          />
        </View>
        <Muted>
          "Me deve" aparece quando você empresta. "Eu devo" aparece quando você
          pega emprestado, por exemplo de um banco. "Ambos" aparece nos dois
          casos. O papel só filtra a lista dentro de Empréstimos: cartões,
          despesas compartilhadas e recebimentos aceitam qualquer cadastro.
        </Muted>

        <Field
          label="E-mail (opcional)"
          value={email}
          onChangeText={setEmail}
          placeholder="maria@exemplo.com"
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
        />
        <Muted>
          O e-mail será usado para enviar resumos de vencimentos e despesas,
          quando essa função existir.
        </Muted>
        <ErrorText message={error} />
        <Btn
          label={editingId ? "Salvar alterações" : "Criar cadastro"}
          onPress={save}
        />
        {editingId ? (
          <Btn label="Cancelar" variant="outline" onPress={reset} />
        ) : null}
      </Card>

      <Card>
        <Title>Pessoas e empresas cadastradas</Title>
        <Muted>Toque num cadastro para ver as opções.</Muted>
        {items.length === 0 ? <Muted>Nenhum cadastro ainda.</Muted> : null}
        {items.map((p) => (
          <TapRow key={p.id} onPress={() => openSheet(p)}>
            <Text
              style={{
                color: p.archived ? t.textMuted : t.text,
                fontWeight: "700",
                fontSize: 16,
              }}
            >
              {p.name}
              {p.archived ? " (arquivada)" : ""}
            </Text>
            <Muted>
              {describe(p)} · {p.email ?? "sem e-mail"}
            </Muted>
          </TapRow>
        ))}
      </Card>

      <ActionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </Screen>
  );
}
