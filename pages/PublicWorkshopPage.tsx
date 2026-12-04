/**
 * PublicWorkshopPage — Vitrine pública de 1 workshop (/workshop/:idOrSlug).
 *
 * Anon pode acessar (RLS permite SELECT em workshops com is_published=true).
 * Mostra cover, professor, modalidade, data/local, preço do lote ativo,
 * estoque restante, e botão "Inscrever-se" → /checkout-workshop/:idOrSlug.
 */

import { getUfRule } from '../supabase/functions/_shared/uf-rules';
import { isSalesClosed } from '../utils/eventInfo';
import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { supabase } from '../services/supabase';
import { diffDias, todayISO, findNextWorkshopLot } from '../utils/lotes';
import AvisoViradaLote from '../components/AvisoViradaLote';
import PriceFeeNote from '../components/PriceFeeNote';
import { computePriceDisclosure } from '../utils/priceDisclosure';
import { safeHttpUrl } from '../utils/safeUrl';
import {
  Loader2, AlertCircle, ArrowLeft, Calendar, Clock, MapPin, User as UserIcon,
  GraduationCap, Tag, Users, Globe, Instagram, Award, Share2,
} from 'lucide-react';

interface Workshop {
  id: string;
  event_id: string | null;
  name: string;
  slug: string | null;
  description: string | null;
  cover_url: string | null;
  cover_focal_x: number | null;
  cover_focal_y: number | null;
  professor_name: string;
  professor_bio: string | null;
  professor_bio_short: string | null;
  professor_photo_url: string | null;
  professor_photo_focal_x: number | null;
  professor_photo_focal_y: number | null;
  professor_instagram: string | null;
  professor_site_url: string | null;
  professor_is_public: boolean;
  modalidade: string | null;
  nivel: 'iniciante' | 'intermediario' | 'avancado' | 'todos';
  data_inicio: string;
  data_fim: string | null;
  duracao_minutos: number | null;
  local: string | null;
  capacidade_max: number | null;
  preco_padrao: number;
  preco_inscritos_mostra: number | null;
  gratis_para_inscritos: boolean;
  is_published: boolean;
  hospedagem_delta: number | null;
  events: { slug: string | null; name: string } | null;
}

interface Stock {
  capacidade_max: number | null;
  vendidos: number;
  restantes: number | null;
  esgotado: boolean;
  active_lot_id: string | null;
  active_lot_nome: string | null;
  active_lot_preco: number | null;
  active_lot_preco_combo: number | null;
  active_lot_quantidade_max: number | null;
  active_lot_vendidos: number;
  active_lot_restantes: number | null;
  active_lot_esgotado: boolean;
}

