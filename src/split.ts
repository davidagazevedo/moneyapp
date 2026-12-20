import { parseMoneyToCents } from "@/utils";

export type SplitResult = {
  shares: { person_id: string; amount_cents: number }[];
  own: number;
  error?: string;
};

export function buildSplit(o: {
  total: number | null;
  people: string[];
  mode: "equal" | "custom";
  includeMe: boolean;
  amounts: Record<string, string>;
  nameOf: (id: string) => string;
}): SplitResult {
  const { total, people, mode, includeMe, amounts, nameOf } = o;
  if (people.length === 0) return { shares: [], own: total ?? 0 };
  if (total === null || total <= 0)
    return {
      shares: [],
      own: 0,
      error: "Informe o valor total antes de ratear.",
    };

  let list: { person_id: string; amount_cents: number }[] = [];
  if (mode === "equal") {
    const n = people.length + (includeMe ? 1 : 0);
    const base = Math.floor(total / n);
    let rem = total % n;
    // quando você participa, os centavos que sobram ficam primeiro com você
    if (includeMe && rem > 0) rem -= 1;
    list = people.map((pid) => {
      const extra = rem > 0 ? 1 : 0;
      if (rem > 0) rem -= 1;
      return { person_id: pid, amount_cents: base + extra };
    });
  } else {
    for (const pid of people) {
      const c = parseMoneyToCents(amounts[pid] ?? "");
      if (c === null || c <= 0)
        return {
          shares: [],
          own: 0,
          error: `Informe o valor de ${nameOf(pid)}. Use o formato 1.234,56`,
        };
      list.push({ person_id: pid, amount_cents: c });
    }
  }
  if (list.some((x) => x.amount_cents <= 0))
    return {
      shares: [],
      own: 0,
      error: "O valor é pequeno demais para dividir entre tantas pessoas.",
    };
  const sum = list.reduce((s, x) => s + x.amount_cents, 0);
  if (sum > total)
    return { shares: [], own: 0, error: "A soma das partes passa do total." };
  return { shares: list, own: total - sum };
}
