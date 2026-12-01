// Vendas de ingresso por dia (horário de Brasília), somando as sessões de um espetáculo.

export interface DailyTicket {
  preco:            number | string | null;
  status_pagamento: string | null;
  paid_at?:         string | null;
  created_at?:      string | null;
}

export interface DailySalesRow {
  /** YYYY-MM-DD no horário de Brasília. */
  day:      string;
  vendidos: number;
  /** Preço dos ingressos pagos, sem taxas. */
  receita:  number;
}

const brDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
});

export const brDayOf = (instant: string | Date): string => brDay.format(new Date(instant));

const nextDay = (day: string): string => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/**
 * Uma linha por dia, da primeira venda até hoje, com os dias sem venda zerados.
 * Depois do evento (`lastEventDay`), a série para no dia do evento ou na última venda.
 * Só ingresso APROVADO conta, no dia do pagamento (sem ele, no dia do pedido).
 */
export function salesByDay(tickets: DailyTicket[], lastEventDay?: string | null, now: Date = new Date()): DailySalesRow[] {
  const days = new Map<string, { vendidos: number; cents: number }>();
  for (const t of tickets) {
    if (t.status_pagamento !== 'APROVADO') continue;
    const when = t.paid_at ?? t.created_at;
    if (!when) continue;
    const day = brDayOf(when);
    const cur = days.get(day) ?? { vendidos: 0, cents: 0 };
    cur.vendidos += 1;
    cur.cents += Math.round(Number(t.preco ?? 0) * 100);
    days.set(day, cur);
  }
  if (days.size === 0) return [];

  const sorted = [...days.keys()].sort();
  const today = brDayOf(now);
  const eventDay = lastEventDay?.slice(0, 10);
  const limit = eventDay && eventDay < today ? eventDay : today;
  const lastSale = sorted[sorted.length - 1];
  const end = lastSale > limit ? lastSale : limit;

  const rows: DailySalesRow[] = [];
  for (let day = sorted[0]; day <= end; day = nextDay(day)) {
    const cur = days.get(day);
    rows.push({ day, vendidos: cur?.vendidos ?? 0, receita: (cur?.cents ?? 0) / 100 });
  }
  return rows;
}
