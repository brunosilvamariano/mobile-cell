export type PeriodPreset = "today" | "yesterday" | "week" | "month" | "last_month" | "last30" | "custom" | "all";
export type ReportPeriod = { from: string | null; to: string | null; label: string; error?: string };

export const reportPeriodOptions: { value: PeriodPreset; label: string }[] = [
  { value: "today", label: "Hoje" }, { value: "yesterday", label: "Ontem" },
  { value: "week", label: "Esta semana" }, { value: "month", label: "Este mês" },
  { value: "last_month", label: "Mês anterior" }, { value: "last30", label: "Últimos 30 dias" },
  { value: "custom", label: "Período personalizado" }, { value: "all", label: "Todo o período" },
];

const saoPauloDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });

function dateKey(date: Date) {
  const parts = saoPauloDay.formatToParts(date);
  return ["year", "month", "day"].map(part => parts.find(value => value.type === part)!.value).join("-");
}

// Civil dates are calculated in UTC solely for arithmetic. Browser time zone and
// daylight-saving transitions never move a selected day to the previous day.
function civilDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}
const isoDay = (date: Date) => date.toISOString().slice(0, 10);
const displayDay = (value: string) => value.split("-").reverse().join("/");
function shiftedDay(day: string, offset: number) {
  const date = civilDate(day)!;
  date.setUTCDate(date.getUTCDate() + offset);
  return isoDay(date);
}
const invalid = (error: string): ReportPeriod => ({ from: null, to: null, label: "Confira o período", error });

export function reportToday(now = new Date()): string {
  if (!Number.isFinite(now.getTime())) throw new Error("Data de referência inválida.");
  return dateKey(now);
}

export function reportDay(timestamp: string): string | null {
  if (typeof timestamp !== "string") return null;
  if (civilDate(timestamp)) return timestamp;
  // An unqualified time has different meanings in different browsers. API
  // timestamps must declare their UTC offset before becoming a reporting day.
  if (!/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/i.test(timestamp) || !civilDate(timestamp.slice(0, 10))) return null;
  const date = new Date(timestamp);
  return Number.isFinite(date.getTime()) ? dateKey(date) : null;
}

export function resolveReportPeriod(preset: PeriodPreset, from = "", to = "", today = reportToday()): ReportPeriod {
  if (preset === "all") return { from: null, to: null, label: "Todo o período" };
  if (preset === "custom") {
    if (!from || !to) return invalid("Informe as datas inicial e final.");
    if (!civilDate(from) || !civilDate(to)) return invalid("Informe datas válidas para o período.");
    if (from > to) return invalid("A data inicial deve ser anterior ou igual à data final.");
    return { from, to, label: displayDay(from) + " a " + displayDay(to) };
  }
  const reference = civilDate(today);
  if (!reference) return invalid("Data de referência inválida.");
  switch (preset) {
    case "today": return { from: today, to: today, label: "Hoje · " + displayDay(today) };
    case "yesterday": {
      const day = shiftedDay(today, -1);
      return { from: day, to: day, label: "Ontem · " + displayDay(day) };
    }
    case "week": {
      const monday = shiftedDay(today, -((reference.getUTCDay() + 6) % 7));
      const sunday = shiftedDay(monday, 6);
      return { from: monday, to: sunday, label: "Semana de " + displayDay(monday) + " a " + displayDay(sunday) };
    }
    case "month":
    case "last_month": {
      const first = new Date(reference);
      first.setUTCDate(1);
      if (preset === "last_month") first.setUTCMonth(first.getUTCMonth() - 1);
      const last = new Date(first);
      last.setUTCMonth(last.getUTCMonth() + 1, 0);
      const start = isoDay(first), end = isoDay(last);
      return { from: start, to: end, label: displayDay(start) + " a " + displayDay(end) };
    }
    case "last30": {
      const start = shiftedDay(today, -29);
      return { from: start, to: today, label: "Últimos 30 dias · " + displayDay(start) + " a " + displayDay(today) };
    }
    default: return invalid("Escolha um período válido.");
  }
}

export function dayInReportPeriod(day: string, range: ReportPeriod): boolean {
  if (range.error || !civilDate(day)) return false;
  if (range.from && !civilDate(range.from) || range.to && !civilDate(range.to)) return false;
  if (range.from && range.to && range.from > range.to) return false;
  return (!range.from || day >= range.from) && (!range.to || day <= range.to);
}
