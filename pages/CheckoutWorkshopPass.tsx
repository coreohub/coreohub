/**
 * CheckoutWorkshopPass — Compra de um Workshop Pass (Day Pass/Full Pass),
 * guest checkout (sem login).
 *
 * Fluxo:
 *   /evento/<slug> (seção Workshops) → click no card do Pass
 *   /checkout-workshop-pass/<idOrSlug> ← AQUI (aceita UUID legado ou slug)
 *   form (nome+email+CPF+fone) + cupom + auto-detect combo via CPF
 *   → POST create-workshop-pass-registration → redirect Asaas
 *   → comprador recebe 1 email consolidado com voucher de cada workshop incluso
 */

import { maskTelefoneBR, isValidTelefone, telefoneParaCobranca } from '../utils/masks';
import { PhoneHint } from '../components/PhoneHint';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../services/supabase';
import { edgeErrorMessage } from '../utils/edgeError';
import AsaasBadge from '../components/AsaasBadge';
import CheckoutLegalNotice from '../components/CheckoutLegalNotice';
import PaymentMethodPicker, { type PayMethod } from '../components/PaymentMethodPicker';
import { computeQuantityDiscount, computeWorkshopCheckout, normalizeQuantityTiers } from '../supabase/functions/_shared/workshop-checkout';
import { installmentConfigFor } from '../supabase/functions/_shared/installment-offer';
import { isEventOver } from '../utils/eventStatus';
import { isSalesClosed } from '../utils/eventInfo';
import {
  Loader2, AlertCircle, ArrowLeft, ShieldCheck, User as UserIcon, Mail, Phone, FileText,
  Tag, X, Check, Ticket, Sparkles,
} from 'lucide-react';

const formatBRL = (n: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(n ?? 0);

const isValidCpf = (cpf: string): boolean => {
  const d = cpf.replace(/\D/g, '');
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  let s = 0;
  for (let i = 0; i < 9; i++) s += parseInt(d[i]) * (10 - i);
  let c = 11 - (s % 11);
  if (c >= 10) c = 0;
  if (c !== parseInt(d[9])) return false;
  s = 0;
  for (let i = 0; i < 10; i++) s += parseInt(d[i]) * (11 - i);
  c = 11 - (s % 11);
  if (c >= 10) c = 0;
  return c === parseInt(d[10]);
};

const formatCpf = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 11);
  return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
};

