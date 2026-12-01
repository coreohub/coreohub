import { describe, it, expect } from 'vitest'
import { planPayout } from '../supabase/functions/_shared/payout-plan'
import { runPlannedPayout } from '../supabase/functions/_shared/payout-run'
import { resolveMaxAmount, pixLimitMessage } from '../supabase/functions/_shared/transfer-scope'
import { previewTransfer, type PreviewRow } from '../utils/transferPreview'

const items = [{ id: 'a', net: 60 }, { id: 'b', net: 50 }, { id: 'c', net: 30 }]
const row = (id: string, net: number, over: Partial<PreviewRow> = {}): PreviewRow => ({
  id, net_amount: net, refund_amount: null, release_at: '2026-01-01T00:00:00Z', card_credit_at: null, ...over,
})

describe('resolveMaxAmount', () => {
  it('campo ausente = transferir tudo', () => {
    expect(resolveMaxAmount(undefined)).toEqual({ ok: true, value: null })
  })
  it('presente e inválido nunca vira "tudo"', () => {
    for (const v of [null, '', '100', 0, -1, 0.001, NaN, Infinity, {}, true]) {
      expect(resolveMaxAmount(v)).toEqual({ ok: false, reason: 'invalid_amount' })
    }
  })
  it('arredonda pra baixo no centavo', () => {
    expect(resolveMaxAmount(100.009)).toEqual({ ok: true, value: 100 })
    expect(resolveMaxAmount(0.29)).toEqual({ ok: true, value: 0.29 })
    expect(resolveMaxAmount(3500)).toEqual({ ok: true, value: 3500 })
  })
})

describe('planPayout com teto', () => {
  it('soma vendas inteiras sem passar do teto', () => {
    const p = planPayout({ items, balance: 1000, maxWithdraw: 95 })
    expect(p.coveredIds).toEqual(['a', 'c'])
    expect(p.withdraw).toBe(90)
  })
  it('o saldo continua valendo quando é menor que o teto', () => {
    expect(planPayout({ items, balance: 55, maxWithdraw: 95 }).withdraw).toBe(50)
  })
  it('com crédito de taxa, o saque (não a soma das linhas) respeita o teto', () => {
    const p = planPayout({ items, balance: 1000, feeCredit: 12.9, maxWithdraw: 100 })
    expect(p.base).toBe(110)
    expect(p.withdraw).toBe(97.1)
  })
  it('teto menor que qualquer venda: nada', () => {
    expect(planPayout({ items, balance: 1000, maxWithdraw: 10 }).withdraw).toBe(0)
  })
  it('sem teto, nada muda', () => {
    expect(planPayout({ items, balance: 1000 }).withdraw).toBe(140)
  })
})

describe('runPlannedPayout com teto', () => {
  const run = async (maxWithdraw: number) => {
    const sent: number[] = []
    const marked: string[][] = []
    const original = globalThis.fetch
    globalThis.fetch = (async (url: string, init?: { body?: string }) => {
      if (String(url).endsWith('/transfers')) {
        sent.push(JSON.parse(init!.body!).value)
        return new Response(JSON.stringify({ id: 'tr_1' }), { status: 200 })
      }
      return new Response(JSON.stringify({ balance: 1000 }), { status: 200 })
    }) as typeof fetch
    try {
      const r = await runPlannedPayout({
        supabase: {}, items, producerApiKey: 'k', producerPixKey: '12345678000195',
        asaasBaseUrl: 'https://asaas.test', description: 't', releasedManually: true, maxWithdraw,
        markCovered: async (ids) => { marked.push(ids); return { error: null } },
      })
      return { r, sent, marked }
    } finally {
      globalThis.fetch = original
    }
  }

  it('saca só até o teto e marca só as linhas pagas', async () => {
    const { r, sent, marked } = await run(95)
    expect(sent).toEqual([90])
    expect(marked).toEqual([['a', 'c']])
    expect(r.result.value).toBe(90)
  })
  it('teto menor que a menor venda não chama a transferência', async () => {
    const { r, sent, marked } = await run(10)
    expect(r.result.reason).toBe('amount_below_item')
    expect(sent).toEqual([])
    expect(marked).toEqual([])
  })
})

describe('previewTransfer', () => {
  const rows = [row('a', 60), row('b', 50), row('c', 30)]
  it('ignora retido e cartão não creditado', () => {
    const p = previewTransfer([
      ...rows,
      row('r', 500, { release_at: '2099-01-01T00:00:00Z' }),
      row('k', 500, { card_credit_at: '2099-01-01T00:00:00Z' }),
    ], null)
    expect(p.amount).toBe(140)
    expect(p.smallestItem).toBe(30)
  })
  it('desconta o estorno parcial', () => {
    expect(previewTransfer([row('a', 60, { refund_amount: 10 })], null).amount).toBe(50)
  })
  it('taxa já cobrada sai do total e respeita o teto', () => {
    expect(previewTransfer(rows, 'credit')).toMatchObject({ amount: 127.1, fee: 12.9 })
    expect(previewTransfer(rows, 'credit', 100)).toMatchObject({ amount: 97.1, fee: 12.9 })
  })
  it('taxa futura só entra a partir de R$ 17,90', () => {
    expect(previewTransfer([row('a', 15)], 'future')).toMatchObject({ amount: 15, fee: 0 })
  })
})

describe('pixLimitMessage', () => {
  it('traduz a recusa noturna com o valor', () => {
    const m = pixLimitMessage('400: {"errors":[{"description":"O valor desta transação é superior ao seu limite Pix noturno por transação. Você não pode efetuar uma transação com valor superior a R$ 3.500,00')
    expect(m).toContain('limite Pix noturno (R$ 3.500,00)')
    expect(m).toContain('Nada foi transferido')
  })
  it('outros erros não são tratados como limite', () => {
    expect(pixLimitMessage('400: chave inválida')).toBeNull()
    expect(pixLimitMessage(undefined)).toBeNull()
  })
})
