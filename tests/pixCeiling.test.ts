import { describe, it, expect } from 'vitest'
import { runPayoutWithPixCeiling } from '../supabase/functions/_shared/payout-run'
import { pixLimitValue, autoPixMax } from '../supabase/functions/_shared/transfer-scope'

const items = [{ id: 'a', net: 60 }, { id: 'b', net: 50 }, { id: 'c', net: 30 }]

const refusal = (limit: string) =>
  JSON.stringify({ errors: [{ code: 'invalid_object', description: `O valor desta transação é superior ao seu limite Pix diurno por transação. Você não pode efetuar uma transação com valor superior a R$ ${limit}.` }] })

describe('autoPixMax / pixLimitValue', () => {
  it('padrão 8000; segredo válido manda; inválido volta ao padrão', () => {
    expect(autoPixMax(undefined)).toBe(8000)
    expect(autoPixMax('3500.50')).toBe(3500.5)
    for (const v of ['', '0', '-1', '8.000,00', 'abc']) expect(autoPixMax(v)).toBe(8000)
  })
  it('lê o valor da recusa', () => {
    expect(pixLimitValue(`400: ${refusal('8.000,00')}`)).toBe(8000)
    expect(pixLimitValue('400: chave inválida R$ 10,00')).toBeNull()
    expect(pixLimitValue('limite Pix diurno')).toBeNull()
  })
})

describe('runPayoutWithPixCeiling', () => {
  const run = async (responses: Array<Response | Error>, maxWithdraw = 140) => {
    const sent: number[] = []
    const marked: string[][] = []
    const original = globalThis.fetch
    globalThis.fetch = (async (url: string, init?: { body?: string }) => {
      if (String(url).endsWith('/transfers')) {
        sent.push(JSON.parse(init!.body!).value)
        const next = responses.shift()!
        if (next instanceof Error) throw next
        return next
      }
      return new Response(JSON.stringify({ balance: 1000 }), { status: 200 })
    }) as typeof fetch
    try {
      const r = await runPayoutWithPixCeiling({
        supabase: {}, items, producerApiKey: 'k', producerPixKey: '12345678000195',
        asaasBaseUrl: 'https://asaas.test', description: 't', releasedManually: false, maxWithdraw,
        markCovered: async (ids) => { marked.push(ids); return { error: null } },
      })
      return { r, sent, marked }
    } finally {
      globalThis.fetch = original
    }
  }
  const ok = () => new Response(JSON.stringify({ id: 'tr_1' }), { status: 200 })
  const limited = (v: string, status = 400) => new Response(refusal(v), { status })

  it('recusa com limite menor: repete uma vez com esse valor', async () => {
    const { r, sent, marked } = await run([limited('95,00'), ok()])
    expect(sent).toEqual([140, 90])
    expect(marked).toEqual([['a', 'c']])
    expect(r.result.value).toBe(90)
  })
  it('segunda recusa não gera terceira tentativa', async () => {
    const { r, sent, marked } = await run([limited('95,00'), limited('60,00')])
    expect(sent).toEqual([140, 90])
    expect(marked).toEqual([])
    expect(r.result.swept).toBe(false)
  })
  it('resultado incerto nunca repete', async () => {
    expect((await run([limited('95,00', 500)])).sent).toEqual([140])
    expect((await run([new Error('timeout')])).sent).toEqual([140])
  })
  it('limite igual ou maior que o teto, ou outra recusa: não repete', async () => {
    expect((await run([limited('8.000,00')])).sent).toEqual([140])
    expect((await run([new Response('{"errors":[{"description":"chave inválida"}]}', { status: 400 })])).sent).toEqual([140])
  })
})
