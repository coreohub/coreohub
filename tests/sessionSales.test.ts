import { describe, it, expect } from 'vitest'
import { salesBySession, totalSessionSales, sessionLabelOf } from '../utils/sessionSales'
import { fetchAllRows } from '../utils/fetchAllRows'

const sessions = [
  { id: 'b', start_date: '2026-12-20', event_time: '19:30' },
  { id: 'a', start_date: '2026-12-20', event_time: '15:30' },
]
const t = (event_id: string, over: Record<string, unknown> = {}) => ({
  event_id, preco: 50, producer_amount: 45, status_pagamento: 'APROVADO', ...over,
})

describe('salesBySession', () => {
  it('ordena por data e horário e soma só ingressos aprovados', () => {
    const rows = salesBySession(sessions, [t('a'), t('a', { check_in_status: 'OK' }), t('b', { status_pagamento: 'ESTORNADO' }), t('b', { preco: '40', producer_amount: '40' })])
    expect(rows.map(r => r.id)).toEqual(['a', 'b'])
    expect(rows[0]).toMatchObject({ vendidos: 2, receita: 100, liquido: 90, checkins: 1 })
    expect(totalSessionSales(rows)).toMatchObject({ vendidos: 3, receita: 140, liquido: 130 })
  })

  it('rótulo traz dia da semana, data e horário', () => {
    expect(sessionLabelOf(sessions[1])).toBe('Dom, 20/12 · 15:30')
  })
})

describe('fetchAllRows', () => {
  it('pagina além de 1000 linhas', async () => {
    const all = Array.from({ length: 2300 }, (_, i) => i)
    const out = await fetchAllRows<number>(async (from, to) => ({ data: all.slice(from, to + 1), error: null }))
    expect(out).toHaveLength(2300)
  })

  it('propaga o erro da consulta', async () => {
    await expect(fetchAllRows(async () => ({ data: null, error: { message: 'x' } }))).rejects.toThrow('x')
  })
})
