// Converte "1.234,56" ou "-50" em centavos. Retorna null se for inválido.
export function parseMoneyToCents(input: string): number | null {
  let s = input.trim().replace(/\s/g, "").replace(/^R\$/, "");
  if (!s) return null;
  s = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) return null;
  const negative = s.startsWith("-");
  const [int, dec = ""] = s.replace("-", "").split(".");
  const cents =
    parseInt(int, 10) * 100 + parseInt((dec + "00").slice(0, 2), 10);
  return negative ? -cents : cents;
}

export function centsToInput(cents: number): string {
  const abs = Math.abs(cents);
  const text = `${Math.floor(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
  return cents < 0 ? `-${text}` : text;
}

export function formatCents(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

export function friendlyError(error: {
  code?: string;
  message: string;
}): string {
  if (error.code === "23505") return "Já existe um item com esse nome.";
  if (error.code === "23503")
    return "Este item está em uso e não pode ser excluído ou alterado desse jeito. Use Arquivar.";
  return error.message;
}
