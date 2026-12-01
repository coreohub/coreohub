// Vendas de ingresso por sessão de um espetáculo (cada sessão é um evento próprio).

export interface SessionInfo {
  id:             string;
  start_date?:    string | null;
  event_time?:    string | null;
  session_label?: string | null;
}

export interface SessionTicket {
  event_id:         string;
  preco:            number | string | null;
  producer_amount:  number | string | null;
  status_pagamento: string | null;
  check_in_status?: string | null;
}

export interface SessionSalesRow {
  id:       string;
  label:    string;
  vendidos: number;
  /** Preço dos ingressos pagos, sem taxas. */
  receita:  number;
  /** O que cabe ao produtor. */
  liquido:  number;
  checkins: number;
}

const round2 = (n: number): number => parseFloat(n.toFixed(2));

/** "Dom, 20/12 · 15:30" (com o nome da sessão na frente, se houver). */
export function sessionLabelOf(s: SessionInfo): string {
  const parts: string[] = [];
  if (s.session_label?.trim()) parts.push(s.session_label.trim());
  if (s.start_date) {
    const d = new Date(`${s.start_date.slice(0, 10)}T12:00:00`);
    const dia = d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
    const data = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    parts.push(`${dia.charAt(0).toUpperCase()}${dia.slice(1)}, ${data}`);
  }
  if (s.event_time) parts.push(s.event_time.slice(0, 5));
  return parts.join(' · ') || 'Sessão';
}

/** Uma linha por sessão, em ordem de data e horário. Só ingresso APROVADO conta. */
export function salesBySession(sessions: SessionInfo[], tickets: SessionTicket[]): SessionSalesRow[] {
  const order = (s: SessionInfo) => `${s.start_date ?? ''} ${s.event_time ?? ''}`;
  return [...sessions]
    .sort((a, b) => order(a).localeCompare(order(b)))
    .map((s) => {
      const paid = tickets.filter((t) => t.event_id === s.id && t.status_pagamento === 'APROVADO');
      return {
        id:       s.id,
        label:    sessionLabelOf(s),
        vendidos: paid.length,
        receita:  round2(paid.reduce((sum, t) => sum + Number(t.preco ?? 0), 0)),
        liquido:  round2(paid.reduce((sum, t) => sum + Number(t.producer_amount ?? 0), 0)),
        checkins: paid.filter((t) => t.check_in_status === 'OK').length,
      };
    });
}

export function totalSessionSales(rows: SessionSalesRow[]) {
  return {
    vendidos: rows.reduce((s, r) => s + r.vendidos, 0),
    receita:  round2(rows.reduce((s, r) => s + r.receita, 0)),
    liquido:  round2(rows.reduce((s, r) => s + r.liquido, 0)),
    checkins: rows.reduce((s, r) => s + r.checkins, 0),
  };
}
