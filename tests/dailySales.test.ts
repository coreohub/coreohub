import { describe, it, expect } from 'vitest';
import { salesByDay, brDayOf } from '../utils/dailySales';

const ticket = (paid_at: string | null, preco: number | string = 50, extra: Record<string, unknown> = {}) =>
  ({ paid_at, preco, status_pagamento: 'APROVADO', ...extra });

const now = new Date('2026-12-01T15:00:00Z');

describe('salesByDay', () => {
  it('usa o dia de Brasília, não o de UTC', () => {
    expect(brDayOf('2026-11-16T02:30:00Z')).toBe('2026-11-15');
    expect(brDayOf('2026-11-16T03:00:00Z')).toBe('2026-11-16');
  });

  it('soma por dia, zera os dias sem venda e vai até hoje', () => {
    const rows = salesByDay([
      ticket('2026-11-28T12:00:00Z', 50),
      ticket('2026-11-28T20:00:00Z', '40.00'),
      ticket('2026-11-30T12:00:00Z', 60),
    ], '2026-12-20', now);
    expect(rows).toEqual([
      { day: '2026-11-28', vendidos: 2, receita: 90 },
      { day: '2026-11-29', vendidos: 0, receita: 0 },
      { day: '2026-11-30', vendidos: 1, receita: 60 },
      { day: '2026-12-01', vendidos: 0, receita: 0 },
    ]);
  });

  it('ignora o que não está aprovado', () => {
    expect(salesByDay([
      ticket('2026-11-28T12:00:00Z', 50, { status_pagamento: 'PENDENTE' }),
      ticket('2026-11-28T12:00:00Z', 50, { status_pagamento: 'ESTORNADO' }),
    ], null, now)).toEqual([]);
  });

  it('sem paid_at usa o dia do pedido', () => {
    const rows = salesByDay([ticket(null, 30, { created_at: '2026-12-01T12:00:00Z' })], null, now);
    expect(rows).toEqual([{ day: '2026-12-01', vendidos: 1, receita: 30 }]);
  });

  it('depois do evento a série para no dia do evento', () => {
    const rows = salesByDay([ticket('2026-11-28T12:00:00Z')], '2026-11-30', now);
    expect(rows.map(r => r.day)).toEqual(['2026-11-28', '2026-11-29', '2026-11-30']);
  });

  it('não perde venda feita depois da data do evento', () => {
    const rows = salesByDay([ticket('2026-11-28T12:00:00Z'), ticket('2026-11-30T12:00:00Z')], '2026-11-29', now);
    expect(rows[rows.length - 1]).toEqual({ day: '2026-11-30', vendidos: 1, receita: 50 });
  });

  it('atravessa a virada do mês sem pular dias e soma sem erro de centavos', () => {
    const rows = salesByDay([ticket('2026-10-31T12:00:00Z', 0.1), ticket('2026-10-31T13:00:00Z', 0.2)], '2026-11-02', now);
    expect(rows.map(r => r.day)).toEqual(['2026-10-31', '2026-11-01', '2026-11-02']);
    expect(rows[0].receita).toBe(0.3);
  });
});