const CheckoutWorkshopPass: React.FC = () => {
  const { idOrSlug } = useParams<{ idOrSlug: string }>();
  const navigate = useNavigate();

  const [pass, setPass]     = useState<any>(null);
  const [workshopNames, setWorkshopNames] = useState<string[]>([]);
  const [esgotado, setEsgotado] = useState(false);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState<string | null>(null);
  // Falha ao pagar fica separada do erro de carregamento: não trava o botão.
  const [payError, setPayError] = useState<string | null>(null);

  // À la carte (2026-09-14): pass vira POOL de aulas, aluno marca quais quer.
  const isALaCarte = pass?.selection_mode === 'a_la_carte';
  const [poolItems, setPoolItems] = useState<Array<{
    id: string; name: string; data_inicio: string | null;
    preco_padrao: number; preco_inscritos_mostra: number | null; esgotado: boolean;
  }>>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const toggleSelected = (id: string) => setSelectedIds(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else {
      const max = pass?.max_selecionaveis ?? poolItems.length;
      if (next.size >= max) return prev;
      next.add(id);
    }
    return next;
  });

  const [name, setName]   = useState('');
  const [email, setEmail] = useState('');
  const [cpf, setCpf]     = useState('');
  const [phone, setPhone] = useState('');
  const [paying, setPaying] = useState(false);
  // Linha "Taxa de pagamento" (só quando events.processing_fee_enabled): forma escolhida no nosso checkout.
  const [payMethod, setPayMethod] = useState<PayMethod>('pix');
  const [installments, setInstallments] = useState(1);
  const [eventFee, setEventFee] = useState<{ enabled: boolean; uf: string | null; sandbox: boolean; maxInstallments: number }>({ enabled: false, uf: null, sandbox: false, maxInstallments: 1 });
  const [refundAccepted, setRefundAccepted] = useState(false);

  const [couponInput, setCouponInput] = useState('');
  const [couponApplied, setCouponApplied] = useState<{ code: string; discount: number; final_value: number } | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [couponLoading, setCouponLoading] = useState(false);

  const [combo, setCombo] = useState<{ found: boolean; registration_id?: string; coreografia?: string; formato?: string; estudio?: string } | null>(null);
  const [comboLoading, setComboLoading] = useState(false);
  const [userId, setUserId] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setUserId(data.user?.id ?? null));
  }, []);

  useEffect(() => {
    if (!idOrSlug) return;
    (async () => {
      setLoading(true);
      try {
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);
        const filter = isUuid ? 'id' : 'slug';
        const { data: p, error: passErr } = await supabase
          .from('workshop_passes')
          .select('*')
          .eq(filter, idOrSlug)
          .eq('is_published', true)
          .maybeSingle();
        if (!p && !passErr && !isUuid) {
          // Slug antigo (workshop_pass_slug_history): redireciona pro slug atual mantendo o link compartilhado vivo.
          const { data: legacy } = await supabase
            .from('workshop_pass_slug_history')
            .select('workshop_passes(slug, is_published)')
            .eq('old_slug', idOrSlug)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          const np = (legacy as any)?.workshop_passes;
          if (np?.slug && np.is_published) {
            navigate(`/checkout-workshop-pass/${np.slug}`, { replace: true });
            return;
          }
        }
        if (passErr || !p) { setError('Pass não encontrado'); return; }

        const { data: ev } = await supabase
          .from('events')
          .select('start_date, end_date, info_config')
          .eq('id', p.event_id)
          .maybeSingle();
        if (isEventOver(ev)) {
          setError('Este evento já aconteceu. Vendas encerradas.');
          return;
        }
        if (isSalesClosed(ev?.info_config)) {
          setError('Inscrições e vendas encerradas para este evento.');
          return;
        }

        // Chave e UF via RPC (a leitura direta de events é bloqueada para anon em evento privado).
        const { data: info, error: infoErr } = await supabase.rpc('get_event_processing_info', { p_event_id: p.event_id });
        if (infoErr) console.error('[CheckoutWorkshopPass] get_event_processing_info:', infoErr.message);
        const infoRow = Array.isArray(info) ? info[0] : info;
        setEventFee({ enabled: Boolean(infoRow?.processing_fee_enabled), uf: infoRow?.state ?? null, sandbox: Boolean(infoRow?.payment_sandbox), maxInstallments: Number(infoRow?.max_installments ?? 1) || 1 });
        setPass(p);

        if (p.selection_mode === 'a_la_carte') {
          const { data: items } = await supabase
            .from('workshop_pass_items')
            .select('workshops(id, name, data_inicio, preco_padrao, preco_inscritos_mostra)')
            .eq('pass_id', p.id);
          const ws = (items ?? []).map((it: any) => it.workshops).filter(Boolean);
          setWorkshopNames(ws.map((w: any) => w.name).filter(Boolean));

          // Estoque É por aula individual aqui — sem tudo-ou-nada.
          const withStock = await Promise.all(ws.map(async (w: any) => {
            const { data: stockRow } = await supabase.rpc('get_workshop_stock', { p_workshop_id: w.id });
            const row = Array.isArray(stockRow) ? stockRow[0] : stockRow;
            return { ...w, esgotado: Boolean(row?.esgotado) };
          }));
          setPoolItems(withStock);
          if (withStock.length > 0 && withStock.every(w => w.esgotado)) {
            setEsgotado(true);
            setError('Todas as aulas deste pacote estão esgotadas');
          }
        } else {
          const { data: items } = await supabase
            .from('workshop_pass_items')
            .select('workshops(name)')
            .eq('pass_id', p.id);
          setWorkshopNames((items ?? []).map((it: any) => it.workshops?.name).filter(Boolean));

          const { data: stockRow } = await supabase.rpc('get_workshop_pass_stock', { p_pass_id: p.id });
          const row = Array.isArray(stockRow) ? stockRow[0] : stockRow;
          if (row?.esgotado) {
            setEsgotado(true);
            setError('Pass esgotado');
          }
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [idOrSlug]);

  // Auto-detect combo (debounce 400ms, exige login).
  useEffect(() => {
    if (!pass?.id || !pass.auto_detect_combo) {
      setCombo(null);
      return;
    }
    if (userId === undefined) return;
    if (userId === null) {
      setCombo(null);
      return;
    }
    const clean = cpf.replace(/\D/g, '');
    if (!isValidCpf(clean)) {
      setCombo(null);
      return;
    }
    let active = true;
    const debounce = setTimeout(async () => {
      if (!active) return;
      setComboLoading(true);
      try {
        const { data, error } = await supabase.functions.invoke('detect-workshop-pass-combo', {
          body: { pass_id: pass.id, cpf: clean },
        });
        if (!active) return;
        if (error) {
          setCombo({ found: false });
        } else if (data?.found) {
          setCombo({
            found: true,
            registration_id: data.registration_id,
            coreografia: data.coreografia,
            formato: data.formato_participacao,
            estudio: data.estudio,
          });
        } else {
          setCombo({ found: false });
        }
      } finally {
        if (active) setComboLoading(false);
      }
    }, 400);
    return () => { active = false; clearTimeout(debounce); };
  }, [cpf, pass?.id, pass?.auto_detect_combo, userId]);

  const breakdown = useMemo(() => {
    if (!pass) return null;
    let precoBase: number;
    let precoAposCombo: number;
    let comboApplied = false;
    if (isALaCarte) {
      const selected = poolItems.filter(w => selectedIds.has(w.id));
      precoBase = selected.reduce((s, w) => s + Number(w.preco_padrao ?? 0), 0);
      if (combo?.found) {
        precoAposCombo = selected.reduce((s, w) => s + (w.preco_inscritos_mostra != null ? Number(w.preco_inscritos_mostra) : Number(w.preco_padrao ?? 0)), 0);
        comboApplied = precoAposCombo !== precoBase;
      } else {
        precoAposCombo = precoBase;
      }
    } else {
      precoBase = Number(pass.preco);
      if (combo?.found && pass.preco_inscritos_mostra != null) {
        precoAposCombo = Number(pass.preco_inscritos_mostra);
        comboApplied = true;
      } else {
        precoAposCombo = precoBase;
      }
    }
    // Desconto por quantidade (só à la carte): mesma função da edge. Concorre com o cupom, vale o maior,
    // empate fica com a faixa. A faixa incide sobre o total já com o combo por CPF.
    const tiers = isALaCarte ? normalizeQuantityTiers(pass.quantity_discount_tiers) : [];
    const selectedForTier = isALaCarte ? poolItems.filter(w => selectedIds.has(w.id)) : [];
    const tierRes = tiers.length > 0 && selectedForTier.length > 0
      ? computeQuantityDiscount(
          selectedForTier.map(w => (combo?.found && w.preco_inscritos_mostra != null) ? Number(w.preco_inscritos_mostra) : Number(w.preco_padrao ?? 0)),
          tiers,
        )
      : null;
    const couponDiscount = couponApplied ? Number(couponApplied.discount) : 0;
    const tierWins = Boolean(tierRes && tierRes.discount > 0 && tierRes.discount >= couponDiscount);
    const couponIgnored = tierWins && couponDiscount > 0;
    const discount = tierWins ? 0 : couponDiscount;
    const quantityDiscount = tierWins && tierRes ? tierRes.discount : 0;
    const baseAfterCoupon = Math.max(0, Number((precoAposCombo - discount - quantityDiscount).toFixed(2)));
    // Mesma fonte da edge (_shared/workshop-checkout): o total exibido é o cobrado. Passe avulso
    // (sem evento) ou chave desligada = cálculo de sempre, sem linha.
    const feeEnabled = Boolean(pass.event_id && eventFee.enabled);
    // Cartão parcelado: 3x só em evento sandbox (produção segue em 1x).
    const feeConfig = installmentConfigFor(eventFee.sandbox, eventFee.maxInstallments);
    const computeFor = (method: PayMethod, n: number) => computeWorkshopCheckout({
      product: 'passe',
      itemShares: tierWins && tierRes ? tierRes.shares : [baseAfterCoupon],
      commissionPercent: Number(pass.pass_commission_percent ?? 10),
      feeMode: pass.pass_fee_mode ?? 'repassar',
      processingFeeEnabled: feeEnabled,
      payer: pass.processing_payer ?? 'comprador',
      method,
      installments: n,
      uf: eventFee.uf,
      config: feeConfig,
    });
    const r = computeFor(payMethod, payMethod === 'card' ? installments : 1);
    // Só as parcelas que o servidor aceitaria (pedido mínimo, parcela mínima, UF): quem recusa lança.
    const cardTotals: Record<number, number> = { 1: computeFor('card', 1).chargedTotal };
    for (let n = 2; feeEnabled && n <= feeConfig.maxInstallments; n++) {
      try { cardTotals[n] = computeFor('card', n).chargedTotal; } catch { break; }
    }
    const payOptions = feeEnabled && r.chargedBeforeFee > 0
      ? { pix: computeFor('pix', 1).chargedTotal, cardTotals }
      : null;
    return {
      precoBase, precoAposCombo, comboApplied, discount,
      quantityDiscount, quantityPercent: tierWins && tierRes ? tierRes.percent : 0, couponIgnored,
      nextTier: tierRes?.next ?? null, tiers,
      commission: r.commissionTotal, feeMode: r.feeMode, charged: r.chargedTotal,
      processingFee: r.processingFee, producerPaidFee: r.producerPaidFee, feeEnabled, payOptions,
    };
  }, [pass, combo, couponApplied, isALaCarte, poolItems, selectedIds, payMethod, installments, eventFee]);

  const selectionOk = !isALaCarte || (
    selectedIds.size >= (pass?.min_selecionaveis ?? 1) &&
    selectedIds.size <= (pass?.max_selecionaveis ?? poolItems.length)
  );

  const handleApplyCoupon = async () => {
    if (!pass || couponLoading) return;
    const code = couponInput.trim();
    if (!code) return;
    setCouponError(null);
    setCouponLoading(true);
    try {
      const baseValue = breakdown?.precoAposCombo ?? Number(pass.preco);
      const { data, error: rpcErr } = await supabase.rpc('validate_workshop_pass_coupon', {
        p_pass_id: pass.id,
        p_code: code,
        p_base_value: baseValue,
      });
      if (rpcErr) throw new Error(rpcErr.message);
      const row = Array.isArray(data) ? data[0] : data;
      if (!row || row.error_message) throw new Error(row?.error_message ?? 'Cupom inválido');
      setCouponApplied({ code: row.code, discount: row.discount, final_value: row.final_value });
    } catch (e: any) {
      setCouponError(e.message ?? 'Cupom inválido');
      setCouponApplied(null);
    } finally {
      setCouponLoading(false);
    }
  };

  const handleRemoveCoupon = () => {
    setCouponApplied(null);
    setCouponInput('');
    setCouponError(null);
  };

  const canSubmit = !!name.trim()
    && (!phone || isValidTelefone(phone))
    && !!email.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    && isValidCpf(cpf)
    && !paying && !error && !comboLoading && !esgotado && selectionOk;

  const handlePay = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!canSubmit || !pass) return;
    setPaying(true);
    setPayError(null);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const { data, error: invokeErr } = await supabase.functions.invoke('create-workshop-pass-registration', {
        body: {
          pass_id: pass.id,
          buyer: {
            name: name.trim(),
            email: email.trim().toLowerCase(),
            cpf: cpf.replace(/\D/g, ''),
            phone: telefoneParaCobranca(phone),
          },
          user_id: user?.id,
          combo_opt_in: true,
          coupon_code: couponApplied?.code,
          ...(breakdown?.feeEnabled && breakdown.charged > 0
            ? { payment_method: payMethod, installments: payMethod === 'card' ? installments : 1 }
            : {}),
          ...(isALaCarte ? { selected_workshop_ids: Array.from(selectedIds) } : {}),
        },
      });
      if (invokeErr) throw new Error(await edgeErrorMessage(invokeErr, 'Erro ao criar inscrição'));
      if (data?.error) throw new Error(data.error);

      if (data?.invoice_url) {
        window.location.href = data.invoice_url;
        return;
      }

      throw new Error('Resposta inesperada do servidor');
    } catch (err: any) {
      setPayError(err.message ?? String(err));
      setPaying(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <Loader2 className="animate-spin text-brand-primary-ink" size={32} />
      </div>
    );
  }

  if ((error && !pass) || (esgotado && !pass)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-white border border-rose-500/30 rounded-2xl p-6 text-center">
          <AlertCircle className="text-rose-700 mx-auto mb-3" size={32} />
          <p className="text-slate-900 font-bold mb-2">Não foi possível carregar</p>
          <p className="text-sm text-slate-600 mb-4">{error}</p>
          <button onClick={() => navigate(-1)} className="text-xs font-black text-brand-primary-ink uppercase tracking-widest">← Voltar</button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="max-w-2xl mx-auto px-4 py-6 relative">
        <button onClick={() => navigate(-1)} className="inline-flex items-center gap-2 text-xs font-black text-slate-600 uppercase tracking-widest hover:text-brand-primary-ink mb-6">
          <ArrowLeft size={14} /> Voltar
        </button>

        <div className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest bg-[#ff0068]/20 text-brand-primary-ink px-2.5 py-1 rounded-full mb-2">
          <Ticket size={11} />{isALaCarte ? 'Single Class' : 'Workshop Pass'}
        </div>
        <h1 className="text-2xl md:text-3xl font-black tracking-tighter uppercase mb-1">{pass.name}</h1>
        {pass.description && <p className="text-sm text-slate-600 mb-2">{pass.description}</p>}
        {!isALaCarte && <p className="text-xs text-slate-500 mb-6">Inclui: {workshopNames.join(', ')}</p>}

        {esgotado && (
          <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-4 mb-4 text-sm text-rose-700 flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" />
            <span className="font-bold">{isALaCarte ? 'Todas as aulas deste pacote estão esgotadas.' : 'Esgotado — um dos workshops inclusos não tem mais vagas.'}</span>
          </div>
        )}
        {error && !esgotado && (
          <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-4 mb-4 text-sm text-rose-700 flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" />
            <span className="font-bold">{error}</span>
          </div>
        )}

        {isALaCarte && !esgotado && (
          <div className="bg-white border border-slate-200 rounded-2xl p-5 mb-4">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-600 mb-1">
              Escolha suas aulas
            </p>
            <p className="text-xs text-slate-500 mb-3">
              {pass.min_selecionaveis === pass.max_selecionaveis && pass.max_selecionaveis
                ? `Escolha exatamente ${pass.max_selecionaveis} aula(s).`
                : `Escolha de ${pass.min_selecionaveis ?? 1} a ${pass.max_selecionaveis ?? poolItems.length} aula(s).`}
              {' '}Selecionadas: {selectedIds.size}
            </p>
            <div className="space-y-2">
              {poolItems.map(w => {
                const checked = selectedIds.has(w.id);
                const precoW = combo?.found && w.preco_inscritos_mostra != null ? Number(w.preco_inscritos_mostra) : Number(w.preco_padrao ?? 0);
                const dataFmt = w.data_inicio ? new Date(w.data_inicio).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : null;
                return (
                  <label
                    key={w.id}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition ${w.esgotado ? 'border-slate-100 opacity-40 cursor-not-allowed' : checked ? 'border-[#ff0068] bg-[#ff0068]/10 cursor-pointer' : 'border-slate-200 hover:border-slate-300 cursor-pointer'}`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={w.esgotado}
                        onChange={() => toggleSelected(w.id)}
                        className="shrink-0 accent-[#ff0068]"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 truncate">{w.name}</p>
                        {dataFmt && <p className="text-[11px] text-slate-500">{dataFmt}</p>}
                        {w.esgotado && <p className="text-[11px] text-rose-700 font-bold">Esgotada</p>}
                      </div>
                    </div>
                    <span className="text-sm font-black text-slate-900 shrink-0">{formatBRL(precoW)}</span>
                  </label>
                );
              })}
            </div>
            {breakdown && breakdown.tiers.length > 0 && (
              <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                <p className="text-[10px] font-black uppercase tracking-widest text-emerald-700 mb-1.5">Desconto por quantidade de aulas</p>
                <ul className="text-xs text-emerald-100 space-y-0.5">
                  {breakdown.tiers.map(t => (
                    <li key={t.min} className={breakdown.quantityPercent === t.percent ? 'font-black' : ''}>
                      {t.min === breakdown.tiers[breakdown.tiers.length - 1].min ? `${t.min} ou mais aulas` : `${t.min} aulas`}: {t.percent}% de desconto
                    </li>
                  ))}
                </ul>
                {breakdown.nextTier && selectedIds.size > 0 && breakdown.nextTier.min <= (pass.max_selecionaveis ?? poolItems.length) && (
                  <p className="mt-2 text-xs font-bold text-slate-900">
                    {breakdown.nextTier.missing === 1
                      ? `Falta 1 aula para ${breakdown.nextTier.percent}% de desconto.`
                      : `Faltam ${breakdown.nextTier.missing} aulas para ${breakdown.nextTier.percent}% de desconto.`}
                  </p>
                )}
              </div>
            )}
            {!selectionOk && selectedIds.size > 0 && (
              <p className="mt-2 text-[11px] text-rose-700">
                {selectedIds.size < (pass.min_selecionaveis ?? 1)
                  ? `Selecione pelo menos ${pass.min_selecionaveis ?? 1} aula(s)`
                  : `Selecione no máximo ${pass.max_selecionaveis ?? poolItems.length} aula(s)`}
              </p>
            )}
          </div>
        )}

        <form onSubmit={handlePay} className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <FieldLabel icon={UserIcon} label="Nome completo">
              <input type="text" value={name} onChange={e => setName(e.target.value)} className={inputCls} placeholder="Como vai aparecer no certificado" required disabled={esgotado} />
            </FieldLabel>
            <FieldLabel icon={Mail} label="Email">
              <input type="email" value={email} onChange={e => setEmail(e.target.value)} className={inputCls} placeholder="voce@email.com" required disabled={esgotado} />
            </FieldLabel>
            <FieldLabel icon={FileText} label="CPF">
              <input type="text" value={cpf} onChange={e => setCpf(formatCpf(e.target.value))} className={inputCls} placeholder="000.000.000-00" maxLength={14} required disabled={esgotado} />
              {cpf.length === 14 && !isValidCpf(cpf) && (
                <p className="mt-1 text-[11px] text-rose-700">CPF inválido</p>
              )}
            </FieldLabel>
            <div>
              <FieldLabel icon={Phone} label="Telefone (opcional)">
                <input id="pass-buyer-phone" type="tel" autoComplete="tel-national" value={phone} onChange={e => setPhone(maskTelefoneBR(e.target.value))} className={inputCls} placeholder="(00) 00000-0000" disabled={esgotado} />
              </FieldLabel>
              <PhoneHint value={phone} inputId="pass-buyer-phone" cobranca />
            </div>
          </div>

          {pass.auto_detect_combo && (
            <>
              {userId === null && (
                <div className="bg-white border border-slate-200 rounded-xl p-3 text-sm text-slate-700 flex items-start gap-2">
                  <Sparkles size={16} className="text-brand-primary-ink mt-0.5 shrink-0" />
                  <div>
                    <p className="font-bold">Tem preço de inscrito?</p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      <button type="button" onClick={() => navigate(`/login?redirectTo=${encodeURIComponent(`/checkout-workshop-pass/${pass.slug ?? pass.id}`)}`)} className="text-brand-primary-ink font-bold underline">
                        Entre na sua conta
                      </button> para verificar se você tem o preço especial de inscrito da mostra.
                    </p>
                  </div>
                </div>
              )}
              {comboLoading && (
                <div className="bg-white border border-slate-200 rounded-xl p-3 text-xs text-slate-600 flex items-center gap-2">
                  <Loader2 size={12} className="animate-spin" /> Verificando inscrição na mostra...
                </div>
              )}
              {!comboLoading && combo?.found && (
                <div className="bg-violet-500/10 border border-violet-500/30 rounded-xl p-3 text-sm text-violet-700 flex items-start gap-2">
                  <Sparkles size={16} className="text-violet-700 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-bold">✨ Desconto de inscrito aplicado</p>
                    <p className="text-xs opacity-80 mt-0.5">
                      Você está inscrito em <strong>{combo.coreografia}</strong>{combo.estudio ? ` (${combo.estudio})` : ''} na mostra deste festival.
                    </p>
                  </div>
                </div>
              )}
            </>
          )}

          {breakdown && breakdown.precoAposCombo > 0 && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-600 mb-2 inline-flex items-center gap-1.5">
                <Tag size={11} />Cupom
              </p>
              {couponApplied ? (
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-1.5 text-sm">
                    <Check size={14} className="text-emerald-700" />
                    <span className="font-bold text-emerald-700">{couponApplied.code}</span>
                    <span className="text-emerald-700">−{formatBRL(couponApplied.discount)}</span>
                  </div>
                  <button type="button" onClick={handleRemoveCoupon} className="text-slate-600 hover:text-rose-700"><X size={14} /></button>
                </div>
              ) : (
                <div className="flex items-stretch gap-2">
                  <input
                    value={couponInput}
                    onChange={e => setCouponInput(e.target.value.toUpperCase())}
                    placeholder="Código"
                    className={inputCls}
                  />
                  <button
                    type="button"
                    disabled={!couponInput.trim() || couponLoading}
                    onClick={handleApplyCoupon}
                    className="px-4 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold uppercase tracking-widest disabled:opacity-50"
                  >
                    {couponLoading ? <Loader2 size={14} className="animate-spin" /> : 'Aplicar'}
                  </button>
                </div>
              )}
              {couponError && <p className="mt-2 text-xs text-rose-700">{couponError}</p>}
              {breakdown.couponIgnored && (
                <p className="mt-2 text-xs text-amber-700">
                  O desconto por quantidade de aulas é maior que este cupom, então vale o desconto maior e o cupom não é usado.
                </p>
              )}
            </div>
          )}

          {/* Forma de pagamento: a "Taxa de pagamento" muda conforme a escolha (só com a chave ligada) */}
          {breakdown?.payOptions && (!isALaCarte || selectedIds.size > 0) && (
            <PaymentMethodPicker
              theme="light"
              options={breakdown.payOptions}
              method={payMethod}
              installments={installments}
              onMethodChange={setPayMethod}
              onInstallmentsChange={setInstallments}
              maxInstallments={Math.max(...Object.keys(breakdown.payOptions.cardTotals).map(Number))}
              refundTarget="o valor da inscrição"
              formatBRL={formatBRL}
            />
          )}

          {breakdown && (!isALaCarte || selectedIds.size > 0) && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2">
              <Row label={isALaCarte ? `Aulas selecionadas (${selectedIds.size})` : 'Preço do pass'} value={formatBRL(breakdown.precoBase)} />
              {breakdown.comboApplied && breakdown.precoAposCombo !== breakdown.precoBase && (
                <Row label="Desconto inscrito" value={`−${formatBRL(breakdown.precoBase - breakdown.precoAposCombo)}`} highlight="violet" />
              )}
              {breakdown.quantityDiscount > 0 && (
                <Row label={`Desconto por ${selectedIds.size} aulas (${breakdown.quantityPercent}%)`} value={`−${formatBRL(breakdown.quantityDiscount)}`} highlight="emerald" />
              )}
              {breakdown.discount > 0 && (
                <Row label="Cupom" value={`−${formatBRL(breakdown.discount)}`} highlight="emerald" />
              )}
              {breakdown.feeMode === 'repassar' && breakdown.commission > 0 && (
                <Row label="Taxa CoreoHub" value={formatBRL(breakdown.commission)} />
              )}
              {breakdown.feeEnabled && breakdown.processingFee > 0 && (() => {
                // Parcelado: a linha separa "taxa de pagamento" (igual à vista) da "taxa de parcelamento".
                const opts = breakdown.payOptions;
                const instFee = opts && payMethod === 'card' && installments > 1
                  ? Math.max(0, (opts.cardTotals[installments] ?? 0) - (opts.cardTotals[1] ?? 0)) : 0;
                const payFee = Math.max(0, breakdown.processingFee - instFee);
                return (
                  <>
                    {payFee > 0 && <Row label="Taxa de pagamento" value={formatBRL(payFee)} />}
                    {instFee > 0 && <Row label="Taxa de parcelamento" value={formatBRL(instFee)} />}
                  </>
                );
              })()}
              <div className="border-t border-slate-200 pt-2 flex items-center justify-between">
                <span className="text-sm font-black uppercase tracking-widest">Total</span>
                <span className="text-2xl font-black text-slate-900">{formatBRL(breakdown.charged)}</span>
              </div>
            </div>
          )}

          <CheckoutLegalNotice
            accepted={refundAccepted}
            onAcceptedChange={setRefundAccepted}
            theme="light"
          />

          {payError && (
            <div role="alert" className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-4 text-sm text-rose-700 flex items-center gap-2">
              <AlertCircle size={16} className="shrink-0" />
              <span className="font-bold">{payError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={!canSubmit || !refundAccepted}
            title={
              comboLoading ? 'Verificando inscrição na mostra...'
                : !refundAccepted ? 'Aceite a política de reembolso para prosseguir'
                : undefined
            }
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-brand-primary-strong px-4 py-3.5 text-sm font-black uppercase tracking-widest text-white shadow-lg shadow-[#ff0068]/30 hover:bg-[#ff1a78] disabled:opacity-40 disabled:cursor-not-allowed transition"
          >
            {(paying || comboLoading) && <Loader2 size={16} className="animate-spin" />}
            {comboLoading ? 'Verificando...'
              : isALaCarte && selectedIds.size === 0 ? 'Selecione ao menos 1 aula'
              : `${isALaCarte ? 'Comprar aulas' : 'Comprar pass'} · ${formatBRL(breakdown?.charged ?? 0)}`}
          </button>

          <div className="flex items-center justify-center gap-2 text-[10px] text-slate-500 uppercase tracking-widest">
            <ShieldCheck size={11} /> Pagamento seguro Asaas · CoreoHub
          </div>

          <div className="flex justify-center pt-2">
            <AsaasBadge variant="compact" theme="positive" width={100} height={30} />
          </div>
        </form>
      </div>
    </div>
  );
};

const FieldLabel: React.FC<{ icon: any; label: string; children: React.ReactNode }> = ({ icon: Icon, label, children }) => (
  <label className="block">
    <span className="text-[10px] font-black uppercase tracking-widest text-slate-600 mb-1 inline-flex items-center gap-1.5">
      <Icon size={10} />{label}
    </span>
    {children}
  </label>
);

const Row: React.FC<{ label: string; value: string; highlight?: 'violet' | 'emerald' }> = ({ label, value, highlight }) => (
  <div className="flex items-center justify-between text-sm">
    <span className="text-slate-600">{label}</span>
    <span className={`font-bold ${highlight === 'violet' ? 'text-violet-700' : highlight === 'emerald' ? 'text-emerald-700' : 'text-slate-900'}`}>{value}</span>
  </div>
);

const inputCls = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#ff0068]/40';

export default CheckoutWorkshopPass;
