// Decide o escopo de uma transferência manual do produtor (manual-transfer-now).
// Módulo puro — testado no Vitest.
//
//   'available' : só o que já passou da janela de 7 dias (sem risco de estorno).
//   'all'       : antecipa também o que ainda está retido.
//
// O padrão é SEMPRE 'available': antecipar exige pedir 'all' de propósito (padrão
// seguro por default). Quando o Termo que retira a antecipação estiver publicado,
// quem o aceitou não pode mais pedir 'all' (gate por versão, mesmo molde das multas
// por atraso). Termo 1.10 (cláusula 12.3 nova) é a versão mínima; quem ainda está em
// versão anterior mantém a 12.3 antiga até aceitar.

import { termsVersionAtLeast } from './terms-version.ts'

export type TransferScope = 'available' | 'all'

/** Versão mínima do Termo que retira a antecipação. null = ainda não publicada (gate desligado). */
export const EARLY_PAYOUT_OFF_MIN_TERMS_VERSION: string | null = '1.10'

export type ScopeDecision =
  | { ok: true; scope: TransferScope }
  | { ok: false; reason: 'early_payout_disabled' }

export function resolveTransferScope(opts: {
  requested: unknown
  termsVersion: string | null | undefined
  earlyPayoutOffMinVersion?: string | null
}): ScopeDecision {
  const scope: TransferScope = opts.requested === 'all' ? 'all' : 'available'
  if (scope === 'all') {
    const min = opts.earlyPayoutOffMinVersion === undefined
      ? EARLY_PAYOUT_OFF_MIN_TERMS_VERSION
      : opts.earlyPayoutOffMinVersion
    if (min && termsVersionAtLeast(opts.termsVersion, min)) {
      return { ok: false, reason: 'early_payout_disabled' }
    }
  }
  return { ok: true, scope }
}

export type MaxAmountDecision =
  | { ok: true; value: number | null }
  | { ok: false; reason: 'invalid_amount' }

/** Valor máximo pedido pelo produtor (repasse parcial). Campo AUSENTE = transferir tudo;
 *  campo presente e inválido (null, texto, zero, negativo) é erro, nunca vira "tudo". */
export function resolveMaxAmount(requested: unknown): MaxAmountDecision {
  if (requested === undefined) return { ok: true, value: null }
  if (typeof requested !== 'number' || !Number.isFinite(requested)) return { ok: false, reason: 'invalid_amount' }
  const cents = Math.floor(requested * 100 + 1e-6)
  if (cents < 1) return { ok: false, reason: 'invalid_amount' }
  return { ok: true, value: cents / 100 }
}

/** Teto por Pix do repasse automático: limite diurno por transação da Asaas (recusa de 02/12/2026). */
export const PIX_AUTO_MAX_DEFAULT = 8000

/** Lê o segredo PIX_AUTO_MAX (reais, ex.: "8000" ou "3500.50"). Ausente ou inválido = padrão. */
export function autoPixMax(raw: string | null | undefined): number {
  const text = String(raw ?? '').trim()
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return PIX_AUTO_MAX_DEFAULT
  const value = Number(text)
  return value > 0 ? value : PIX_AUTO_MAX_DEFAULT
}

/** Valor do limite informado numa recusa de Pix da Asaas, em reais. null = não é limite ou veio sem valor. */
export function pixLimitValue(error: string | null | undefined): number | null {
  const text = String(error ?? '')
  if (!/limite\s+pix/i.test(text)) return null
  const valor = text.match(/R\$\s?(\d[\d.]*,\d{2})/)?.[1]
  if (!valor) return null
  const n = Number(valor.replace(/\./g, '').replace(',', '.'))
  return n > 0 ? n : null
}

/** Traduz a recusa da Asaas por limite de Pix. null = o erro não é de limite. */
export function pixLimitMessage(error: string | null | undefined): string | null {
  const text = String(error ?? '')
  if (!/limite\s+pix/i.test(text)) return null
  const periodo = /limite\s+pix\s+noturno/i.test(text) ? ' noturno'
    : /limite\s+pix\s+diurno/i.test(text) ? ' diurno' : ''
  const valor = text.match(/R\$\s?\d[\d.]*,\d{2}/)?.[0]
  return `A Asaas recusou: o valor passa do seu limite Pix${periodo}${valor ? ` (${valor})` : ''}.`
    + ' Nada foi transferido. Tente um valor menor.'
}
