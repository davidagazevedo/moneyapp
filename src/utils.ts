// ---------- Dinheiro ----------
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

// ---------- Datas (sempre texto AAAA-MM-DD, sem fuso horário) ----------
const pad = (n: number) => String(n).padStart(2, "0");

export function toISO(y: number, m: number, d: number): string {
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function daysInMonth(y: number, m: number): number {
  return new Date(y, m, 0).getDate();
}

export function todayISO(): string {
  const d = new Date();
  return toISO(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

export function monthStartISO(iso: string): string {
  return iso.slice(0, 7) + "-01";
}

// Soma n meses mantendo o dia (dia 31 vira o último dia do mês curto)
export function addMonthsKeepDay(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return toISO(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

export function addMonths(monthIso: string, n: number): string {
  return addMonthsKeepDay(monthStartISO(monthIso), n);
}

export function nextMonthStart(iso: string): string {
  return addMonths(iso, 1);
}

export function monthLabel(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  const text = new Date(y, m - 1, 1).toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
  });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function formatDateBR(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

// Aceita DD/MM/AAAA. Retorna AAAA-MM-DD ou null.
export function parseDateBR(input: string): string | null {
  const m = input.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = Number(m[3]);
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12) return null;
  if (d < 1 || d > daysInMonth(y, mo)) return null;
  return toISO(y, mo, d);
}

// Data sugerida ao lançar: hoje, se estiver no mês exibido; senão o dia 1
export function defaultDateFor(month: string): string {
  return monthStartISO(todayISO()) === month ? todayISO() : month;
}
