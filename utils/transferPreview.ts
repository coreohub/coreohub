// Prévia do repasse manual: quanto vai sair, antes de confirmar. Usa a mesma escolha de
// vendas do servidor (planPayout). O saldo real da subconta só o servidor conhece.
import { planPayout } from '../supabase/functions/_shared/payout-plan'

export const SUBCONTA_FEE = 12.9
const FEE_FIRST_CHARGE_MIN_BASE = 17.9

export interface PreviewRow {
  id:             string
  net_amount:     number
  refund_amount:  number | null
  release_at:     string | null
  card_credit_at: string | null
}

/** 'credit' = taxa já cobrada, falta descontar; 'future' = será cobrada neste repasse. */
export type PreviewFee = 'credit' | 'future' | null

export interface TransferPreview {
  /** Valor que sai no Pix. */
  amount:       number
  /** Taxa de abertura descontada neste repasse (0 se nenhuma). */
  fee:          number
  /** Menor venda disponível (pra explicar quando o valor digitado não cobre nenhuma). */
  smallestItem: number
}

export function previewTransfer(rows: PreviewRow[], fee: PreviewFee, maxWithdraw?: number, now = Date.now()): TransferPreview {
  const items = rows
    .filter(r => !r.card_credit_at || new Date(r.card_credit_at).getTime() <= now)
    .filter(r => !r.release_at || new Date(r.release_at).getTime() <= now)
    .sort((a, b) => {
      const ta = a.release_at ? new Date(a.release_at).getTime() : Number.MAX_SAFE_INTEGER
      const tb = b.release_at ? new Date(b.release_at).getTime() : Number.MAX_SAFE_INTEGER
      return ta !== tb ? ta - tb : a.id.localeCompare(b.id)
    })
    .map(r => ({ id: r.id, net: parseFloat(Math.max(0, Number(r.net_amount ?? 0) - Number(r.refund_amount ?? 0)).toFixed(2)) }))
    .filter(i => i.net > 0)

  const due = items.reduce((s, i) => s + i.net, 0)
  const smallestItem = items.length ? Math.min(...items.map(i => i.net)) : 0
  const first = planPayout({ items, balance: due, maxWithdraw })
  const charges = fee === 'credit' || (fee === 'future' && first.base >= FEE_FIRST_CHARGE_MIN_BASE)
  if (!charges) return { amount: first.base, fee: 0, smallestItem }

  // A taxa já saiu (ou vai sair) do saldo da subconta.
  const plan = planPayout({ items, balance: Math.max(0, due - SUBCONTA_FEE), feeCredit: SUBCONTA_FEE, maxWithdraw })
  return { amount: plan.withdraw, fee: plan.base > 0 ? SUBCONTA_FEE : 0, smallestItem }
}