const fmtCurrency = (n: number | null | undefined) =>
  n == null ? '—' : Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const fmtDateTime = (iso: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

const NIVEL_LABEL: Record<string, string> = {
  iniciante: 'Iniciante',
  intermediario: 'Intermediário',
  avancado: 'Avançado',
  todos: 'Todos os níveis',
};

const PublicWorkshopPage: React.FC = () => {
  const { idOrSlug } = useParams<{ idOrSlug: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const discountToken = searchParams.get('discount_token');

  const [workshop, setWorkshop] = useState<Workshop | null>(null);
  const [eventFee, setEventFee] = useState<{ enabled: boolean; uf: string | null; sandbox: boolean; maxInstallments: number }>({ enabled: false, uf: null, sandbox: false, maxInstallments: 1 });
  const [stock, setStock]       = useState<Stock | null>(null);
  const [proximoLote, setProximoLote] = useState<{ preco: number; dataVirada: string; dias: number } | null>(null);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState<string | null>(null);
  const [toast, setToast]       = useState<string | null>(null);

  // Próximo lote — pra avisar "sobe pra R$X em [data]" (mesmo padrão de
  // Ingressos/Inscrições). RPC get_workshop_stock só devolve o lote vigente,
  // então busca separada em workshop_lots. Chamada tanto no load inicial
  // quanto no polling, senão o aviso fica desatualizado se a virada
  // acontecer com a aba aberta (preço atualiza, aviso não).
  const fetchProximoLote = async (workshopId: string, stRow: Stock | null) => {
    if (!stRow?.active_lot_id) { setProximoLote(null); return; }
    const { data: lotsData } = await supabase
      .from('workshop_lots')
      .select('id, ordem, preco, data_inicio')
      .eq('workshop_id', workshopId)
      .eq('is_active', true);
    if (!Array.isArray(lotsData)) return;
    const ativo = lotsData.find((l: any) => l.id === stRow.active_lot_id);
    const proximo = ativo ? findNextWorkshopLot(lotsData as any[], { ...ativo, preco: stRow.active_lot_preco } as any) : null;
    if (proximo) {
      const dataVirada = String(proximo.data_inicio).slice(0, 10);
      setProximoLote({ preco: Number(proximo.preco), dataVirada, dias: diffDias(todayISO(), dataVirada) });
    } else {
      setProximoLote(null);
    }
  };

  useEffect(() => {
    if (!idOrSlug) return;
    (async () => {
      setLoading(true);
      try {
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);
        const filter = isUuid ? 'id' : 'slug';
        const { data: ws, error: wsErr } = await supabase
          .from('workshops')
          .select('*, events(slug, name, info_config)')
          .eq(filter, idOrSlug)
          .eq('is_published', true)
          .maybeSingle();

        if (!ws && !wsErr && !isUuid) {
          // Slug antigo (workshop_slug_history): redireciona pro slug atual mantendo o link compartilhado vivo.
          const { data: legacy } = await supabase
            .from('workshop_slug_history')
            .select('workshops(slug, is_published)')
            .eq('old_slug', idOrSlug)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          const w = (legacy as any)?.workshops;
          if (w?.slug && w.is_published) {
            navigate(`/workshop/${w.slug}`, { replace: true });
            return;
          }
        }
        if (wsErr || !ws) {
          setError('Workshop não encontrado ou ainda não está publicado.');
          return;
        }
        if (ws.event_id) {
          // Chave e UF via RPC (a leitura direta de events é bloqueada para anon em evento privado).
          const { data: info, error: infoErr } = await supabase.rpc('get_event_processing_info', { p_event_id: ws.event_id });
          if (infoErr) console.error('[PublicWorkshopPage] get_event_processing_info:', infoErr.message);
          const row = Array.isArray(info) ? info[0] : info;
          setEventFee({ enabled: Boolean(row?.processing_fee_enabled), uf: row?.state ?? null, sandbox: Boolean(row?.payment_sandbox), maxInstallments: Number(row?.max_installments ?? 1) || 1 });
        }
        setWorkshop(ws);

        // Stock + lote ativo
        const { data: st } = await supabase.rpc('get_workshop_stock', { p_workshop_id: ws.id });
        const stRow = Array.isArray(st) ? st[0] : st;
        if (stRow) setStock(stRow);
        await fetchProximoLote(ws.id, stRow ?? null);
      } finally {
        setLoading(false);
      }
    })();
  }, [idOrSlug]);

  // Polling de estoque a cada 30s
  useEffect(() => {
    if (!workshop?.id) return;
    const tick = async () => {
      const { data } = await supabase.rpc('get_workshop_stock', { p_workshop_id: workshop.id });
      const row = Array.isArray(data) ? data[0] : data;
      if (row) setStock(row);
      await fetchProximoLote(workshop.id, row ?? null);
    };
    const t = setInterval(tick, 30_000);
    return () => clearInterval(t);
  }, [workshop?.id]);

  // Auto-clear toast em 2.5s. PRECISA ficar antes de qualquer early-return
  // pra não violar Rules of Hooks (todo hook chamado em todo render).
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <Loader2 className="animate-spin text-brand-primary-ink" size={32} />
      </div>
    );
  }

  if (error || !workshop) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-white border border-rose-500/30 rounded-2xl p-6 text-center">
          <AlertCircle className="text-rose-700 mx-auto mb-3" size={32} />
          <p className="text-slate-900 font-bold mb-2">Workshop indisponível</p>
          <p className="text-sm text-slate-600 mb-4">{error}</p>
          <button onClick={() => navigate(-1)} className="text-xs font-black text-brand-primary-ink uppercase tracking-widest">← Voltar</button>
        </div>
      </div>
    );
  }

  const isExpired = new Date(workshop.data_inicio).getTime() < Date.now();
  const precoAtivo = stock?.active_lot_preco ?? workshop.preco_padrao;
  const precoCombo = stock?.active_lot_preco_combo ?? workshop.preco_inscritos_mostra;
  const lotEsgotado = Boolean(stock?.active_lot_esgotado || stock?.esgotado);
  const salesClosed = isSalesClosed((workshop.events as any)?.info_config);
  const podeComprar = !salesClosed && !isExpired && !lotEsgotado && precoAtivo != null;

  const restantes = stock?.active_lot_restantes ?? stock?.restantes;

  // SEO/GEO/AEO — mesmo padrão do PublicEventPage (React 19 iça <title>/<meta>/
  // <script> pro <head> nativamente). Diferente do evento, a URL canônica é
  // montada explícita a partir do slug (não `window.location.href`) — assim
  // um acesso pelo UUID legado sinaliza pro Google que o slug é a versão
  // oficial, em vez de tratar as 2 URLs como conteúdo duplicado.
  const seoCanonicalSlug = workshop.slug ?? workshop.id;
  const seoUrl = `https://app.coreohub.com/workshop/${seoCanonicalSlug}`;
  const seoImage = workshop.cover_url || workshop.professor_photo_url || 'https://app.coreohub.com/coreohub-avatar.png';
  const seoDescription = (workshop.description ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160) || `Workshop de ${workshop.name} com ${workshop.professor_name} — inscrições abertas na CoreoHub.`;
  const seoTitle = `${workshop.name} com ${workshop.professor_name} | CoreoHub`;

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'CoreoHub', item: 'https://coreohub.com' },
      ...(workshop.events?.slug
        ? [{ '@type': 'ListItem', position: 2, name: workshop.events.name, item: `https://app.coreohub.com/evento/${workshop.events.slug}` }]
        : []),
      { '@type': 'ListItem', position: workshop.events?.slug ? 3 : 2, name: workshop.name, item: seoUrl },
    ],
  };

  // EducationEvent (subtipo de Event) — mais específico que Event genérico
  // pra uma aula/workshop, mantendo os mesmos campos ricos (offers/performer)
  // que ajudam rich snippets e respostas de IA (GEO/AEO).
  const workshopJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'EducationEvent',
    name: workshop.name,
    description: seoDescription,
    image: seoImage,
    startDate: workshop.data_inicio,
    endDate: workshop.data_fim ?? workshop.data_inicio,
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: {
      '@type': 'Place',
      name: workshop.local || 'A definir',
      address: { '@type': 'PostalAddress', addressCountry: 'BR' },
    },
    performer: { '@type': 'Person', name: workshop.professor_name },
    organizer: { '@type': 'Organization', name: 'CoreoHub', url: 'https://coreohub.com' },
    ...(precoAtivo != null && !salesClosed
      ? { offers: { '@type': 'Offer', price: Number(precoAtivo), priceCurrency: 'BRL', availability: podeComprar ? 'https://schema.org/InStock' : 'https://schema.org/SoldOut', url: seoUrl } }
      : {}),
    url: seoUrl,
  };

  const handleShare = async () => {
    const url = window.location.href;
    if ((navigator as any).share) {
      try {
        await (navigator as any).share({ title: workshop?.name ?? 'Workshop', text: `Workshop com ${workshop?.professor_name ?? ''}`, url });
      } catch { /* ignore */ }
    } else {
      navigator.clipboard.writeText(url);
      setToast('Link copiado!');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-24 sm:pb-12">
      {/* Meta tags dinâmicas — React 19 nativo as iça pro <head>. */}
      <title>{seoTitle}</title>
      <meta name="description" content={seoDescription} />
      <meta property="og:title" content={`${workshop.name} com ${workshop.professor_name}`} />
      <meta property="og:description" content={seoDescription} />
      <meta property="og:image" content={seoImage} />
      <meta property="og:url" content={seoUrl} />
      <meta property="og:type" content="website" />
      <meta property="og:site_name" content="CoreoHub" />
      <meta property="og:locale" content="pt_BR" />
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={`${workshop.name} com ${workshop.professor_name}`} />
      <meta name="twitter:description" content={seoDescription} />
      <meta name="twitter:image" content={seoImage} />
      <link rel="canonical" href={seoUrl} />
      <script type="application/ld+json">{JSON.stringify(workshopJsonLd)}</script>
      <script type="application/ld+json">{JSON.stringify(breadcrumbJsonLd)}</script>

      {/* Cover — largura limitada (não full-bleed) pra não distorcer a proporção
          16:9 em telas largas; full-bleed + altura fixa cropava igual zoom. */}
      <div className="max-w-5xl mx-auto">
        <div className="relative aspect-[16/9] sm:rounded-b-3xl overflow-hidden">
          {(workshop.cover_url || workshop.professor_photo_url) ? (
            <img
              src={workshop.cover_url || workshop.professor_photo_url || ''}
              alt=""
              className="w-full h-full object-cover"
              style={{ objectPosition: workshop.cover_url
                ? `${workshop.cover_focal_x ?? 50}% ${workshop.cover_focal_y ?? 50}%`
                : `${workshop.professor_photo_focal_x ?? 50}% ${workshop.professor_photo_focal_y ?? 50}%` }}
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#ff0068] via-purple-700 to-slate-300" />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-black/10 to-slate-50" />
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 -mt-20 relative">
        <div className="flex items-center gap-4 flex-wrap mb-4">
          <button onClick={() => navigate(-1)} className="inline-flex items-center gap-2 text-xs font-black text-slate-600 uppercase tracking-widest hover:text-brand-primary-ink">
            <ArrowLeft size={14} /> Voltar
          </button>
          {workshop.events?.slug && (
            <button onClick={() => navigate(`/evento/${workshop.events!.slug}`)} className="inline-flex items-center gap-2 text-xs font-black text-slate-600 uppercase tracking-widest hover:text-brand-primary-ink">
              ← {workshop.events.name}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 mb-3 flex-wrap">
          <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest bg-[#ff0068]/20 text-brand-primary-ink px-2.5 py-1 rounded-full">
            <GraduationCap size={11} />Workshop
          </span>
          {workshop.modalidade && (
            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest bg-slate-100 text-slate-800 px-2.5 py-1 rounded-full"><Tag size={11} />{workshop.modalidade}</span>
          )}
          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest bg-slate-100 text-slate-800 px-2.5 py-1 rounded-full"><Award size={11} />{NIVEL_LABEL[workshop.nivel]}</span>
        </div>

        <h1 className="text-3xl md:text-4xl font-black tracking-tighter uppercase mb-2">{workshop.name}</h1>
        <p className="text-sm text-slate-600 mb-6">com <strong className="text-slate-900">{workshop.professor_name}</strong></p>

        {/* Card de inscrição */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 mb-6">
          <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
            <div>
              {stock?.active_lot_nome && (
                <p className="text-[10px] font-black text-brand-primary-ink uppercase tracking-widest mb-0.5">{stock.active_lot_nome}</p>
              )}
              <p className="text-3xl font-black text-slate-900">{fmtCurrency(precoAtivo)} <span className="text-sm font-bold text-slate-600 align-middle">sem hospedagem</span></p>
              {workshop.hospedagem_delta != null && precoAtivo != null && (
                <p className="text-sm font-bold text-brand-primary-ink mt-1">
                  {fmtCurrency(Number(precoAtivo) + Number(workshop.hospedagem_delta))} <span className="text-slate-600 font-medium">com hospedagem</span>
                </p>
              )}
              {precoCombo != null && precoCombo < (precoAtivo ?? 0) && (
                <p className="text-xs text-violet-700 mt-1">↓ {fmtCurrency(precoCombo)} para inscritos da mostra</p>
              )}
              {workshop.gratis_para_inscritos && (
                <p className="text-xs text-emerald-700 mt-1 font-bold">🎉 Grátis para inscritos da mostra</p>
              )}
              {proximoLote && (
                <p className="text-[10px] font-bold text-brand-primary-ink mt-1">
                  <AvisoViradaLote preco={proximoLote.preco} dataVirada={proximoLote.dataVirada} dias={proximoLote.dias} formatPreco={fmtCurrency} />
                </p>
              )}
              {/* "+ taxas" com "?" (Decreto 13.108/2026, art. 4º VI e 7º): mesma conta do checkout; o total
                  desde o primeiro contato vai no "?". Sem taxa para o comprador (produtor absorve, UF AC/RR), some. */}
              {precoAtivo != null && Number(precoAtivo) > 0 && (
                <div className="mt-1">
                  <PriceFeeNote
                    disclosure={computePriceDisclosure({
                      product: 'workshop',
                      preco: Number(precoAtivo),
                      commissionPercent: Number((workshop as any).workshop_commission_percent ?? 10),
                      feeMode: (workshop as any).workshop_fee_mode ?? 'repassar',
                      processingFeeEnabled: Boolean(workshop.event_id && eventFee.enabled),
                      payer: (workshop as any).processing_payer,
                      uf: eventFee.uf,
                      sandbox: eventFee.sandbox,
                      maxInstallments: eventFee.maxInstallments,
                    })}
                  />
                </div>
              )}
            </div>
            <button onClick={handleShare} className="p-2 rounded-lg hover:bg-slate-100 text-slate-600" title="Compartilhar">
              <Share2 size={16} />
            </button>
          </div>

          {/* Estoque restante */}
          {restantes != null && restantes <= 10 && restantes > 0 && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3 py-2 mb-3 text-[11px] font-bold text-amber-700">
              ⚡ Restam apenas {restantes} {restantes === 1 ? 'vaga' : 'vagas'}
            </div>
          )}
          {lotEsgotado && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 mb-3 text-[11px] font-bold text-rose-700">
              Esgotado
            </div>
          )}
          {isExpired && (
            <div className="rounded-xl bg-slate-500/10 border border-slate-500/30 px-3 py-2 mb-3 text-[11px] font-bold text-slate-700">
              Inscrições encerradas — workshop já começou
            </div>
          )}

          {/* No mobile, quando podeComprar, a barra fixa do rodapé já cobre o CTA —
              esconder aqui evita o botão duplicado (mesma ação 2x na tela). */}
          <button
            disabled={!podeComprar}
            onClick={() => navigate(`/checkout-workshop/${workshop.slug ?? workshop.id}${discountToken ? `?discount_token=${discountToken}` : ''}`)}
            className={`w-full items-center justify-center gap-2 rounded-xl bg-brand-primary-strong px-4 py-3 text-sm font-black uppercase tracking-widest text-white shadow-lg shadow-[#ff0068]/30 hover:bg-[#ff1a78] disabled:opacity-40 disabled:cursor-not-allowed transition ${podeComprar ? 'hidden sm:flex' : 'flex'}`}
          >
            {podeComprar ? 'Comprar agora' : salesClosed ? 'Inscrições encerradas' : lotEsgotado ? 'Esgotado' : 'Indisponível'}
          </button>
        </div>

        {/* Info: data / local / duração / capacidade */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
          <InfoBox icon={Calendar} label="Quando" value={fmtDateTime(workshop.data_inicio)} />
          {workshop.duracao_minutos && (
            <InfoBox icon={Clock} label="Duração" value={`${workshop.duracao_minutos} min`} />
          )}
          {workshop.local && (
            <InfoBox icon={MapPin} label="Onde" value={workshop.local} />
          )}
          {workshop.capacidade_max && (
            <InfoBox icon={Users} label="Capacidade" value={`${workshop.capacidade_max} alunos`} />
          )}
        </div>

        {/* Descrição */}
        {workshop.description && (
          <div className="bg-white border border-slate-200 rounded-2xl p-5 mb-6">
            <h2 className="text-xs font-black uppercase tracking-widest text-brand-primary-ink mb-3">Sobre o workshop</h2>
            <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed">{workshop.description}</p>
          </div>
        )}

        {/* PersonCard do professor */}
        {workshop.professor_is_public && (
          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <h2 className="text-xs font-black uppercase tracking-widest text-brand-primary-ink mb-4">Professor</h2>
            <div className="flex items-start gap-4">
              {workshop.professor_photo_url ? (
                <img
                  src={workshop.professor_photo_url}
                  alt={workshop.professor_name}
                  className="w-20 h-20 rounded-2xl object-cover"
                  style={{ objectPosition: `${workshop.professor_photo_focal_x ?? 50}% ${workshop.professor_photo_focal_y ?? 50}%` }}
                />
              ) : (
                <div className="w-20 h-20 rounded-2xl bg-slate-100 flex items-center justify-center">
                  <UserIcon size={32} className="text-slate-600" />
                </div>
              )}
              <div className="flex-1 min-w-0">
                <p className="text-lg font-black text-slate-900">{workshop.professor_name}</p>
                {workshop.professor_bio_short && (
                  <p className="text-sm text-slate-700 mt-1">{workshop.professor_bio_short}</p>
                )}
                {workshop.professor_bio && workshop.professor_bio !== workshop.professor_bio_short && (
                  <p className="text-xs text-slate-600 mt-2 whitespace-pre-line">{workshop.professor_bio}</p>
                )}
                <div className="flex items-center gap-3 mt-3">
                  {workshop.professor_instagram && (
                    <a
                      href={`https://instagram.com/${workshop.professor_instagram.replace(/^@/, '')}`}
                      target="_blank" rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-slate-700 hover:text-brand-primary-ink"
                    >
                      <Instagram size={12} />{workshop.professor_instagram}
                    </a>
                  )}
                  {workshop.professor_site_url && (
                    <a href={safeHttpUrl(workshop.professor_site_url)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-slate-700 hover:text-brand-primary-ink">
                      <Globe size={12} />Site
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* CTA fixo mobile */}
      {podeComprar && (
        <div className="fixed bottom-0 left-0 right-0 sm:hidden bg-white/95 backdrop-blur border-t border-slate-200 p-3 z-30">
          <button
            onClick={() => navigate(`/checkout-workshop/${workshop.slug ?? workshop.id}${discountToken ? `?discount_token=${discountToken}` : ''}`)}
            className="w-full rounded-xl bg-brand-primary-strong px-4 py-3 text-sm font-black uppercase tracking-widest text-white shadow-lg shadow-[#ff0068]/30"
          >
            Comprar · {fmtCurrency(precoAtivo)}
          </button>
        </div>
      )}

      {/* Toast efêmero (audit Tier 3: substitui alert nativo) */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 -translate-x-1/2 bottom-24 sm:bottom-8 z-50 bg-slate-900 text-white text-xs font-bold uppercase tracking-widest px-4 py-2.5 rounded-full shadow-2xl border border-slate-200"
        >
          {toast}
        </div>
      )}
    </div>
  );
};

const InfoBox: React.FC<{ icon: any; label: string; value: string }> = ({ icon: Icon, label, value }) => (
  <div className="bg-white border border-slate-200 rounded-xl p-4">
    <p className="text-[9px] font-black uppercase tracking-widest text-slate-600 mb-1 inline-flex items-center gap-1.5">
      <Icon size={10} />{label}
    </p>
    <p className="text-sm font-bold text-slate-900">{value}</p>
  </div>
);

export default PublicWorkshopPage;
