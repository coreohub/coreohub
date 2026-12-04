import PriceFeeNote from '../components/PriceFeeNote';
import SalesOpenReminder from '../components/SalesOpenReminder';
import { computePriceDisclosure } from '../utils/priceDisclosure';
import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { parseSessionCode, sessionKey, sessionSlugCandidates } from '../utils/sessionCode';
import { supabase } from '../services/supabase';
import { rememberEntryEvent, claimForCurrentSession } from '../utils/leadEntry';
import { trackViewEvent, trackBeginCheckout } from '../services/producerAnalytics';
import ProducerPixels from '../components/ProducerPixels';
import {
  Calendar, MapPin, Music, Ticket, ExternalLink,
  ChevronRight, Trophy, Clock, Star, Loader2, ArrowLeft, Youtube, Radio,
  Share2, Copy, Check, Instagram, Facebook, Globe, Mail, FileText, Download,
  GraduationCap, Video, Plus, Minus, Armchair,
} from 'lucide-react';
import { motion } from 'motion/react';
import BrandIcon from '../components/BrandIcon';
import { EventAnchorNav, HEADER_HEIGHT, type AnchorSection } from '../components/EventAnchorNav';
import { PessoasSection, type JudgePublic, type WorkshopTeacherPublic } from '../components/PessoasSection';
import { resolveAvaliadaLabel } from '../utils/formatoParticipacao';
import { priceRangeForType } from '../supabase/functions/_shared/seat-zone-pricing';
import { resolveLote, diffDias, formatDataBRComDia, todayISO, findNextWorkshopLot, type Lote } from '../utils/lotes';
import { formatPrecoBR } from '../utils/masks';
import SandboxBanner from '../components/SandboxBanner';

// Fuso do Brasil por UF (sem horário de verão desde 2019). Padrão -03:00.
const ufUtcOffset = (uf?: string | null): string => {
  const u = (uf ?? '').toUpperCase();
  if (u === 'AC') return '-05:00';
  if (['AM', 'RO', 'RR', 'MT', 'MS'].includes(u)) return '-04:00';
  return '-03:00';
};
import { isEventOver } from '../utils/eventStatus';
import { getUfRule } from '../supabase/functions/_shared/uf-rules';
import { normalizeQuantityTiers } from '../supabase/functions/_shared/workshop-checkout';
import AvisoViradaLote from '../components/AvisoViradaLote';
import MeiaEntradaInfo from '../components/MeiaEntradaInfo';
import MeiaVendasReport from '../components/MeiaVendasReport';
import SessionStatusBanner from '../components/SessionStatusBanner';
import { ticketCategory } from '../utils/meiaEntrada';
import EventInfoSection from '../components/EventInfoSection';
import { parseInfoConfig, hasInfoContent, isSalesClosed } from '../utils/eventInfo';
import { safeHttpUrl } from '../utils/safeUrl';

/** Deriva nome do lote pelo índice/posição. Lote único → null (não mostra label).
 *  Múltiplos lotes → "Lote N" para intermediários, "Último Lote" pro final. */
const nomeDoLote = (lotes: Lote[], idx: number): string | null => {
  if (lotes.length <= 1) return null;
  if (idx === lotes.length - 1) return 'Último Lote';
  return `Lote ${idx + 1}`;
};

const TikTokIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5.8 20.1a6.34 6.34 0 0 0 10.86-4.43V8.45a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1.84-.2z"/>
  </svg>
);

// lucide não tem logotipo do WhatsApp (MessageCircle é um balão genérico de mensagem).
const WhatsAppIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z"/>
  </svg>
);

// forcedSlug: usado quando a vitrine é servida na raiz "/" de um domínio
// próprio do evento (ex: festival.usualdance.com) — App.tsx resolve o
// hostname e passa o slug direto, sem depender do param de rota /evento/:id.
const PublicEventPage = ({ forcedSlug }: { forcedSlug?: string } = {}) => {
  const { idOrSlug: paramIdOrSlug } = useParams<{ idOrSlug: string }>();
  const idOrSlug = forcedSlug ?? paramIdOrSlug;
  const navigate = useNavigate();
  // No domínio de marketing (coreohub.com), App.tsx pula getSession()/
  // onAuthStateChange por completo (otimização PSI 2026-09-15) — a sessão
  // NUNCA populava nesse hostname. Qualquer PrivateRoute (ex: o Wizard de
  // inscrição) navegado via <Link> nesse domínio via redirecionava pra
  // /login, autenticava de verdade (supabase-js funciona standalone), e ao
  // voltar pro path original caía de novo no PrivateRoute com session=null
  // — loop infinito (bug real: tela piscando + "Throttling navigation to
  // prevent hanging" no console, reportado 2026-09-16). Fix: rotas privadas
  // clicadas a partir do domínio de marketing viram navegação de página
  // inteira pro app.coreohub.com, onde a sessão é rastreada normalmente.
  const isMarketingHost = typeof window !== 'undefined'
    && ['coreohub.com', 'www.coreohub.com'].includes(window.location.hostname);
  const authedUrl = (path: string) => isMarketingHost ? `https://app.coreohub.com${path}` : path;
  // Link de desconto por coreografia (?discount_token=) precisa sobreviver
  // o salto evento → detalhe do workshop → checkout.
  const [searchParams, setSearchParams] = useSearchParams();
  const discountToken = searchParams.get('discount_token');
  // Espetáculo com várias sessões: a URL pública é a do evento principal e ?sessao=
  // (slug ou id da sessão) escolhe qual sessão a vitrine mostra.
  const sessaoParam = searchParams.get('sessao');
  const selectSessao = (key: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (key) next.set('sessao', key); else next.delete('sessao');
    setSearchParams(next, { replace: true });
  };
  const [event, setEvent] = useState<any>(null);
  const [config, setConfig] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  // Troca de sessão dentro do mesmo evento: a página continua visível (sem spinner de tela cheia);
  // só a área de ingressos fica esmaecida até os dados da sessão nova chegarem.
  const [switchingSession, setSwitchingSession] = useState(false);
  const loadedForRef = React.useRef<string | null>(null);
  const [copied, setCopied] = useState(false);
  // Fase 4B — gate que adia view_event até ProducerPixels ter configurado o
  // GA4/Pixel do produtor. Sem isso, eventos disparados antes do `config`
  // não chegam no stream do produtor (gtag não replaya retroativamente).
  const [pixelsReady, setPixelsReady] = useState(false);
  // Evita disparar view_event duas vezes pro mesmo evento se o useEffect
  // re-rodar (re-render pós-setEvent + pixelsReady toggle).
  const [viewTracked, setViewTracked] = useState(false);
  // Botão de login fixo na vitrine — usuários do Usualdance relataram não
  // achar onde entrar. null = ainda checando sessão (evita flash "Entrar").
  const [isLoggedIn, setIsLoggedIn] = useState<boolean | null>(null);
  const [publicJudges, setPublicJudges] = useState<JudgePublic[]>([]);
  // Workshops Etapa 1: lista pública dos workshops do evento (publicados)
  const [publicWorkshops, setPublicWorkshops] = useState<Array<{
    id: string; slug: string | null; name: string; description: string | null; cover_url: string | null;
    cover_focal_x: number | null; cover_focal_y: number | null;
    professor_name: string; professor_bio: string | null; professor_photo_url: string | null;
    professor_photo_focal_x: number | null; professor_photo_focal_y: number | null;
    professor_instagram: string | null; professor_is_public: boolean;
    modalidade: string | null; nivel: string; data_inicio: string;
    duracao_minutos: number | null; preco_padrao: number; gratis_para_inscritos: boolean;
    display_order: number | null; is_featured: boolean; featured_badge_text: string | null;
    hospedagem_delta: number | null;
    workshop_commission_percent: number | null; workshop_fee_mode: string | null; processing_payer: string | null;
  }>>([]);
  // Lote vigente por workshop (id → {nome, preco}), pra exibir badge "1º lote"
  // + preço correto já na listagem (antes só a página de detalhe resolvia).
  const [workshopActiveLot, setWorkshopActiveLot] = useState<Record<string, {
    nome: string; preco: number;
    proximo: { preco: number; dataVirada: string; dias: number } | null;
  }>>({});
  // Passes (Day Pass/Full Pass) publicados do evento — pacote fixo de N
  // workshops, exibido em destaque ao lado dos workshops individuais.
  const [publicPasses, setPublicPasses] = useState<Array<{
    id: string; slug: string | null; name: string; description: string | null;
    preco: number; preco_inscritos_mostra: number | null;
    workshop_names: string[]; workshop_ids: string[]; esgotado: boolean;
    selection_mode: 'fixed' | 'a_la_carte';
    min_selecionaveis: number | null; max_selecionaveis: number | null;
    quantity_discount_tiers: Array<{ min: number; percent: number }> | null;
    pass_commission_percent: number | null; pass_fee_mode: string | null; processing_payer: string | null;
  }>>([]);
  // Tier 2: estoque por tipo de ingresso (mapa idx → { sold, remaining, sold_out })
  const [stockByType, setStockByType] = useState<Record<string, { sold: number; remaining: number | null; sold_out: boolean }>>({});
  // Gêneros + modalidades estruturados (event_styles). Renderizado em seção
  // própria na vitrine pra inscrito ver de cara o leque técnico do festival.
  const [publicGenres, setPublicGenres] = useState<Array<{ name: string; sub_types: Array<{ name: string }> }>>([]);
  // Carrinho multi-tipo de ingressos: mapa realIdx(string) → quantidade.
  // React state local (não localStorage) — sessão zera ao sair, padrão Sympla.
  const [cart, setCart] = useState<Record<string, number>>({});
  // Sessões do mesmo espetáculo (eventos irmãos ligados por session_group_id).
  // Só aparece quando há 2+ sessões públicas; cada uma tem URL própria.
  const [eventSessions, setEventSessions] = useState<Array<{
    id: string; slug: string | null; name: string; start_date: string | null; event_time: string | null; is_current: boolean; session_label?: string | null;
  }>>([]);
  // Várias sessões e nenhuma escolhida (sem ?sessao=): os ingressos ficam bloqueados até o comprador escolher.
  const needsSessionChoice = eventSessions.length > 1 && !sessaoParam && !forcedSlug;
  // Depois de escolher, rola até os ingressos quando a sessão terminar de carregar.
  const scrollToTicketsRef = React.useRef(false);
  const pickSession = (s: { id: string; slug: string | null; start_date: string | null; event_time: string | null }) => {
    const principalSlug = eventSessions.find(x => x.id === event?.session_group_id)?.slug ?? idOrSlug ?? null;
    scrollToTicketsRef.current = true;
    selectSessao(sessionKey(principalSlug, s));
  };
  useEffect(() => {
    if (!scrollToTicketsRef.current || loading || !event) return;
    scrollToTicketsRef.current = false;
    const t = setTimeout(() => {
      const el = document.getElementById('ingressos');
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - HEADER_HEIGHT - 8, behavior: 'smooth' });
    }, 150);
    return () => clearTimeout(t);
  }, [loading, event?.id]);
  // Página pública do produtor — preenche o espaço vazio da coluna da foto
  // no hero (abaixo dos ícones de rede social) só quando o produtor ativou
  // a própria página em /profile. null = não tem página pública ativa.
  const [publicProducer, setPublicProducer] = useState<{
    full_name: string; avatar_url: string | null; bio: string | null; public_slug: string;
  } | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setIsLoggedIn(!!data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setIsLoggedIn(!!session);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!idOrSlug) return;

    let cancelled = false;
    const fetchData = async () => {
      if (loadedForRef.current === idOrSlug) setSwitchingSession(true);
      else setLoading(true);
      setCart({});
      try {
        // UUID v4 tem 36 chars com hifens — se nao for UUID, trata como slug
        const isUuidKey = (k: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k);
        // Com ?sessao=, carrega o evento da sessão escolhida; a URL continua a do principal.
        let loadKey = sessaoParam ?? idOrSlug;
        // ?sessao=<chave>: acha a sessão do grupo do link principal. A chave é o slug da sessão sem o
        // prefixo do principal (sessao-2); o código antigo AAAA-MM-DD-HHMM também é aceito.
        if (sessaoParam) {
          const { data: pr } = await supabase.from('events').select('id, slug, session_group_id')
            .eq(isUuidKey(idOrSlug) ? 'id' : 'slug', idOrSlug).maybeSingle();
          const gid = pr?.session_group_id ?? null;
          const parsedCode = parseSessionCode(sessaoParam);
          let sibQuery = gid
            ? supabase.from('events').select('id').eq('session_group_id', gid).eq('is_public', true)
            : null;
          if (sibQuery) {
            sibQuery = parsedCode
              ? sibQuery.eq('start_date', parsedCode.date).eq('event_time', parsedCode.time)
              : sibQuery.in('slug', sessionSlugCandidates(pr?.slug, sessaoParam));
          }
          const { data: sib } = sibQuery ? await sibQuery.limit(1).maybeSingle() : { data: null };
          if (!sib?.id) {
            const next = new URLSearchParams(searchParams);
            next.delete('sessao');
            setSearchParams(next, { replace: true });
            return;
          }
          loadKey = sib.id;
        }
        const isUuid = isUuidKey(loadKey);
        const filterCol = isUuid ? 'id' : 'slug';

        // Select explícito — evita vazar commission_percent/fee_mode/is_demo/
        // created_by/etc pra anon que carrega a vitrine pública. Listar
        // explicitamente também documenta o que a vitrine consome.
        // NOTAS (colunas DECLARADAS em types.ts mas SEM migration no DB —
        // incluí-las aqui retorna PGRST204 e a query inteira cai pra null):
        //   - registration_start_date / registration_end_date (janela de inscrição)
        //   - slots_limit (vagas)
        // Reativar quando as migrations forem criadas.
        const { data: eventData, error: eventError } = await supabase
          .from('events')
          .select(`
            id, slug, name, description, cover_url, cover_focal_x, cover_focal_y, created_by, session_group_id,
            location, city, state,
            start_date, end_date, event_time,
            instagram_event, facebook_event, tiktok_event, youtube_event, whatsapp_event, website_event, email_event,
            regulation_pdf_url, documentos_extras, destaque_link_url, destaque_link_label, info_config,
            programacao_config, ingressos_config, formacoes_config, patrocinadores_config,
            politica_ingressos, audience_sales_enabled, billing_plan, seat_map_enabled, seat_zones,
            sessao_status, sessao_motivo, sessao_data_original, sessao_hora_original,
            audience_max_per_purchase, audience_max_per_cpf, audience_fee_mode, audience_commission_percent, payment_sandbox,
            processing_fee_enabled, audience_processing_payer, max_installments,
            producer_ga4_id, producer_meta_pixel_id, audience_sales_opens_at
          `)
          .eq(filterCol, loadKey)
          .maybeSingle();

        // Lição 2026-07-08: `data` vem null tanto quando a row não existe
        // quanto quando o select falha (ex.: coluna sem migration aplicada
        // em prod — PGRST204). Sem logar o error, os dois casos ficam
        // indistinguíveis de "Evento não encontrado" e o debug vira
        // adivinhação. Loga sempre que error existir, mesmo seguindo pro
        // mesmo fallback de UX.
        if (eventError) {
          console.error('[PublicEventPage] erro ao buscar evento (idOrSlug=' + loadKey + '):', eventError);
        }

        // ?sessao= inválido (sessão apagada, slug errado): volta pro link principal puro.
        if (!eventData && sessaoParam) {
          const next = new URLSearchParams(searchParams);
          next.delete('sessao');
          setSearchParams(next, { replace: true });
          return;
        }

        if (!eventData) {
          // Slug não encontrado em events. Tenta no histórico — pode ser slug
          // antigo de um evento que foi renomeado. Se achar, redireciona pro
          // slug atual mantendo URL bonita (Fase 2 — Slug Hardening).
          if (!isUuid) {
            const { data: legacy } = await supabase
              .from('event_slug_history')
              .select('event_id, events(slug)')
              .eq('old_slug', loadKey)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle();
            const newSlug = (legacy as any)?.events?.slug;
            if (newSlug) {
              navigate(`/evento/${newSlug}`, { replace: true });
              return;
            }
          }
          setEvent(null);
          return;
        }

        // Espetáculo com sessões: o link público é o do evento principal (âncora do grupo,
        // id = session_group_id). Entrou pelo slug de uma sessão irmã → redireciona pro
        // principal com ?sessao=. Domínio próprio (forcedSlug) fica de fora.
        if (!forcedSlug && eventData.session_group_id) {
          if (!sessaoParam && eventData.id !== eventData.session_group_id) {
            const { data: anchor } = await supabase
              .from('events')
              .select('slug')
              .eq('id', eventData.session_group_id)
              .eq('is_public', true)
              .maybeSingle();
            if (anchor?.slug) {
              const next = new URLSearchParams(searchParams);
              next.set('sessao', sessionKey(anchor.slug, eventData));
              navigate(`/evento/${anchor.slug}?${next.toString()}`, { replace: true });
              return;
            }
          }
          // ?sessao= só vale se a sessão pertence ao mesmo grupo do link principal.
          if (sessaoParam) {
            const { data: principal } = await supabase
              .from('events')
              .select('id, session_group_id')
              .eq(isUuidKey(idOrSlug) ? 'id' : 'slug', idOrSlug)
              .maybeSingle();
            if (!principal || (principal.session_group_id ?? principal.id) !== eventData.session_group_id) {
              const next = new URLSearchParams(searchParams);
              next.delete('sessao');
              setSearchParams(next, { replace: true });
              return;
            }
          }
        } else if (sessaoParam) {
          // Evento sem grupo de sessões: ?sessao= não faz sentido, ignora.
          const next = new URLSearchParams(searchParams);
          next.delete('sessao');
          setSearchParams(next, { replace: true });
          return;
        }

        // Busca configuracoes do evento especifico (id=event_id da multi-tenant);
        // fallback pra legacy id='1' apenas se nao houver row do evento.
        const { data: cfgEvent } = await supabase
          .from('configuracoes')
          .select('*')
          .eq('id', eventData.id)
          .maybeSingle();
        const cfg = cfgEvent ?? await supabase
          .from('configuracoes')
          .select('*')
          .eq('id', '1')
          .maybeSingle()
          .then(r => r.data);

        if (cancelled) return;
        setEvent(eventData);
        rememberEntryEvent(eventData?.id);
        void claimForCurrentSession();
        setConfig(cfg);
        // Best-effort: página pública do produtor é opt-in, maioria dos
        // eventos não tem (RPC devolve vazio) — não bloqueia nem falha o
        // resto do carregamento da vitrine.
        if (eventData.created_by) {
          supabase.rpc('get_public_producer', { p_id: eventData.created_by }).maybeSingle()
            .then(
              ({ data }) => { if (data) setPublicProducer(data as any); },
              () => {},
            );
        }
        // view_event é disparado num useEffect separado que aguarda
        // pixelsReady (ver abaixo) — não dispara aqui.

        // Outras sessões do mesmo espetáculo (best-effort, não bloqueia a vitrine).
        supabase.rpc('get_event_sessions_public', { p_event_id: eventData.id }).then(
          ({ data, error }) => {
            if (error) console.error('[PublicEventPage] erro ao buscar sessões:', error);
            const list = Array.isArray(data) ? (data as any[]) : [];
            setEventSessions(list);
            // Sem ?sessao=: nenhuma sessão vem marcada — o comprador escolhe antes de ver os ingressos.
          },
          () => setEventSessions([]),
        );

        // Etapa 1.5: jurados públicos via RPC security-definer
        // (retorna só campos seguros — sem PIN, sem token)
        const { data: judgesData } = await supabase.rpc('get_public_judges_for_event', {
          p_event_id: eventData.id,
        });
        if (cancelled) return;
        if (Array.isArray(judgesData)) {
          setPublicJudges(judgesData as JudgePublic[]);
        }

        // Gêneros + modalidades estruturados desse evento (event_styles ativas).
        // RLS permite SELECT pra anon — leitura pública. Mostra na vitrine
        // o leque técnico do festival sem precisar abrir a inscrição.
        const { data: stylesData } = await supabase
          .from('event_styles')
          .select('name, sub_types')
          .eq('event_id', eventData.id)
          .eq('is_active', true)
          .order('name');
        if (Array.isArray(stylesData)) {
          setPublicGenres(stylesData.map((g: any) => ({
            name: g.name,
            sub_types: Array.isArray(g.sub_types)
              ? g.sub_types
                  .map((s: any) => ({ name: typeof s === 'string' ? s : (s?.name ?? '') }))
                  .filter((s: { name: string }) => s.name)
              : [],
          })));
        }

        // Workshops Etapa 1: lista pública dos workshops do festival.
        // RLS já filtra is_published=true pra anon. Carrega só campos exibidos.
        const { data: wsData } = await supabase
          .from('workshops')
          .select('id, slug, name, description, cover_url, cover_focal_x, cover_focal_y, professor_name, professor_bio, professor_photo_url, professor_photo_focal_x, professor_photo_focal_y, professor_instagram, professor_is_public, modalidade, nivel, data_inicio, duracao_minutos, preco_padrao, gratis_para_inscritos, display_order, is_featured, featured_badge_text, hospedagem_delta, workshop_commission_percent, workshop_fee_mode, processing_payer')
          .eq('event_id', eventData.id)
          .eq('is_published', true)
          .order('data_inicio', { ascending: true });
        if (cancelled) return;
        if (Array.isArray(wsData)) {
          // Destaque primeiro, depois ordem manual (display_order, nulls por
          // último), com data_inicio como desempate final — produtor com
          // camp/passes em vez de aula avulsa quer controlar a ordem na mão
          // (ex: Vicenza Experience sempre primeiro, mesmo criado por último).
          const sorted = [...wsData].sort((a: any, b: any) => {
            if (a.is_featured !== b.is_featured) return a.is_featured ? -1 : 1;
            const ao = a.display_order, bo = b.display_order;
            if (ao != null && bo != null && ao !== bo) return ao - bo;
            if (ao != null && bo == null) return -1;
            if (ao == null && bo != null) return 1;
            return new Date(a.data_inicio).getTime() - new Date(b.data_inicio).getTime();
          });
          setPublicWorkshops(sorted as any);

          // Lote vigente por workshop — via RPC get_workshop_stock, fonte
          // única de verdade (considera esgotamento por quantidade além de
          // data). Resolução client-side (resolveActiveWorkshopLot) ficou
          // desalinhada assim que um lote esgota por quantidade — achado
          // real 2026-09-13, ver migration 20260913b. workshop_lots ainda é
          // buscado em batch só pra resolver o "próximo lote" (aviso de
          // virada), que segue sendo cosmético e não crítico de preço.
          if (wsData.length > 0) {
            const [{ data: lotsData }, stockResults] = await Promise.all([
              supabase
                .from('workshop_lots')
                .select('id, workshop_id, ordem, nome, preco, data_inicio, data_fim, is_active')
                .in('workshop_id', wsData.map((w: any) => w.id))
                .eq('is_active', true),
              Promise.all(wsData.map((w: any) => supabase.rpc('get_workshop_stock', { p_workshop_id: w.id }))),
            ]);
            if (cancelled) return;
            const today = todayISO();
            const byWorkshop: Record<string, {
              nome: string; preco: number;
              proximo: { preco: number; dataVirada: string; dias: number } | null;
            }> = {};
            (wsData as any[]).forEach((ws, idx) => {
              const row = stockResults[idx]?.data;
              const stRow = Array.isArray(row) ? row[0] : row;
              if (!stRow?.active_lot_id) return;
              const todosOsLotes = (lotsData ?? []).filter((l: any) => l.workshop_id === ws.id);
              const ativo = todosOsLotes.find((l: any) => l.id === stRow.active_lot_id);
              const proximoLote = ativo ? findNextWorkshopLot(todosOsLotes as any[], ativo) : null;
              const proximo = proximoLote
                ? {
                    preco: Number(proximoLote.preco),
                    dataVirada: String(proximoLote.data_inicio).slice(0, 10),
                    dias: diffDias(today, String(proximoLote.data_inicio).slice(0, 10)),
                  }
                : null;
              byWorkshop[ws.id] = { nome: stRow.active_lot_nome, preco: Number(stRow.active_lot_preco), proximo };
            });
            setWorkshopActiveLot(byWorkshop);
          }

          // Passes publicados do evento — pacote fixo, exibido em destaque.
          const { data: passesData, error: passesErr } = await supabase
            .from('workshop_passes')
            .select('id, slug, name, description, preco, preco_inscritos_mostra, selection_mode, min_selecionaveis, max_selecionaveis, quantity_discount_tiers, pass_commission_percent, pass_fee_mode, processing_payer')
            .eq('event_id', eventData.id)
            .eq('is_published', true);
          // Coluna ausente no schema (migration não aplicada) volta como erro, não como lista vazia.
          if (cancelled) return;
          if (passesErr) console.error('[PublicEventPage] workshop_passes:', passesErr.message);
          if (Array.isArray(passesData) && passesData.length > 0) {
            const { data: itemsData } = await supabase
              .from('workshop_pass_items')
              .select('pass_id, workshop_id, workshops(name)')
              .in('pass_id', passesData.map((p: any) => p.id));
            const namesByPass: Record<string, string[]> = {};
            const idsByPass: Record<string, string[]> = {};
            (itemsData ?? []).forEach((it: any) => {
              (namesByPass[it.pass_id] ??= []).push(it.workshops?.name ?? '');
              (idsByPass[it.pass_id] ??= []).push(it.workshop_id);
            });
            const withStock = await Promise.all(passesData.map(async (p: any) => {
              const { data: stockRow } = await supabase.rpc('get_workshop_pass_stock', { p_pass_id: p.id });
              const row = Array.isArray(stockRow) ? stockRow[0] : stockRow;
              return {
                ...p,
                workshop_names: namesByPass[p.id] ?? [],
                workshop_ids: idsByPass[p.id] ?? [],
                esgotado: Boolean(row?.esgotado),
              };
            }));
            setPublicPasses(withStock);
          }
        }

        // Tier 2: estoque por tipo (só faz sentido pro fluxo INTERNO com sales)
        if (eventData.audience_sales_enabled && Array.isArray(eventData.ingressos_config)) {
          const types = eventData.ingressos_config
            .map((t: any, idx: number) => ({ id: String(idx), total: t.quantidade_total ?? null }))
            .filter((t: { total: number | null }) => t.total != null);
          if (types.length > 0) {
            const { data: stockRows } = await supabase.rpc('get_audience_stock', {
              p_event_id: eventData.id,
              p_types: types,
            });
            if (cancelled) return;
            if (Array.isArray(stockRows)) {
              const map: Record<string, { sold: number; remaining: number | null; sold_out: boolean }> = {};
              for (const r of stockRows as Array<{ ticket_type_id: string; sold: number; remaining: number | null; sold_out: boolean }>) {
                map[String(r.ticket_type_id)] = { sold: r.sold, remaining: r.remaining, sold_out: r.sold_out };
              }
              setStockByType(map);
            }
          }
        }
      } catch (err) {
        console.error('Erro ao carregar evento:', err);
      } finally {
        if (!cancelled) {
          loadedForRef.current = idOrSlug;
          setLoading(false);
          setSwitchingSession(false);
        }
      }
    };

    fetchData();
    return () => { cancelled = true; };
    // searchParams fica de fora de propósito: só a troca de ?sessao= recarrega a vitrine.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idOrSlug, sessaoParam]);

  // Fase 4B — view_event dispara só APÓS event carregado E ProducerPixels
  // ter chamado onReady. Garante que o GA4/Pixel do produtor recebem o
  // primeiro evento (gtag/fbq não replaya eventos pra streams configurados
  // depois). `viewTracked` evita duplicar se event/pixelsReady mudarem.
  // Também marca sessionStorage pra que o InscricaoWizard saiba que a
  // vitrine já trackeou (evita view_event duplicado se inscrito clica
  // "Inscreva-se" → wizard → ambos disparariam o mesmo evento).
  // CRÍTICO: este useEffect TEM QUE ficar antes dos early-returns abaixo
  // (`if (loading) return ...`, `if (!event) return ...`). Caso contrário,
  // o número de hooks chamados varia entre renders e React explode com
  // "Rendered more hooks than during the previous render" (error #310),
  // resultando em tela em branco no boot.
  useEffect(() => {
    if (!event || !pixelsReady || viewTracked) return;
    const eventId = String((event as any).id);
    trackViewEvent(
      {
        event_slug: (event as any).slug ?? eventId,
        event_name: (event as any).name ?? 'Festival',
      },
      {
        ga4:   (event as any).producer_ga4_id,
        pixel: (event as any).producer_meta_pixel_id,
      },
    );
    try { sessionStorage.setItem('coreohub_viewed_' + eventId, String(Date.now())); }
    catch { /* sessionStorage indisponível — segue sem flag */ }

    // Bloco 2 (2026-05-28): incrementa events.view_count pro topo do funil
    // de conversão do produtor. Dedup client-side via localStorage TTL 30min
    // (mesma janela do GA4 "session"). Cookies cross-origin entre coreohub.com
    // e supabase.co não funcionam — por isso dedup é local.
    try {
      const VIEW_TTL_MS = 30 * 60 * 1000;
      const viewKey = 'cohub_view_' + eventId;
      const lastView = Number(localStorage.getItem(viewKey) ?? 0);
      const now = Date.now();
      if (now - lastView > VIEW_TTL_MS) {
        localStorage.setItem(viewKey, String(now));
        const url = (import.meta as any).env?.VITE_SUPABASE_URL as string;
        if (url) {
          // Best-effort fire-and-forget — não bloqueia render.
          fetch(`${url}/functions/v1/track-event-view`, {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ event_id: eventId }),
            keepalive: true,
          }).catch(() => { /* offline / blocked — ignora */ });
        }
      }
    } catch { /* localStorage off — segue sem contagem */ }

    setViewTracked(true);
  }, [event, pixelsReady, viewTracked]);

  const handleShareCopy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignora */
    }
  };

  const handleShareWhatsapp = () => {
    if (!event) return;
    const text = encodeURIComponent(`Confira o ${event.name}: ${window.location.href}`);
    window.open(`https://wa.me/?text=${text}`, '_blank', 'noopener');
  };

  // "Produzido por" — só avatar+nome, SEM bio (verificado contra 2 páginas
  // reais da Luma, luma.com/h5f7kvbm e luma.com/dd25sp: a seção "Hosted By"
  // do evento mostra só nome/foto/ícones de contato, nunca a bio — bio fica
  // exclusiva da página do organizador, que é pra onde este bloco linka).
  // Renderizado 2x com visibilidade oposta por breakpoint
  // (não com CSS Grid auto-placement puro): no desktop precisa ficar colado
  // nos ícones de rede social, DENTRO da coluna da foto — colocá-lo como
  // irmão do grid deixava a altura da linha 1 (puxada pela coluna de info,
  // bem mais alta) empurrar o bloco pra baixo, sobrando um vão vazio embaixo
  // da foto (achado real, 2026-08-20). No mobile precisa ficar depois do
  // título/data/CTA (mesma regra da seção "Siga o evento" abaixo), então
  // não dá pra reusar a mesma instância nas 2 posições — mesmo padrão de
  // "2 cópias, visibilidade oposta por breakpoint" já usado pros ícones de
  // rede social compactos vs. a seção "Siga o evento" completa.
  const renderProducerBadge = (wrapperClassName: string) => publicProducer && (
    <Link to={`/produtor/${publicProducer.public_slug}`} className={wrapperClassName}>
      <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#ff0068] to-[#d4005a] flex items-center justify-center text-white font-black text-sm overflow-hidden shrink-0">
        {publicProducer.avatar_url
          ? <img src={publicProducer.avatar_url} alt={publicProducer.full_name} className="w-full h-full object-cover" />
          : publicProducer.full_name?.[0]?.toUpperCase()}
      </div>
      <div className="min-w-0">
        <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Produzido por</p>
        <p className="text-sm font-black text-slate-900 group-hover:text-brand-primary-ink transition-colors truncate">
          {publicProducer.full_name}
        </p>
      </div>
    </Link>
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <Loader2 className="text-brand-primary-ink animate-spin" size={48} />
      </div>
    );
  }

  if (!event) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col items-center justify-center gap-6 p-8">
        <Trophy size={64} className="text-slate-700" />
        <h1 className="text-3xl font-black uppercase tracking-tighter">Evento não encontrado</h1>
        <button onClick={() => navigate('/festivais')} className="flex items-center gap-2 text-brand-primary-ink font-black uppercase text-sm">
          <ArrowLeft size={16} /> Ver outros festivais
        </button>
      </div>
    );
  }

  // Evento já encerrado (dia inteiro, end_date/start_date 23:59:59) trava
  // TODAS as compras da vitrine — inscrição, ingresso e workshop/pass.
  const eventOver = isEventOver(event);
  const salesClosed = isSalesClosed(event.info_config);

  // Evento tem inscrição competitiva (mostra) configurada? Camps/workshops
  // puros (ex: colônia de férias) não têm formações — sem isso, badge/CTA
  // de "Inscrições"/"Resultados" apareciam mesmo sem nenhuma modalidade
  // pra inscrever, apontando pro Wizard vazio.
  // Plano Espetáculo (bilheteria de estúdio): sem competição — nunca mostra
  // premiação/jurados/inscrições/workshops, mesmo que sobre dado de festival
  // gravado por padrão em configuracoes.
  const isEspetaculo = (event as any).billing_plan === 'espetaculo';
  const hasFormacoes = !isEspetaculo && Array.isArray(event.formacoes_config) && event.formacoes_config.length > 0;
  // Aulas já agrupadas num pacote "Aluno escolhe" (à la carte) somem da grade
  // solta de workshops — senão a mesma aula aparece 2x na vitrine (card do
  // pacote + card individual), poluindo a página. Pedido real: Lorrayne,
  // Vicenza Dance Camp 2027, 2026-09-14.
  const workshopIdsInALaCartePasses = new Set(
    publicPasses.filter(p => p.selection_mode === 'a_la_carte').flatMap(p => p.workshop_ids)
  );

  // Prazo real de inscrição vem de configuracoes.prazo_inscricao (campo que o
  // produtor preenche em Configurações → Geral). `event.registration_start_date`/
  // `registration_end_date` são colunas declaradas em types.ts mas nunca
  // migradas no banco — não usar (ficavam sempre undefined, então o botão
  // nunca desabilitava de fato).
  const isRegistrationOpen = (() => {
    if (!hasFormacoes) return false;
    if (eventOver || salesClosed) return false;
    const prazo = config?.prazo_inscricao;
    if (!prazo) return true;
    const deadline = new Date((prazo.includes('T') ? prazo : prazo + 'T23:59:59'));
    return Date.now() <= deadline.getTime();
  })();

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return '—';
    // Parse com T12:00:00 evita shift UTC midnight → dia anterior em BRT.
    const iso = dateStr.includes('T') ? dateStr : dateStr + 'T12:00:00';
    const d = new Date(iso);
    const wd = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' }).format(d).replace('.', '');
    const cap = wd.charAt(0).toUpperCase() + wd.slice(1);
    const date = d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
    return `${cap}, ${date}`;
  };

  // Range inteligente: evita duplicar mês/ano quando aplicável.
  // Mesmo dia: "Sáb, 03 de junho de 2026"
  // Mesmo mês: "Sáb 03 — Seg 05 de junho de 2026"
  // Atravessa mês: "Sex, 30 de maio — Seg, 02 de junho de 2026"
  const formatEventRange = (start?: string, end?: string) => {
    if (!start) return null;
    if (!end || end === start) return formatDate(start);
    const d1 = new Date((start.includes('T') ? start : start + 'T12:00:00'));
    const d2 = new Date((end.includes('T') ? end : end + 'T12:00:00'));
    const sameMonth = d1.getMonth() === d2.getMonth() && d1.getFullYear() === d2.getFullYear();
    const wd = (d: Date) => {
      const w = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' }).format(d).replace('.', '');
      return w.charAt(0).toUpperCase() + w.slice(1);
    };
    if (sameMonth) {
      const startShort = `${wd(d1)} ${String(d1.getDate()).padStart(2, '0')}`;
      return `${startShort} — ${formatDate(end)}`;
    }
    return `${formatDate(start)} — ${formatDate(end)}`;
  };

  // Formato curto com dia da semana: "Sáb, 16/06/2026"
  const formatDeadline = (dateStr?: string) => {
    if (!dateStr) return null;
    const iso = dateStr.includes('T') ? dateStr : dateStr + 'T12:00:00';
    const d = new Date(iso);
    const wd = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' }).format(d).replace('.', '');
    const cap = wd.charAt(0).toUpperCase() + wd.slice(1);
    const date = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
    return `${cap}, ${date}`;
  };

  // Prefere slug nas URLs públicas pra link bonito compartilhável (Fase 1 — Padronização).
  // UUID como fallback se slug não existir.
  const slugOrId = event.slug ?? event.id;

  // Carrinho multi-tipo: limite total por compra (respeita config do evento) +
  // totais de quantidade/valor pra sticky bar. Valor é o de face (preview);
  // taxa/cupom só aparecem no checkout (padrão Sympla mostra face value).
  const maxPurchase = Math.max(1, Math.min(
    Number(event.audience_max_per_purchase ?? 6),
    Number(event.audience_max_per_cpf ?? 6),
  ));
  const cartTotalQty = Object.values(cart).reduce((s, n) => s + n, 0);
  const cartTotalBRL = Object.entries(cart).reduce((sum, [k, q]) => {
    const t = Array.isArray(event.ingressos_config) ? event.ingressos_config[Number(k)] : null;
    if (!t) return sum;
    const r = resolveLote(Array.isArray(t.lotes) ? t.lotes : null, todayISO());
    const p = r ? Number(r.lote.preco ?? 0) : Number(t.preco ?? 0);
    return sum + p * q;
  }, 0);
  const setTypeQty = (idx: number, qty: number) => {
    setCart(c => {
      const next = { ...c };
      if (qty <= 0) delete next[String(idx)];
      else next[String(idx)] = qty;
      return next;
    });
  };
  const localCidadeUf = [event.city, event.state].filter(Boolean).join(' / ');
  // Local específico (ex: "Concha Acústica Prof. Geraldo") + cidade pra contexto.
  // Botão "Ver no Google Maps" usa URL oficial sem API key (zero custo, mobile abre
  // app nativo). Padrão Sympla/Doity. Boas práticas em [[asaas-em-producao-shipado]].
  const mapsQuery = encodeURIComponent(
    [event.location, event.city, event.state].filter(Boolean).join(', ')
  );
  const mapsUrl = mapsQuery ? `https://www.google.com/maps/search/?api=1&query=${mapsQuery}` : null;

  // Normaliza links de redes — algumas pessoas digitam so o handle
  const normalizeUrl = (raw?: string, prefix = '') => {
    if (!raw) return null;
    if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
    return `${prefix}${raw.replace(/^@/, '')}`;
  };

  const social = {
    instagram: normalizeUrl(event.instagram_event, 'https://instagram.com/'),
    facebook:  normalizeUrl(event.facebook_event,  'https://facebook.com/'),
    tiktok:    normalizeUrl(event.tiktok_event,    'https://tiktok.com/@'),
    youtube:   normalizeUrl(event.youtube_event,   'https://youtube.com/@'),
    website:   normalizeUrl(event.website_event,   'https://'),
    whatsapp:  event.whatsapp_event
      ? `https://wa.me/${event.whatsapp_event.replace(/\D/g, '')}`
      : null,
    email:     event.email_event ? `mailto:${event.email_event}` : null,
  };

  const hasSocial = Object.values(social).some(Boolean);

  // Prêmios habilitados (vêm de configuracoes.premios_especiais como array de SpecialAward)
  const enabledAwards: any[] = !isEspetaculo && Array.isArray(config?.premios_especiais)
    ? config.premios_especiais.filter((a: any) => a?.enabled)
    : [];

  // Meta tags dinâmicas pra SEO (Fase 3 — React 19 nativo).
  // Estes elementos no JSX são içados pro <head> automaticamente pelo React 19.
  // Funciona pra Googlebot (executa JS no indexing). Bots de preview do WhatsApp/
  // Telegram/Insta NÃO executam JS — preview neles continua genérico até Subfase 3.2
  // (prerender server-side via Vercel Edge Middleware).
  const seoStatusLabel = event.sessao_status === 'cancelada'
    ? 'Sessão cancelada'
    : event.sessao_status === 'adiada'
    ? 'Sessão adiada'
    : isEspetaculo
    ? (eventOver ? 'Evento encerrado' : (event as any).audience_sales_enabled ? 'Ingressos à venda' : 'Evento confirmado')
    : isRegistrationOpen
    ? 'Inscrições abertas'
    : eventOver
      ? 'Confira o resultado'
      : 'Inscrições encerradas';
  const seoDescription = (event.description ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160) || `${seoStatusLabel} — ${event.name}, festival de dança na CoreoHub.`;
  const seoImage = event.cover_url || 'https://app.coreohub.com/coreohub-avatar.png';
  // Canonical = link do evento principal; sessões que não são a principal levam ?sessao=. Sem utm e
  // outros parâmetros (antes era window.location.href inteiro).
  const seoUrl = typeof window !== 'undefined'
    ? `${window.location.origin}${window.location.pathname}${sessaoParam ? `?sessao=${encodeURIComponent(sessaoParam)}` : ''}`
    : `https://app.coreohub.com/evento/${event.slug ?? event.id}`;
  // Sessão de um espetáculo: dia e horário no título e na prévia (cada URL é um Event só).
  const seoSession = event.session_group_id && event.start_date && event.event_time
    ? `${String(event.start_date).slice(8, 10)}/${String(event.start_date).slice(5, 7)}/${String(event.start_date).slice(0, 4)} às ${String(event.event_time).slice(0, 5)}`
    : null;
  const seoOgTitle = seoSession ? `${event.name} — ${seoSession}` : event.name;
  const seoTitle = `${seoOgTitle} — ${seoStatusLabel} | CoreoHub`;

  // Schema.org BreadcrumbList — sinaliza hierarquia "Festivais › Usualdance"
  // pro Google montar rich snippet de navegação nos resultados. URL canônica
  // do detalhe continua /evento/<slug> (não muda) — breadcrumb só DESCREVE
  // a hierarquia conceitual: Home → Festivais → este evento.
  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'CoreoHub',
        item: 'https://coreohub.com',
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Festivais',
        item: 'https://app.coreohub.com/festivais',
      },
      {
        '@type': 'ListItem',
        position: 3,
        name: event.name,
        item: seoUrl,
      },
    ],
  };

  // Offers do JSON-LD: um por tipo de ingresso vendável (preço vigente, com URL do checkout).
  const jsonLdOffers = (event.audience_sales_enabled && Array.isArray(event.ingressos_config)
    ? (event.ingressos_config as any[]).map((t: any, idx: number) => ({ t, idx })).filter(({ t }) => t.nome)
    : []
  ).map(({ t, idx }) => {
    const r = resolveLote(Array.isArray(t.lotes) ? t.lotes : null, todayISO());
    const price = r ? Number(r.lote.preco ?? 0) : Number(t.preco ?? 0);
    return {
      '@type': 'Offer',
      name: t.nome,
      price: price.toFixed(2),
      priceCurrency: 'BRL',
      availability: 'https://schema.org/InStock',
      url: `https://app.coreohub.com/checkout-ingresso/${event.slug ?? event.id}/${idx}`,
    };
  }).filter(o => Number(o.price) > 0);

  // Offers de workshops/passes — paridade com api/og.ts (achado auditoria SEO
  // 2026-09-28: bot via api/og.ts já listava workshops no JSON-LD, a página
  // React não). Sem checkout dedicado por workshop no JSON-LD, aponta pra URL
  // do próprio evento (mesmo padrão de api/og.ts).
  const workshopJsonLdOffers = publicWorkshops
    .filter(w => w.preco_padrao != null || w.gratis_para_inscritos)
    .map(w => ({
      '@type': 'Offer',
      name: w.name,
      price: w.gratis_para_inscritos ? '0' : String(w.preco_padrao ?? '0'),
      priceCurrency: 'BRL',
      availability: 'https://schema.org/InStock',
      url: seoUrl,
    }));
  const allJsonLdOffers = salesClosed ? [] : [...jsonLdOffers, ...workshopJsonLdOffers];

  // Schema.org Event pra rich snippets do Google (data, local, organizador).
  const eventJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: event.name,
    description: seoDescription,
    image: [seoImage],
    // startDate com hora e fuso (Google Events): sem hora cai só na data.
    startDate: event.start_date && event.event_time && /^\d{1,2}:\d{2}/.test(event.event_time)
      ? `${event.start_date}T${event.event_time.slice(0, 5).padStart(5, '0')}:00${ufUtcOffset(event.state)}`
      : event.start_date,
    endDate: event.end_date ?? event.start_date,
    eventStatus: event.sessao_status === 'cancelada'
      ? 'https://schema.org/EventCancelled'
      : event.sessao_status === 'adiada' ? 'https://schema.org/EventRescheduled' : 'https://schema.org/EventScheduled',
    ...(event.sessao_status === 'adiada' && event.sessao_data_original ? { previousStartDate: event.sessao_data_original } : {}),
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: {
      '@type': 'Place',
      name: event.location || (localCidadeUf || 'Brasil'),
      address: {
        '@type': 'PostalAddress',
        streetAddress: event.location ?? undefined,
        addressLocality: event.city ?? undefined,
        addressRegion: event.state ?? undefined,
        addressCountry: 'BR',
      },
    },
    organizer: {
      '@type': 'Organization',
      name: publicProducer?.full_name ?? 'CoreoHub',
      url: 'https://coreohub.com',
    },
    ...(allJsonLdOffers.length > 0 ? { offers: allJsonLdOffers } : {}),
    url: seoUrl,
  };

  // Informações e regras + FAQ. O FAQPage JSON-LD vai só quando há perguntas
  // (ajuda a citação por IAs, mesmo padrão do FAQ da landing).
  const infoConfig = parseInfoConfig(event.info_config);
  const showInfo = hasInfoContent(infoConfig);
  const faqJsonLd = infoConfig.faq.length > 0
    ? {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: infoConfig.faq.map(f => ({
          '@type': 'Question',
          name: f.pergunta,
          acceptedAnswer: { '@type': 'Answer', text: f.resposta },
        })),
      }
    : null;

  // Tem informação útil de local? (endereço completo OU mapa OU local específico)
  const hasLocalInfo = !!(event.location || localCidadeUf);

  // Fase 4B — dispara begin_checkout/InitiateCheckout quando inscrito clica Inscreva-se.
  // Não impede a navegação do Link (fire-and-forget). Endereça pros pixels do
  // produtor explicitamente via `send_to`/`trackSingle` (evita pollution se
  // user navegou de outro festival na mesma sessão).
  const onInscrevaseClick = () => {
    trackBeginCheckout(
      {
        event_slug: slugOrId,
        event_name: event.name ?? 'Festival',
      },
      {
        ga4:   (event as any).producer_ga4_id,
        pixel: (event as any).producer_meta_pixel_id,
      },
    );
  };

  // Etapa 1.5: monta lista de sections visíveis pro anchor menu.
  // Renderiza só seções que de fato têm conteúdo (evita item morto no menu).
  // Ingressos/Inscrições/Workshops geram receita — essa prioridade garante
  // que saem por último do menu visível pro dropdown "Mais" quando o espaço
  // aperta (seções só informativas cedem lugar primeiro, mesmo vindo antes
  // na ordem visual).
  const REVENUE_SECTION_PRIORITY = 1;
  const visibleSections: AnchorSection[] = [
    event.description ? { id: 'sobre', label: 'Sobre' } : null,
    hasLocalInfo ? { id: 'local', label: 'Local' } : null,
    publicGenres.length > 0 ? { id: 'estilos', label: 'Estilos' } : null,
    Array.isArray(event.programacao_config) && event.programacao_config.length > 0
      ? { id: 'programacao', label: 'Programação' }
      : null,
    eventSessions.length > 1 ? { id: 'sessoes', label: 'Sessões' } : null,
    (Array.isArray(event.ingressos_config) && event.ingressos_config.length > 0)
      || event.politica_ingressos === 'GRATUITO'
      || event.politica_ingressos === 'EXTERNO'
      ? { id: 'ingressos', label: 'Ingressos', priority: REVENUE_SECTION_PRIORITY }
      : null,
    // Padrão Sympla/Eventbrite: a aba de inscrição continua navegável mesmo
    // com o prazo encerrado (usuário que volta pelo link precisa achar a
    // seção e ver o estado "Inscrições encerradas"); só o CTA flutuante
    // "INSCREVA-SE" some quando !isRegistrationOpen.
    !isEspetaculo && Array.isArray(event.formacoes_config) && event.formacoes_config.length > 0
      ? { id: 'inscricoes', label: 'Inscrições', priority: REVENUE_SECTION_PRIORITY }
      : null,
    !isEspetaculo && publicWorkshops.length > 0 ? { id: 'workshops', label: 'Workshops', priority: REVENUE_SECTION_PRIORITY } : null,
    !isEspetaculo && publicJudges.length > 0 ? { id: 'jurados', label: 'Jurados' } : null,
    enabledAwards.length > 0 ? { id: 'premiacao', label: 'Premiação' } : null,
    showInfo ? { id: 'informacoes', label: 'Informações' } : null,
  ].filter(Boolean) as AnchorSection[];

  // CTA fixo do topo é dinâmico — aponta pra ação mais relevante DESSE
  // evento, não sempre "Inscreva-se". Cada seção (Ingressos/Workshops)
  // mantém a própria caixa de conversão embaixo; este é só o atalho global
  // sempre visível (princípio do CTA fixo da Sympla, adaptado pra um evento
  // com múltiplos "produtos" em vez de 1 tipo de ingresso só).
  // GRATUITO não tem nada pra "comprar" (card só avisa "entrada gratuita") —
  // só conta como candidato a CTA quando existe ação de compra de verdade
  // (EXTERNO = link externo real; INTERNO = carrinho próprio da CoreoHub).
  const hasPurchasableIngressos = visibleSections.some(s => s.id === 'ingressos')
    && event.politica_ingressos !== 'GRATUITO';
  const hasWorkshopsSection = visibleSections.some(s => s.id === 'workshops');
  // Abertura programada das vendas ainda no futuro: a vitrine mostra a data e o formulário de aviso.
  const salesOpensAtIso = ((event as any)?.audience_sales_opens_at ?? null) as string | null;
  const salesOpensFuture = !!(event as any)?.audience_sales_enabled && !!salesOpensAtIso && new Date(salesOpensAtIso).getTime() > Date.now();
  const primaryCta = (() => {
    if (salesClosed) return null;
    if (isRegistrationOpen) {
      return { kind: 'link' as const, to: `/festival/${slugOrId}/register`, label: 'Inscreva-se' };
    }
    if (!eventOver && hasPurchasableIngressos) {
      return needsSessionChoice
        ? { kind: 'anchor' as const, id: 'sessoes', label: 'Escolher sessão' }
        : { kind: 'anchor' as const, id: 'ingressos', label: salesOpensFuture ? 'Avise-me da abertura' : 'Comprar ingresso' };
    }
    if (!eventOver && hasWorkshopsSection) {
      return { kind: 'anchor' as const, id: 'workshops', label: 'Ver workshops' };
    }
    return null;
  })();
  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - HEADER_HEIGHT - 8;
    window.scrollTo({ top, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {(event as any).payment_sandbox && <SandboxBanner />}
      {searchParams.get('aviso') === 'saiu' && (
        <div role="status" className="max-w-5xl mx-auto px-4 pt-4">
          <p className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-800">Pronto, você saiu da lista de aviso. Não vamos mais te mandar e-mail sobre a abertura das vendas.</p>
        </div>
      )}
      {(event.sessao_status === 'adiada' || event.sessao_status === 'cancelada') && (
        <div className="max-w-5xl mx-auto px-4 pt-4">
          <SessionStatusBanner {...event} dataAtual={event.start_date} horaAtual={event.event_time} context="vitrine" theme="light" />
        </div>
      )}
      {/* Pixels do produtor — Fase 4B. Carrega GA4+Pixel do dono do festival
          em paralelo aos pixels master da CoreoHub. Idempotente (não re-init).
          `onReady` libera o disparo do view_event abaixo. */}
      <ProducerPixels
        ga4Id={(event as any).producer_ga4_id}
        metaPixelId={(event as any).producer_meta_pixel_id}
        onReady={() => setPixelsReady(true)}
      />

      {/* Meta tags dinâmicas — React 19 nativo as iça pro <head> (Fase 3 — SEO). */}
      <title>{seoTitle}</title>
      <meta name="description" content={seoDescription} />
      {(event as any).payment_sandbox && <meta name="robots" content="noindex, nofollow" />}
      <meta property="og:title" content={seoOgTitle} />
      <meta property="og:description" content={seoDescription} />
      <meta property="og:image" content={seoImage} />
      <meta property="og:url" content={seoUrl} />
      <meta property="og:type" content="event" />
      <meta property="og:site_name" content="CoreoHub" />
      <meta property="og:locale" content="pt_BR" />
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={seoOgTitle} />
      <meta name="twitter:description" content={seoDescription} />
      <meta name="twitter:image" content={seoImage} />
      <link rel="canonical" href={seoUrl} />
      <script type="application/ld+json">{JSON.stringify(eventJsonLd)}</script>
      <script type="application/ld+json">{JSON.stringify(breadcrumbJsonLd)}</script>
      {faqJsonLd && <script type="application/ld+json">{JSON.stringify(faqJsonLd)}</script>}

      {/* Breadcrumb visual — sinaliza hierarquia pro user E refleja o
          BreadcrumbList que injetamos pro Google. URL canônica continua
          /evento/<slug>, breadcrumb só descreve contexto. Padrão a11y:
          <nav aria-label="Breadcrumb"> + lista ordenada. */}
      <nav aria-label="Breadcrumb" className="relative z-10 bg-white/80 backdrop-blur-sm border-b border-slate-100">
        <ol className="max-w-6xl mx-auto px-8 py-2.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-600 overflow-x-auto whitespace-nowrap">
          <li>
            <a href="https://coreohub.com" className="hover:text-brand-primary-ink transition-colors">
              CoreoHub
            </a>
          </li>
          <li aria-hidden="true" className="text-slate-600">›</li>
          <li>
            <Link to="/festivais" className="hover:text-brand-primary-ink transition-colors">
              Festivais
            </Link>
          </li>
          <li aria-hidden="true" className="text-slate-600">›</li>
          <li aria-current="page" className="text-slate-900 truncate max-w-[60vw]">
            {event.name}
          </li>
        </ol>
      </nav>

      {/* Hero em 2 colunas (desktop) / empilhado (mobile) — padrão Luma
          (verificado contra a página real, não documentação de terceiros):
          foto CONTIDA numa coluna própria, título/data/local/CTA na outra,
          nunca disputando espaço nem ficando escondidos abaixo da dobra em
          monitores largos e baixos. Trade-off assumido: a foto fica menor
          em telas grandes (deixa de ser full-bleed) — decisão do produtor
          em troca de garantir que a info nunca some sem rolar. */}
      <div id="hero" className="relative px-8 lg:px-16 pt-10 pb-6">
        <div className="max-w-6xl mx-auto">
          <Link to="/festivais" className="inline-flex items-center gap-2 mb-6 text-[10px] font-black text-slate-600 uppercase tracking-widest hover:text-brand-primary-ink transition-colors">
            <ArrowLeft size={12} /> Vitrine de festivais
          </Link>
          <div className="grid grid-cols-1 lg:grid-cols-[460px_1fr] gap-8 lg:gap-12 items-start">
            {/* Coluna da foto */}
            <div>
              {event.cover_url ? (
                <img
                  src={event.cover_url}
                  alt={event.name}
                  className="w-full aspect-[1200/630] object-cover rounded-2xl border border-slate-200"
                  style={{ objectPosition: `${event.cover_focal_x ?? 50}% ${event.cover_focal_y ?? 50}%` }}
                />
              ) : (
                <div className="w-full aspect-[1200/630] rounded-2xl bg-gradient-to-br from-[#ff0068]/10 via-slate-100 to-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-3 p-6 text-center">
                  <img src="/coreohub-avatar.png" alt="" aria-hidden="true" width={56} height={56} className="w-14 h-14 rounded-2xl opacity-90" />
                  <p className="text-sm font-black uppercase tracking-tighter italic text-slate-700 line-clamp-2">{event.name}</p>
                </div>
              )}
              {/* Redes sociais compactas — só desktop (lg+). No mobile a versão
                  completa ("Siga o evento") já existe mais abaixo na página;
                  duplicar aqui embaixo da foto empilhado faria o usuário ver
                  redes sociais antes de saber do que se trata o evento. */}
              {hasSocial && (
                <div className="hidden lg:flex items-center gap-2 mt-4">
                  {[
                    { href: social.instagram, label: 'Instagram do evento', Icon: Instagram },
                    { href: social.facebook,  label: 'Facebook do evento',  Icon: Facebook },
                    { href: social.tiktok,    label: 'TikTok do evento',    Icon: TikTokIcon },
                    { href: social.youtube,   label: 'YouTube do evento',   Icon: Youtube },
                    { href: social.whatsapp,  label: 'WhatsApp do evento',  Icon: WhatsAppIcon },
                    { href: social.website,   label: 'Site oficial do evento', Icon: Globe },
                    { href: social.email,     label: 'E-mail do evento',    Icon: Mail },
                  ].filter(link => link.href).map(({ href, label, Icon }) => (
                    <a
                      key={label}
                      href={href!}
                      target={href!.startsWith('mailto:') ? undefined : '_blank'}
                      rel="noopener noreferrer"
                      aria-label={label}
                      className="w-8 h-8 flex items-center justify-center rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:border-slate-300 transition-colors"
                    >
                      <Icon size={14} />
                    </a>
                  ))}
                </div>
              )}
              {/* Desktop: colado nos ícones acima, dentro da coluna da foto
                  (ver comentário de renderProducerBadge sobre o motivo de
                  não usar 1 instância só via CSS Grid). */}
              {renderProducerBadge('hidden lg:flex items-center gap-3 mt-4 pt-4 border-t border-slate-200 group')}
            </div>

            {/* Coluna de informações */}
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-4">
                {isRegistrationOpen && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/10 border border-emerald-500/30 rounded-full text-[10px] font-black text-emerald-700 uppercase tracking-widest">
                    ● Inscrições abertas
                  </span>
                )}
                {(event as any).video_selection_enabled && (
                  <span className="inline-flex items-center gap-2 px-3 py-1.5 bg-amber-500/10 border border-amber-500/30 rounded-full">
                    <Video size={12} className="text-amber-700" />
                    <span className="text-[10px] font-black text-amber-700 uppercase tracking-widest">
                      Seletiva por vídeo
                      {(event as any).video_selection_fee_required && Number((event as any).video_selection_fee ?? 0) > 0 && (
                        <span className="font-bold text-amber-700/80 normal-case tracking-normal ml-2">
                          · taxa R$ {Number((event as any).video_selection_fee).toFixed(2).replace('.', ',')} antes da análise
                        </span>
                      )}
                    </span>
                  </span>
                )}
              </div>
              <motion.h1
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="text-3xl sm:text-4xl lg:text-5xl font-black uppercase tracking-tighter italic leading-[1.05] mb-5"
              >
                {event.name}
              </motion.h1>
              <div className="flex flex-col gap-2.5 mb-6">
                {event.start_date && (
                  <div className="flex items-center gap-2.5 text-sm text-slate-700">
                    <Calendar size={16} className="text-brand-primary-ink shrink-0" />
                    {formatEventRange(event.start_date, event.end_date)}
                  </div>
                )}
                {event.event_time && (
                  <div className="flex items-center gap-2.5 text-sm text-slate-700">
                    <Clock size={16} className="text-brand-primary-ink shrink-0" />
                    {event.event_time}
                  </div>
                )}
                {localCidadeUf && (
                  <div className="flex items-center gap-2.5 text-sm text-slate-700">
                    <MapPin size={16} className="text-brand-primary-ink shrink-0" />
                    {localCidadeUf}
                  </div>
                )}
              </div>
              {primaryCta && (
                <div className="bg-white border border-slate-200 rounded-2xl p-5 max-w-sm">
                  <p className="text-[10px] font-black uppercase tracking-widest text-slate-600 mb-3">
                    {primaryCta.kind === 'link' ? 'Inscrições' : 'Ingressos'}
                  </p>
                  {primaryCta.kind === 'link' ? (
                    <Link
                      to={primaryCta.to}
                      onClick={onInscrevaseClick}
                      className="flex items-center justify-center gap-1.5 py-3.5 rounded-xl bg-brand-primary-strong text-white text-[11px] font-black uppercase tracking-widest hover:scale-[1.02] transition-all"
                    >
                      {primaryCta.label} <ChevronRight size={13} />
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => scrollToSection(primaryCta.id)}
                      className="w-full flex items-center justify-center gap-1.5 py-3.5 rounded-xl bg-brand-primary-strong text-white text-[11px] font-black uppercase tracking-widest hover:scale-[1.02] transition-all"
                    >
                      {primaryCta.label} <ChevronRight size={13} />
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Mobile: 3º filho do grid, fora das 2 colunas — cai na ordem
                natural do DOM (grid-cols-1), por ÚLTIMO, depois do
                título/data/CTA. Mesmo padrão dos concorrentes (Luma etc):
                quem visita o evento vê do que se trata ANTES de saber quem
                produziu — no mobile, onde cada rolagem custa mais, isso
                importa ainda mais que no desktop. */}
            {renderProducerBadge('flex lg:hidden items-center gap-3 pt-5 border-t border-slate-200 group')}
          </div>
        </div>
      </div>

      {/* Anchor menu — fixed top, sempre visível, transparente sobre hero
          e opaco depois de rolar (padrão Apple/Stripe) */}
      <EventAnchorNav
        sections={visibleSections}
        cta={
          <div className="flex items-center gap-2">
            {/* Antes só aparecia a partir do breakpoint sm (`hidden sm:inline-flex`)
                — no mobile a barra fixa mostrava só o botão "Entrar", o CTA
                real (Inscreva-se/Ver Workshops/Comprar ingresso) sumia por
                completo. Agora aparece sempre, com padding/texto compactos no
                mobile pra caber ao lado do "Entrar". */}
            {primaryCta && (
              primaryCta.kind === 'link' ? (
                isMarketingHost ? (
                  <a
                    href={authedUrl(primaryCta.to)}
                    onClick={onInscrevaseClick}
                    className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-4 py-2 bg-brand-primary-strong text-white rounded-lg text-[9px] sm:text-[10px] font-black uppercase tracking-widest hover:scale-105 transition-all whitespace-nowrap"
                  >
                    {primaryCta.label} <ChevronRight size={12} className="hidden sm:block" />
                  </a>
                ) : (
                  <Link
                    to={primaryCta.to}
                    onClick={onInscrevaseClick}
                    className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-4 py-2 bg-brand-primary-strong text-white rounded-lg text-[9px] sm:text-[10px] font-black uppercase tracking-widest hover:scale-105 transition-all whitespace-nowrap"
                  >
                    {primaryCta.label} <ChevronRight size={12} className="hidden sm:block" />
                  </Link>
                )
              ) : (
                <button
                  type="button"
                  onClick={() => scrollToSection(primaryCta.id)}
                  className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-4 py-2 bg-brand-primary-strong text-white rounded-lg text-[9px] sm:text-[10px] font-black uppercase tracking-widest hover:scale-105 transition-all whitespace-nowrap"
                >
                  {primaryCta.label} <ChevronRight size={12} className="hidden sm:block" />
                </button>
              )
            )}
            {/* Botão de login fixo — vitrine não tinha nenhum link de acesso
                à conta, usuários do Usualdance relataram não achar onde entrar.
                "Minha conta" (/inicio) é PrivateRoute — no domínio de marketing
                precisa virar navegação de página inteira pro app.coreohub.com
                (ver isMarketingHost/authedUrl acima), senão loop infinito. */}
            {isMarketingHost && isLoggedIn ? (
              <a
                href={authedUrl('/inicio')}
                className="inline-flex items-center px-3 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest border border-slate-300 text-slate-900 hover:border-[#ff0068] hover:text-brand-primary-ink transition-colors whitespace-nowrap"
              >
                Minha conta
              </a>
            ) : (
              <Link
                to={isLoggedIn ? '/inicio' : `/login?redirectTo=${encodeURIComponent(`/evento/${idOrSlug}${sessaoParam ? `?sessao=${encodeURIComponent(sessaoParam)}` : ""}`)}`}
                className="inline-flex items-center px-3 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest border border-slate-300 text-slate-900 hover:border-[#ff0068] hover:text-brand-primary-ink transition-colors whitespace-nowrap"
              >
                {isLoggedIn ? 'Minha conta' : 'Entrar'}
              </Link>
            )}
          </div>
        }
      />

      {/* Content */}
      <div className="max-w-6xl mx-auto px-8 pt-6 pb-16 space-y-12">
        {/* Banner de evento encerrado — padrão Sympla/Eventbrite: página continua
            no ar (certificado/resultado/compartilhamento), mas todas as compras
            (inscrição/ingresso/workshop/pass) ficam desabilitadas. */}
        {eventOver && (
          <div role="status" className="bg-amber-500/10 border border-amber-500/30 rounded-2xl px-6 py-4 flex items-center gap-3">
            <Clock size={20} className="text-amber-700 shrink-0" />
            <p className="text-sm font-bold text-amber-700">Este evento já aconteceu. Vendas e inscrições estão encerradas.</p>
          </div>
        )}

        {salesClosed && !eventOver && (
          <div role="status" className="bg-amber-500/10 border border-amber-500/30 rounded-2xl px-6 py-4 flex items-center gap-3">
            <Clock size={20} className="text-amber-700 shrink-0" />
            <p className="text-sm font-bold text-amber-700">Inscrições e vendas encerradas para este evento.</p>
          </div>
        )}

        {/* Info cards — Vagas/Inscrições até/Premiação/Documentos numa grade
            única responsiva, em vez de 2 seções separadas (Stats Row +
            Documentos) com layouts diferentes. Evita sobra grande de espaço
            vazio quando o evento tem poucos itens preenchidos (ex: camp sem
            lado competitivo, só Inscrições+Documento) — numa grade só, os
            cards preenchem da esquerda pra direita e a única "sobra"
            possível é o resto normal da última linha, não um buraco visível. */}
        {(() => {
          const statCards = ([
            // Esconde vagas se produtor não preencheu (não mostra "0" ou "∞")
            event.slots_limit
              ? { key: 'vagas', label: 'Vagas', value: String(event.slots_limit), icon: Star }
              : null,
            !salesClosed && formatDeadline(config?.prazo_inscricao)
              ? { key: 'prazo', label: 'Inscrições até', value: formatDeadline(config?.prazo_inscricao), icon: Clock }
              : null,
            // Esconde premiação quando nenhum prêmio está habilitado
            // (antes mostrava "—" que parecia bug)
            enabledAwards.length > 0
              ? { key: 'premiacao', label: 'Premiação', value: `${enabledAwards.length} prêmio${enabledAwards.length !== 1 ? 's' : ''}`, icon: Trophy }
              : null,
          ].filter(Boolean) as { key: string; label: string; value: string; icon: any }[]);

          // Proxy same-origin (api/documento.ts) em vez do link direto do
          // Supabase Storage — sem isso o `download` do <a> é ignorado por
          // ser cross-origin e o clique abre aba nova mostrando a URL crua
          // do supabase.co em vez de baixar o arquivo.
          const proxyDoc = (nome: string, url: string) =>
            `/api/documento?url=${encodeURIComponent(url)}&nome=${encodeURIComponent(nome)}`;

          const docCards = ([
            event.regulation_pdf_url
              ? { key: 'regulamento', title: 'Baixar regulamento', subtitle: 'PDF oficial do festival', href: proxyDoc('Regulamento.pdf', event.regulation_pdf_url) }
              : null,
            ...(event.documentos_extras ?? []).map((doc: { nome: string; url: string }, idx: number) => ({
              key: `doc-${idx}`, title: doc.nome, subtitle: 'PDF', href: proxyDoc(`${doc.nome}.pdf`, doc.url),
            })),
          ].filter(Boolean) as { key: string; title: string; subtitle: string; href: string }[]);

          if (statCards.length === 0 && docCards.length === 0) return null;

          return (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {statCards.map(({ key, label, value, icon: Icon }) => (
                <div key={key} className="bg-white border border-slate-200 rounded-3xl p-6">
                  <Icon size={20} className="text-brand-primary-ink mb-3" />
                  <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">{label}</p>
                  <p className="text-xl font-black text-slate-900 tracking-tighter mt-1">{value}</p>
                </div>
              ))}
              {docCards.map(({ key, title, subtitle, href }) => (
                <a
                  key={key}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  download
                  className="bg-white border border-slate-200 hover:border-[#ff0068]/40 hover:bg-[#ff0068]/5 rounded-3xl p-6 transition-all group flex flex-col"
                >
                  <div className="flex items-center justify-between mb-3">
                    <FileText size={20} aria-hidden="true" className="text-brand-primary-ink" />
                    <Download size={16} className="text-slate-600 group-hover:text-brand-primary-ink transition-colors" />
                  </div>
                  <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">{subtitle}</p>
                  <p className="text-sm font-black text-slate-900 tracking-tight mt-1">{title}</p>
                </a>
              ))}
            </div>
          );
        })()}

        {/* Link de destaque — CTA genérico (Voto Popular, transmissão ao
            vivo, qualquer ação externa relevante do dia). Fica logo no topo,
            visível pra qualquer visitante sem precisar rolar a página. */}
        {event.destaque_link_url && (
          <a
            href={safeHttpUrl(event.destaque_link_url)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 px-6 py-4 bg-[#1de7f2]/10 border border-[#1de7f2]/30 hover:bg-[#1de7f2]/20 rounded-2xl transition-all group"
          >
            <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
              <span className="motion-safe:animate-ping absolute inline-flex h-full w-full rounded-full bg-[#1de7f2] opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#1de7f2]" />
            </span>
            <p className="flex-1 text-sm font-black uppercase tracking-tight text-brand-cyan-ink">
              {event.destaque_link_label || 'Acessar'}
            </p>
            <ExternalLink size={16} aria-hidden="true" className="text-[#1de7f2]/70 group-hover:text-brand-cyan-ink transition-colors" />
          </a>
        )}

        {/* Description */}
        {event.description && (
          <div id="sobre" className="space-y-4 scroll-mt-20">
            <h2 className="text-2xl font-black uppercase tracking-tighter">Sobre o Evento</h2>
            <p className="text-slate-600 leading-relaxed whitespace-pre-line">{event.description}</p>
          </div>
        )}

        {/* Local — endereço + botão Google Maps. Mobile-friendly (hero só mostra
            cidade/UF curto pra não estourar a arte). Tipografia plana pra não
            competir com a descrição do "Sobre". Botão outline = secundário,
            mesmo padrão do "Resultados" lá embaixo (CTA primário só "Inscreva-se"). */}
        {hasLocalInfo && (
          <div id="local" className="space-y-4 scroll-mt-20">
            <h2 className="text-2xl font-black uppercase tracking-tighter flex items-center gap-3">
              <MapPin size={24} className="text-brand-primary-ink" /> Local
            </h2>
            <div className="space-y-3">
              {/* Sem endereço específico, cidade/UF já apareceu no Hero logo
                  acima — repetir aqui só duplicava ("Tatuí/SP" 2x na mesma
                  tela). Só mostra texto aqui quando há algo NOVO a dizer. */}
              {event.location && (
                <p className="text-slate-600 leading-relaxed">
                  {event.location}<br />
                  {localCidadeUf}
                </p>
              )}
              {mapsUrl && (
                <a
                  href={mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-8 py-4 bg-white border border-slate-200 text-slate-900 rounded-2xl font-black text-[11px] uppercase tracking-[0.3em] hover:border-[#ff0068]/50 transition-all"
                >
                  <MapPin size={16} /> Ver no Google Maps
                </a>
              )}
            </div>
          </div>
        )}

        {/* Estilos & Modalidades — leque técnico do festival.
            Cada gênero vira card; se tem modalidades (sub_types), aparecem
            como chips. Inscrito vê de cara em quais estilos pode competir. */}
        {publicGenres.length > 0 && (
          <div id="estilos" className="space-y-4 scroll-mt-20">
            <h2 className="text-2xl font-black uppercase tracking-tighter flex items-center gap-3">
              <Music size={24} className="text-brand-primary-ink" /> Estilos & Modalidades
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {publicGenres.map(g => (
                <div
                  key={g.name}
                  className="p-4 bg-white border border-slate-200 rounded-2xl hover:border-[#ff0068]/30 transition-colors"
                >
                  <p className="text-sm font-black uppercase tracking-tight text-slate-900">{g.name}</p>
                  {g.sub_types.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {g.sub_types.map(s => (
                        <span
                          key={s.name}
                          className="text-[10px] font-bold px-2 py-1 bg-[#ff0068]/10 text-brand-primary-ink border border-[#ff0068]/20 rounded-full"
                        >
                          {s.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Programação */}
        {Array.isArray(event.programacao_config) && event.programacao_config.length > 0 && (
          <div id="programacao" className="space-y-4 scroll-mt-20">
            <h2 className="text-2xl font-black uppercase tracking-tighter flex items-center gap-3">
              <Clock size={24} className="text-brand-primary-ink" /> Programação
            </h2>
            <div className="space-y-2">
              {event.programacao_config
                .filter((p: any) => p.atividade)
                .map((item: any, i: number) => (
                  <div key={i} className="flex items-center gap-4 p-4 bg-white border border-slate-200 rounded-2xl hover:border-[#ff0068]/30 transition-colors">
                    <div className="shrink-0 w-20 text-center">
                      <p className="text-2xl font-black text-brand-primary-ink tabular-nums tracking-tighter">{item.hora || '--:--'}</p>
                    </div>
                    <div className="w-px h-10 bg-slate-100 shrink-0" />
                    <p className="font-bold text-sm text-slate-900">{item.atividade}</p>
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* Outras sessões do mesmo espetáculo — cada sessão é um evento com URL própria */}
        {eventSessions.length > 1 && (
          <div id="sessoes" className="space-y-4 scroll-mt-20 rounded-3xl bg-[#ff0068]/[0.04] border border-[#ff0068]/15 p-5 sm:p-6">
            <h2 className="text-2xl font-black uppercase tracking-tighter flex items-center gap-3">
              <Calendar size={24} className="text-brand-primary-ink" /> Escolha a sessão
            </h2>
            {needsSessionChoice && (
              <p className="text-xs text-slate-600">Escolha a sessão que você quer assistir para ver os ingressos.</p>
            )}
            <div role="radiogroup" aria-label="Sessões" className={`grid grid-cols-1 gap-3 ${eventSessions.length === 2 ? 'md:grid-cols-2' : 'md:grid-cols-3'}`}>
              {eventSessions.map(s => {
                const selected = !needsSessionChoice && s.is_current;
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => { if (!selected) pickSession(s); else scrollToSection('ingressos'); }}
                    className={`relative text-left p-5 border rounded-2xl transition-colors ${selected ? 'bg-[#ff0068]/10 border-[#ff0068] ring-1 ring-[#ff0068]/50' : 'bg-white border-slate-200 hover:border-[#ff0068]/50'}`}
                  >
                    {s.session_label && <p className="text-[11px] font-black uppercase tracking-widest text-brand-primary-ink mb-1">{s.session_label}</p>}
                    <p className="font-bold text-sm text-slate-900">{formatDate(s.start_date ?? undefined)}</p>
                    <p className="text-4xl font-black text-brand-primary-ink tabular-nums tracking-tighter mt-2">{s.event_time?.slice(0, 5) || '--:--'}</p>
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-600 mt-2">
                      {selected ? 'Sessão escolhida' : 'Escolher esta sessão'}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Ingressos para Audiência (#11) — politica_ingressos define modo */}
        {(() => {
          // Resolve politica preferindo events; cai pra config; senao infere
          // pelos dados (compat com produtores que ainda nao escolheram).
          const politica: string =
            event.politica_ingressos
            || config?.politica_ingressos
            || (Array.isArray(event.ingressos_config) && event.ingressos_config.filter((t: any) => t.nome).length > 0 ? 'INTERNO'
              : config?.url_ingressos ? 'EXTERNO'
              : 'NAO_DEFINIDO');

          if (politica === 'NAO_DEFINIDO') return null;

          // Várias sessões e nenhuma escolhida: aviso visível em vez de preços (a sessão muda data, lugares e preço).
          if (needsSessionChoice && politica !== 'GRATUITO') {
            return (
              <div id="ingressos" className={`space-y-4 scroll-mt-20 rounded-3xl bg-[#ff0068]/[0.04] border border-[#ff0068]/15 p-5 sm:p-6 transition-opacity ${switchingSession ? 'opacity-40 pointer-events-none' : ''}`} aria-busy={switchingSession} inert={switchingSession}>
                <h2 className="text-2xl font-black uppercase tracking-tighter flex items-center gap-3">
                  <Ticket size={24} className="text-brand-primary-ink" /> Ingressos
                </h2>
                <button
                  type="button"
                  onClick={() => scrollToSection('sessoes')}
                  className="w-full text-left bg-white border border-dashed border-[#ff0068]/40 rounded-2xl p-5 hover:border-[#ff0068] transition-colors"
                >
                  <p className="font-black uppercase text-sm text-brand-primary-ink">Escolha a sessão para ver os ingressos</p>
                  <p className="text-xs text-slate-600 mt-1">Dia, horário e lugares mudam de uma sessão para outra.</p>
                </button>
              </div>
            );
          }

          if (politica === 'GRATUITO') {
            const notaCustom = config?.entrada_gratuita_nota?.trim();
            return (
              <div id="ingressos" className={`space-y-4 scroll-mt-20 rounded-3xl bg-[#ff0068]/[0.04] border border-[#ff0068]/15 p-5 sm:p-6 transition-opacity ${switchingSession ? 'opacity-40 pointer-events-none' : ''}`} aria-busy={switchingSession} inert={switchingSession}>
                <h2 className="text-2xl font-black uppercase tracking-tighter flex items-center gap-3">
                  <Ticket size={24} className="text-emerald-700" /> Ingressos
                </h2>
                <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-6 flex items-start gap-4">
                  <div className="p-3 bg-emerald-500/20 rounded-2xl text-emerald-700 shrink-0">
                    <Ticket size={24} />
                  </div>
                  <div>
                    {/* Produtor com nota própria (ex: entrada solidária com doação)
                        pode não querer a palavra "gratuita" — o título neutro deixa
                        a nota carregar a framing real, sem contradizer o texto dela. */}
                    <p className="font-black uppercase text-sm text-emerald-700">
                      {notaCustom ? 'Acesso ao evento' : 'Entrada gratuita'}
                    </p>
                    <p className="text-xs text-slate-700 mt-1">
                      {notaCustom || 'Não é necessário ingresso para assistir. Chegue cedo para garantir lugar.'}
                    </p>
                  </div>
                </div>
              </div>
            );
          }

          if (politica === 'EXTERNO' && config?.url_ingressos) {
            return (
              <div id="ingressos" className={`space-y-4 scroll-mt-20 rounded-3xl bg-[#ff0068]/[0.04] border border-[#ff0068]/15 p-5 sm:p-6 transition-opacity ${switchingSession ? 'opacity-40 pointer-events-none' : ''}`} aria-busy={switchingSession} inert={switchingSession}>
                <h2 className="text-2xl font-black uppercase tracking-tighter flex items-center gap-3">
                  <Ticket size={24} className="text-brand-primary-ink" /> Ingressos
                </h2>
                <p className="text-xs text-slate-600">Para o público que vai assistir. Bailarinos inscritos não precisam comprar.</p>
                {eventOver ? (
                  <p className="text-[10px] font-black uppercase tracking-widest text-amber-700">Vendas encerradas</p>
                ) : (
                <a
                  href={safeHttpUrl(config.url_ingressos)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-3 px-6 py-4 bg-brand-primary-strong text-white rounded-2xl font-black text-sm uppercase tracking-widest hover:scale-105 transition-all shadow-lg shadow-[#ff0068]/20"
                >
                  <Ticket size={18} /> Comprar Ingressos <ExternalLink size={14} />
                </a>
                )}
              </div>
            );
          }

          if (politica === 'INTERNO' && Array.isArray(event.ingressos_config) && event.ingressos_config.filter((t: any) => t.nome).length > 0) {
            // Tier 1: se audience_sales_enabled = true, vendemos pela CoreoHub
            // (botão "Comprar" leva pra /checkout-ingresso). Senão, exibe só os
            // tipos como informativo (ou link externo legado se cadastrado).
            const salesEnabled = !salesClosed && !!event.audience_sales_enabled && event.sessao_status !== 'cancelada';
            // Quando sales habilitado, esconde tipos com preço 0 (não tem como
            // comprar) — produtor que quer cortesia/RSVP usa Tier 2 ou GRATUITO.
            // Quando sales desabilitado, mostra tudo (informativo).
            const today = todayISO();
            // Helper local: preço a exibir respeita lotes (se existirem) com fallback p/ preco
            const precoVigenteIngresso = (t: any): number => {
              const r = resolveLote(Array.isArray(t.lotes) ? t.lotes : null, today);
              if (r) return Number(r.lote.preco ?? 0);
              return Number(t.preco ?? 0);
            };
            const visibleTypes = (event.ingressos_config as any[])
              .filter((t: any) => t.nome)
              .filter((t: any) => !salesEnabled || precoVigenteIngresso(t) > 0);
            if (visibleTypes.length === 0) return null;
            if (salesOpensFuture && salesOpensAtIso) {
              return (
                <div id="ingressos" className="space-y-4 scroll-mt-20 rounded-3xl bg-[#ff0068]/[0.04] border border-[#ff0068]/15 p-5 sm:p-6">
                  <h2 className="text-2xl font-black uppercase tracking-tighter flex items-center gap-3">
                    <Ticket size={24} className="text-brand-primary-ink" /> Ingressos
                  </h2>
                  <SalesOpenReminder eventId={event.id} opensAt={salesOpensAtIso} />
                </div>
              );
            }
            return (
              <div id="ingressos" className={`space-y-4 scroll-mt-20 rounded-3xl bg-[#ff0068]/[0.04] border border-[#ff0068]/15 p-5 sm:p-6 transition-opacity ${switchingSession ? 'opacity-40 pointer-events-none' : ''}`} aria-busy={switchingSession} inert={switchingSession}>
                <h2 className="text-2xl font-black uppercase tracking-tighter flex items-center gap-3">
                  <Ticket size={24} className="text-brand-primary-ink" /> Ingressos
                </h2>
                <p className="text-xs text-slate-600">Para o público que vai assistir. Bailarinos inscritos não precisam comprar.</p>
                {salesEnabled && event.seat_map_enabled && (
                  <p className="text-xs text-slate-700 flex items-center gap-2">
                    <Armchair size={14} className="text-brand-primary-ink shrink-0" aria-hidden="true" />
                    Lugar marcado: escolha seus assentos direto no mapa. O tipo de ingresso de cada lugar (inteira, meia) você define na hora.
                  </p>
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {visibleTypes
                    .map((t: any) => {
                      // Idx no array original importa pro checkout (não o filtrado)
                      const realIdx = event.ingressos_config.findIndex((x: any) => x === t);
                      const lotes: Lote[] = Array.isArray(t.lotes) ? t.lotes : [];
                      const r = resolveLote(lotes, today);
                      const basePreco = r ? Number(r.lote.preco ?? 0) : Number(t.preco ?? 0);
                      // Preço por zona do mapa: mostra a faixa (ex.: R$ 40 a R$ 50) em vez de só o preço-base.
                      const zones = event.seat_map_enabled && Array.isArray(event.seat_zones) ? event.seat_zones : [];
                      const zoneRange = zones.length > 0 ? priceRangeForType(t, realIdx, zones, today, { includeBase: false }) : null;
                      const zoned = !!zoneRange && zoneRange.max > 0 && zoneRange.min !== zoneRange.max;
                      const preco = zoneRange && zoneRange.min > 0 ? zoneRange.min : basePreco;
                      let nextRange: { min: number; max: number } | null = null;
                      if (zoned && r?.lote.data_virada) {
                        const d = new Date(`${r.lote.data_virada}T12:00:00`); d.setDate(d.getDate() + 1);
                        nextRange = priceRangeForType(t, realIdx, zones, d.toISOString().slice(0, 10), { includeBase: false });
                      }
                      const nomeLote: string | null = r ? nomeDoLote(lotes, r.idx) : null;
                      const hint = r && r.proximo && r.lote.data_virada && Number(r.proximo.preco) > Number(r.lote.preco)
                        ? { proximoPreco: Number(r.proximo.preco), dataVirada: r.lote.data_virada, dias: diffDias(today, r.lote.data_virada) }
                        : null;
                      // Tier 2: estoque
                      const stock = stockByType[String(realIdx)];
                      const soldOut = stock?.sold_out === true;
                      const lowStock = stock && stock.remaining != null && stock.remaining > 0 && stock.remaining <= 10;
                      return (
                        <div
                          key={realIdx}
                          className={`bg-white border rounded-2xl p-5 flex flex-col gap-2 transition-colors ${
                            soldOut ? 'border-slate-200 opacity-60' : 'border-slate-200 hover:border-[#ff0068]/40'
                          }`}
                        >
                          <div className="flex items-baseline justify-between gap-2">
                            <div>
                              <p className="font-black uppercase text-sm text-slate-900">{t.nome}</p>
                              {nomeLote && (
                                <p className="text-[9px] font-bold uppercase tracking-widest text-slate-600 mt-0.5">{nomeLote}</p>
                              )}
                            </div>
                            <div className="text-right">
                              <p className={`font-black text-lg ${soldOut ? 'text-slate-500 line-through' : 'text-brand-primary-ink'}`}>
                                {preco > 0 ? (zoned ? `R$ ${formatPrecoBR(zoneRange!.min)} a R$ ${formatPrecoBR(zoneRange!.max)}` : `R$ ${formatPrecoBR(preco)}`) : 'Grátis'}
                              </p>
                              {zoned && <p className="text-[10px] font-bold text-slate-600">conforme o lugar</p>}
                              {/* "+ taxas" com "?" (Decreto 13.108/2026, art. 4º VI e 7º): mesma conta do checkout
                                  (computeAudienceCheckout) — o total desde o primeiro contato vai no "?". */}
                              {preco > 0 && salesEnabled && (
                                <PriceFeeNote
                                  className="text-[10px] font-bold text-slate-600"
                                  disclosure={computePriceDisclosure({
                                    product: 'plateia',
                                    preco,
                                    commissionPercent: Number(event.audience_commission_percent ?? 10),
                                    feeMode: event.audience_fee_mode ?? 'repassar',
                                    processingFeeEnabled: Boolean((event as any).processing_fee_enabled),
                                    payer: (event as any).audience_processing_payer,
                                    uf: event.state,
                                    sandbox: Boolean((event as any).payment_sandbox),
                                    maxInstallments: (event as any).max_installments,
                                  })}
                                />
                              )}
                            </div>
                          </div>
                          {t.obs && <p className="text-[10px] text-slate-600">{t.obs}</p>}

                          {ticketCategory(t) === 'promocional' && (
                            <p className="text-[10px] font-bold text-violet-700">
                              Ingresso promocional · não é meia-entrada e não acumula com o benefício
                            </p>
                          )}

                          {/* Meia-entrada (Lei 12.933): sinaliza tipo + exigência de comprovação na entrada. */}
                          {(t.kind === 'meia' || String(t.nome).toLowerCase().includes('meia')) && (
                            <p className="text-[10px] font-bold text-sky-700">
                              Meia-entrada · apresente o comprovante do benefício na portaria
                            </p>
                          )}

                          {/* Fim do lote sem virada de preço pra maior (aviso de virada cobre o caso contrário). */}
                          {!hint && !soldOut && r?.lote.data_virada && (
                            <p className="text-[10px] font-bold text-slate-600">
                              Vendas neste lote até {new Date(r.lote.data_virada + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}
                            </p>
                          )}

                          {hint && !soldOut && (
                            <p className="text-[10px] font-bold text-brand-primary-ink">
                              <AvisoViradaLote preco={hint.proximoPreco} dataVirada={hint.dataVirada} dias={hint.dias} formatPreco={n => (nextRange && nextRange.min > 0 && nextRange.min !== nextRange.max ? `R$ ${formatPrecoBR(nextRange.min)} a R$ ${formatPrecoBR(nextRange.max)}` : `R$ ${formatPrecoBR(n)}`)} />
                            </p>
                          )}

                          {/* Estoque (Tier 2) */}
                          {soldOut ? (
                            <span className="inline-flex self-start items-center gap-1.5 px-3 py-1 bg-slate-100 text-slate-700 rounded-full text-[10px] font-black uppercase tracking-widest">
                              Esgotado
                            </span>
                          ) : lowStock ? (
                            <span className="inline-flex self-start items-center gap-1.5 text-[10px] font-black text-amber-700 uppercase tracking-widest">
                              ⚠ Últimos {stock!.remaining}
                            </span>
                          ) : null}

                          {eventOver && (
                            <span className="self-start text-[10px] font-black uppercase tracking-widest text-amber-700 mt-2">Vendas encerradas</span>
                          )}

                          {/* Carrinho multi-tipo: +/− por tipo (padrão Sympla/Eventbrite).
                              Some "Comprar" individual; total vai pra sticky bar. */}
                          {!eventOver && salesEnabled && !event.seat_map_enabled && preco > 0 && !soldOut && (() => {
                            const key = String(realIdx);
                            const qty = cart[key] ?? 0;
                            const isMeia = String(t.nome).toLowerCase().includes('meia');
                            const remaining = stock?.remaining ?? Infinity;
                            const typeCap = Math.min(isMeia ? 1 : 99, remaining);
                            const atGlobalMax = cartTotalQty >= maxPurchase;
                            if (qty === 0) {
                              return (
                                <button
                                  type="button"
                                  disabled={atGlobalMax}
                                  aria-label={`Adicionar ${t.nome} ao carrinho`}
                                  onClick={() => setTypeQty(realIdx, 1)}
                                  title={atGlobalMax ? `Máximo de ${maxPurchase} ingressos por compra` : undefined}
                                  className="self-start inline-flex items-center gap-1.5 px-4 py-2 mt-2 bg-brand-primary-strong text-white rounded-xl text-[11px] font-black uppercase tracking-widest hover:scale-105 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff0068] focus-visible:ring-offset-2 focus-visible:ring-offset-[#050505] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:scale-100"
                                >
                                  <Plus size={12} /> Adicionar
                                </button>
                              );
                            }
                            return (
                              <div className="self-start inline-flex items-center gap-3 mt-2">
                                <button
                                  type="button"
                                  aria-label={qty <= 1 ? `Remover ${t.nome} do carrinho` : `Diminuir quantidade de ${t.nome}`}
                                  onClick={() => setTypeQty(realIdx, qty - 1)}
                                  className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff0068] focus-visible:ring-offset-2 focus-visible:ring-offset-[#050505]"
                                >
                                  <Minus size={14} />
                                </button>
                                <span className="text-base font-black tabular-nums w-5 text-center">{qty}</span>
                                <button
                                  type="button"
                                  aria-label={`Adicionar um ${t.nome}`}
                                  disabled={qty >= typeCap || atGlobalMax}
                                  title={atGlobalMax ? `Máximo de ${maxPurchase} ingressos por compra` : (qty >= typeCap ? 'Limite deste tipo atingido' : undefined)}
                                  onClick={() => setTypeQty(realIdx, Math.min(typeCap, qty + 1))}
                                  className="w-8 h-8 rounded-lg bg-[#ff0068]/80 hover:bg-brand-primary-strong disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff0068] focus-visible:ring-offset-2 focus-visible:ring-offset-[#050505]"
                                >
                                  <Plus size={14} />
                                </button>
                              </div>
                            );
                          })()}
                          {!eventOver && !salesEnabled && t.link && (
                            <a
                              href={safeHttpUrl(t.link)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="self-start inline-flex items-center gap-1.5 text-[10px] font-black text-brand-primary-ink uppercase tracking-widest hover:underline"
                            >
                              Comprar <ExternalLink size={10} />
                            </a>
                          )}
                        </div>
                      );
                    })}
                </div>
                {!eventOver && salesEnabled && event.seat_map_enabled && (
                  <button
                    type="button"
                    onClick={() => navigate(`/checkout-ingresso/${slugOrId}`, { state: { cart: {} } })}
                    className="inline-flex items-center gap-2 px-5 py-3 bg-brand-primary-strong text-white rounded-2xl text-xs font-black uppercase tracking-widest hover:scale-105 transition-all"
                  >
                    <Armchair size={14} aria-hidden="true" /> Escolher meus lugares
                  </button>
                )}
                {salesEnabled && (
                  <MeiaEntradaInfo eventId={event.id} ingressos={event.ingressos_config} seatMapEnabled={Boolean(event.seat_map_enabled)} />
                )}
                {eventOver && <MeiaVendasReport eventId={event.id} />}
              </div>
            );
          }

          return null;
        })()}

        {/* Modalities — entry point modalidade-first.
            Cada card vira botão clicável que pré-seleciona a modalidade
            no fluxo de inscrição via ?modalidade=<nome>. Padrão Sympla/Eventbrite:
            usuário declara intenção (modalidade) antes de logar/preencher dados.
            Reduz fricção do passo "Complete seu perfil" obrigatório. */}
        {event.formacoes_config && event.formacoes_config.length > 0 && (
          <div id="inscricoes" className="space-y-4 scroll-mt-20">
            <h2 className="text-2xl font-black uppercase tracking-tighter flex items-center gap-3">
              <Music size={24} className="text-brand-primary-ink" /> Inscrições disponíveis
            </h2>
            <p className="text-xs text-slate-600 -mt-2">
              Escolha a modalidade pra começar sua inscrição.
            </p>
            {/* Tags dos tipos de mostra aceitos. Padrão de mercado (Stripe/Linear):
                chips neutros com ícone, sempre visíveis pra explicitar o que o
                evento aceita. Default ['Competitiva'] quando produtor não
                configurou (fallback consistente com InscricaoWizard). */}
            {(() => {
              const tipos: string[] = Array.isArray(config?.tipos_apresentacao) && config.tipos_apresentacao.length > 0
                ? config.tipos_apresentacao
                : ['Competitiva'];
              const aceitaCompetitiva = tipos.includes('Competitiva');
              const aceitaAvaliada    = tipos.includes('Avaliada');
              return (
                <div className="flex flex-wrap items-center gap-2 -mt-1">
                  {aceitaCompetitiva && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 rounded-full text-[10px] font-bold uppercase tracking-widest text-slate-700">
                      <Trophy size={12} className="text-brand-primary-ink" />
                      Competitiva
                    </span>
                  )}
                  {aceitaAvaliada && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 rounded-full text-[10px] font-bold uppercase tracking-widest text-slate-700">
                      <GraduationCap size={12} className="text-violet-700" />
                      {resolveAvaliadaLabel(config)}
                    </span>
                  )}
                </div>
              );
            })()}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {event.formacoes_config.map((mod: any, i: number) => {
                const today = todayISO();
                const lotes: Lote[] = Array.isArray(mod.lotes) ? mod.lotes : [];
                const r = resolveLote(lotes, today);
                const isProgressiva = mod.pricing_type === 'PROGRESSIVE_PER_DANCER';
                // Pra tipo progressivo, `lotes[0].preco` é só placeholder (0) —
                // o preço real vem da 1ª faixa. Mesma precedência já usada no
                // Wizard (InscricaoWizard.tsx): faixa vence lote pra esse tipo.
                const primeiraFaixaProgressiva = isProgressiva
                  ? (Array.isArray(mod.progressive_tiers) ? mod.progressive_tiers.find((t: any) => t.ordem === 1)?.valor : undefined)
                  : undefined;
                const precoExibir = isProgressiva
                  ? (primeiraFaixaProgressiva != null ? Number(primeiraFaixaProgressiva) : (mod.fee != null ? Number(mod.fee) : null))
                  : r
                  ? Number(r.lote.preco ?? 0)
                  : (mod.fee != null ? Number(mod.fee) : null);
                const nomeLote: string | null = r ? nomeDoLote(lotes, r.idx) : null;
                const hint = r && r.proximo && r.lote.data_virada && Number(r.proximo.preco) > Number(r.lote.preco)
                  ? { proximoPreco: Number(r.proximo.preco), dataVirada: r.lote.data_virada, dias: diffDias(today, r.lote.data_virada) }
                  : null;

                // PR-B: usa rota nova do wizard de 4 passos. PrivateRoute
                // redireciona pra login se necessário (preservando redirectTo).
                const targetUrl = `/festival/${event?.slug ?? idOrSlug}/inscrever/${encodeURIComponent(mod.name)}`;
                const cardClassName = `block bg-white border border-slate-200 rounded-2xl p-5 transition-all group ${
                  isRegistrationOpen
                    ? 'hover:border-[#ff0068]/50 hover:bg-[#ff0068]/5 cursor-pointer'
                    : 'opacity-60 cursor-not-allowed'
                }`;
                const cardContent = (
                  <>
                    <div className="flex justify-between items-center">
                      <div className="min-w-0">
                        <span className="font-black uppercase text-sm">{mod.name}</span>
                        {nomeLote && (
                          <p className="text-[9px] font-bold uppercase tracking-widest text-slate-600 mt-0.5">{nomeLote}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-brand-primary-ink font-black text-sm">
                          {precoExibir != null && precoExibir > 0
                            ? `${isProgressiva ? 'a partir de ' : ''}R$ ${formatPrecoBR(precoExibir)}`
                            : 'Gratuito'}
                        </span>
                        {isRegistrationOpen && (
                          <ChevronRight size={16} className="text-slate-500 group-hover:text-brand-primary-ink group-hover:translate-x-0.5 transition-all" />
                        )}
                      </div>
                    </div>
                    {!isRegistrationOpen && (
                      <p className="text-[10px] font-black uppercase tracking-widest text-amber-700 mt-3 pt-3 border-t border-slate-100">
                        Inscrições encerradas
                      </p>
                    )}
                    {hint && isRegistrationOpen && (
                      <p className="text-[10px] font-bold mt-3 pt-3 border-t border-slate-100 text-brand-primary-ink">
                        <AvisoViradaLote preco={hint.proximoPreco} dataVirada={hint.dataVirada} dias={hint.dias} formatPreco={n => `R$ ${formatPrecoBR(n)}`} />
                      </p>
                    )}
                    {isRegistrationOpen && (
                      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 group-hover:text-brand-primary-ink mt-3 pt-3 border-t border-slate-100 transition-colors">
                        Inscrever {mod.name.toLowerCase()} →
                      </p>
                    )}
                  </>
                );

                // Rota é PrivateRoute — no domínio de marketing (coreohub.com)
                // a sessão nunca populava (ver comentário de isMarketingHost
                // acima), causando loop infinito. Vira navegação de página
                // inteira pro app.coreohub.com nesse hostname.
                if (isMarketingHost && isRegistrationOpen) {
                  return (
                    <a key={i} href={authedUrl(targetUrl)} className={cardClassName}>
                      {cardContent}
                    </a>
                  );
                }

                return (
                  <Link
                    key={i}
                    to={isRegistrationOpen ? targetUrl : '#'}
                    aria-disabled={!isRegistrationOpen}
                    onClick={e => { if (!isRegistrationOpen) e.preventDefault(); }}
                    className={cardClassName}
                  >
                    {cardContent}
                  </Link>
                );
              })}
            </div>
            {/* CTA fallback — pra quem ainda não escolheu modalidade. */}
            {isRegistrationOpen && (
              isMarketingHost ? (
                <a
                  href={authedUrl(`/festival/${slugOrId}/register`)}
                  onClick={onInscrevaseClick}
                  className="mt-2 inline-flex items-center justify-center gap-2 w-full sm:w-auto px-6 py-3.5 bg-transparent border border-[#ff0068]/30 hover:bg-[#ff0068]/10 text-brand-primary-ink rounded-2xl text-sm font-black uppercase tracking-widest transition-all"
                >
                  Ver todas e escolher depois <ChevronRight size={16} />
                </a>
              ) : (
                <Link
                  to={`/festival/${slugOrId}/register`}
                  onClick={onInscrevaseClick}
                  className="mt-2 inline-flex items-center justify-center gap-2 w-full sm:w-auto px-6 py-3.5 bg-transparent border border-[#ff0068]/30 hover:bg-[#ff0068]/10 text-brand-primary-ink rounded-2xl text-sm font-black uppercase tracking-widest transition-all"
                >
                  Ver todas e escolher depois <ChevronRight size={16} />
                </Link>
              )
            )}
          </div>
        )}

        {/* Workshops do evento — cards com link pra vitrine individual + checkout */}
        {publicWorkshops.length > 0 && (
          <div id="workshops" className="space-y-4 scroll-mt-20">
            <h2 className="text-2xl font-black uppercase tracking-tighter flex items-center gap-3">
              <BrandIcon size={24} /> Workshops
            </h2>
            <p className="text-xs text-slate-600">
              {hasFormacoes
                ? 'Aprimore sua técnica com quem é referência. Inscritos da mostra têm preço especial.'
                : 'Aprimore sua técnica com quem é referência.'}
            </p>

            {/* Passes (Day Pass/Full Pass) — destaque acima dos workshops avulsos,
                padrão de convenções de dança (NUVO/JUMP): pacote por nível de acesso. */}
            {publicPasses.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {publicPasses.map(pass => {
                  const isALaCarte = pass.selection_mode === 'a_la_carte';
                  // Tudo-ou-nada só se aplica ao pacote fechado — no modo à la
                  // carte cada aula esgota individualmente (checado no checkout).
                  const blocked = eventOver || salesClosed || (!isALaCarte && pass.esgotado);
                  return (
                  <button
                    key={pass.id}
                    onClick={() => !blocked && navigate(`/checkout-workshop-pass/${pass.slug ?? pass.id}`)}
                    disabled={blocked}
                    className="text-left bg-gradient-to-br from-[#ff0068]/15 to-[#1de7f2]/10 border-2 border-[#ff0068]/40 hover:border-[#ff0068] rounded-2xl p-5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest bg-brand-primary-strong text-white px-2.5 py-1 rounded-full">
                        <Ticket size={11} />{isALaCarte ? 'Single Class' : 'Pass'}
                      </span>
                      {!isALaCarte && pass.esgotado && !eventOver && !salesClosed && (
                        <span className="text-[10px] font-black uppercase tracking-widest text-rose-700">Esgotado</span>
                      )}
                      {(eventOver || salesClosed) && (
                        <span className="text-[10px] font-black uppercase tracking-widest text-amber-700">Vendas encerradas</span>
                      )}
                    </div>
                    <h3 className="font-black uppercase tracking-tight text-slate-900 text-base leading-tight">{pass.name}</h3>
                    {pass.description && <p className="text-xs text-slate-700 mt-1 line-clamp-2">{pass.description}</p>}
                    {isALaCarte ? (
                      <>
                        <p className="text-[11px] text-slate-600 mt-2">Escolha entre: {pass.workshop_names.filter(Boolean).join(', ')}</p>
                        <p className="text-sm font-black text-slate-900 pt-2">Você escolhe quais aulas fazer</p>
                        <p className="text-[11px] text-slate-600">Preço soma conforme a seleção →</p>
                        {(() => {
                          const tiers = normalizeQuantityTiers(pass.quantity_discount_tiers);
                          if (tiers.length === 0) return null;
                          const last = tiers[tiers.length - 1];
                          return (
                            <ul className="mt-2 space-y-0.5 text-[11px] font-bold text-emerald-700">
                              {tiers.map(t => (
                                <li key={t.min}>
                                  {t.min === last.min && tiers.length > 1 ? `${t.min} ou mais aulas` : `${t.min} aulas`}: {t.percent}% de desconto
                                </li>
                              ))}
                            </ul>
                          );
                        })()}
                      </>
                    ) : (
                      <>
                        <p className="text-[11px] text-slate-600 mt-2">Inclui: {pass.workshop_names.filter(Boolean).join(', ')}</p>
                        <p className="text-lg font-black text-slate-900 pt-2">
                          {Number(pass.preco).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                        </p>
                        {pass.preco_inscritos_mostra != null && (
                          <p className="text-xs text-violet-700">↓ {Number(pass.preco_inscritos_mostra).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} p/ inscritos</p>
                        )}
                        <PriceFeeNote
                          disclosure={computePriceDisclosure({
                            product: 'passe',
                            preco: Number(pass.preco),
                            commissionPercent: Number(pass.pass_commission_percent ?? 10),
                            feeMode: pass.pass_fee_mode ?? 'repassar',
                            processingFeeEnabled: Boolean((event as any).processing_fee_enabled),
                            payer: pass.processing_payer,
                            uf: event.state,
                            sandbox: Boolean((event as any).payment_sandbox),
                                    maxInstallments: (event as any).max_installments,
                          })}
                        />
                      </>
                    )}
                  </button>
                  );
                })}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {publicWorkshops.filter(ws => !workshopIdsInALaCartePasses.has(ws.id)).map(ws => {
                const dataFmt = new Date(ws.data_inicio).toLocaleString('pt-BR', {
                  weekday: 'short', day: '2-digit', month: 'long', hour: '2-digit', minute: '2-digit',
                });
                const nivelLabel = ws.nivel === 'todos' ? 'Todos os níveis'
                  : ws.nivel === 'iniciante' ? 'Iniciante'
                  : ws.nivel === 'intermediario' ? 'Intermediário'
                  : ws.nivel === 'avancado' ? 'Avançado'
                  : ws.nivel;
                const loteAtivo = workshopActiveLot[ws.id];
                const preco = loteAtivo ? loteAtivo.preco : ws.preco_padrao;
                const featured = ws.is_featured;
                return (
                  <button
                    key={ws.id}
                    onClick={() => navigate(`/workshop/${ws.slug ?? ws.id}${discountToken ? `?discount_token=${discountToken}` : ''}`)}
                    disabled={salesClosed}
                    className={
                      featured
                        ? 'text-left col-span-1 sm:col-span-2 lg:col-span-3 bg-gradient-to-br from-amber-400/15 via-yellow-300/5 to-amber-500/15 border-2 border-amber-400/60 hover:border-amber-300 rounded-2xl overflow-hidden transition-colors group relative shadow-[0_0_30px_-10px_rgba(251,191,36,0.4)]'
                        : 'text-left bg-white border border-slate-200 hover:border-[#ff0068]/40 rounded-2xl overflow-hidden transition-colors group'
                    }
                  >
                    {featured && ws.featured_badge_text && (
                      <span className="absolute top-3 left-3 z-10 inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest bg-gradient-to-r from-amber-400 to-yellow-300 text-slate-900 px-3 py-1 rounded-full shadow-lg">
                        ★ {ws.featured_badge_text}
                      </span>
                    )}
                    <div className={featured ? 'sm:flex sm:items-stretch' : ''}>
                      <div className={featured ? 'aspect-[16/9] sm:aspect-auto sm:w-2/5 bg-gradient-to-br from-amber-400/20 to-purple-500/20 relative overflow-hidden' : 'aspect-[16/9] bg-gradient-to-br from-[#ff0068]/20 to-purple-500/20 relative overflow-hidden'}>
                        {(ws.cover_url || ws.professor_photo_url) && (
                          <img
                            src={ws.cover_url || ws.professor_photo_url || ''}
                            alt={ws.name}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                            loading="lazy"
                            style={{ objectPosition: ws.cover_url
                              ? `${ws.cover_focal_x ?? 50}% ${ws.cover_focal_y ?? 50}%`
                              : `${ws.professor_photo_focal_x ?? 50}% ${ws.professor_photo_focal_y ?? 50}%` }}
                          />
                        )}
                        {ws.gratis_para_inscritos && (
                          <span className="absolute top-2 right-2 inline-flex items-center text-[9px] font-black uppercase tracking-widest bg-violet-500/90 text-slate-900 px-2 py-0.5 rounded-full">
                            Grátis p/ inscritos
                          </span>
                        )}
                      </div>
                      <div className={featured ? 'p-4 sm:p-6 space-y-1.5 sm:flex-1 sm:flex sm:flex-col sm:justify-center' : 'p-4 space-y-1.5'}>
                      <p className={featured ? 'text-[10px] font-black uppercase tracking-widest text-amber-700' : 'text-[9px] font-black uppercase tracking-widest text-brand-primary-ink'}>{ws.modalidade ?? 'Workshop'} · {nivelLabel}</p>
                      <h3 className={featured ? 'font-black uppercase tracking-tight text-slate-900 text-xl sm:text-2xl leading-tight' : 'font-black uppercase tracking-tight text-slate-900 text-sm leading-tight line-clamp-2'}>{ws.name}</h3>
                      <p className="text-xs text-slate-600">com {ws.professor_name}</p>
                      <p className="text-[11px] text-slate-500">{dataFmt}{ws.duracao_minutos ? ` · ${ws.duracao_minutos}min` : ''}</p>
                      {featured && ws.description && (
                        <p className="text-xs font-medium text-amber-200/90 whitespace-pre-line leading-relaxed pt-1">
                          {ws.description}
                        </p>
                      )}
                      {loteAtivo && (
                        <p className="text-[9px] font-bold uppercase tracking-widest text-slate-600">{loteAtivo.nome}</p>
                      )}
                      <p className={featured ? 'text-2xl font-black text-amber-700 pt-1' : 'text-sm font-black text-slate-900 pt-1'}>
                        {preco === 0
                          ? 'Grátis'
                          : Number(preco).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                      </p>
                      {preco > 0 && (
                        <PriceFeeNote
                          className="text-[10px] font-bold text-slate-600"
                          disclosure={computePriceDisclosure({
                            product: 'workshop',
                            preco: Number(preco),
                            commissionPercent: Number(ws.workshop_commission_percent ?? 10),
                            feeMode: ws.workshop_fee_mode ?? 'repassar',
                            processingFeeEnabled: Boolean((event as any).processing_fee_enabled),
                            payer: ws.processing_payer,
                            uf: event.state,
                            sandbox: Boolean((event as any).payment_sandbox),
                                    maxInstallments: (event as any).max_installments,
                          })}
                        />
                      )}
                      {salesClosed && (
                        <p className="text-[10px] font-black uppercase tracking-widest text-amber-700">Inscrições encerradas</p>
                      )}
                      {!salesClosed && loteAtivo?.proximo && (
                        <p className="text-[10px] font-bold text-brand-primary-ink">
                          <AvisoViradaLote preco={loteAtivo.proximo.preco} dataVirada={loteAtivo.proximo.dataVirada} dias={loteAtivo.proximo.dias} formatPreco={n => `R$ ${formatPrecoBR(n)}`} />
                        </p>
                      )}
                      {ws.hospedagem_delta != null && (
                        <p className="text-[10px] font-bold text-slate-600">
                          + hospedagem: {(Number(preco) + Number(ws.hospedagem_delta)).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                        </p>
                      )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Jurados (+ Professores: dedup automático por instagram/nome) */}
        {/* scroll-mt-20 vive dentro do PessoasSection no elemento com id="jurados" */}
        <PessoasSection
          judges={publicJudges}
          teachers={publicWorkshops.filter(w => w.professor_is_public).map(w => ({
            id: w.id,
            professor_name: w.professor_name,
            professor_bio: w.professor_bio,
            professor_photo_url: w.professor_photo_url,
            professor_instagram: w.professor_instagram,
            modalidade: w.modalidade,
          })) as WorkshopTeacherPublic[]}
        />

        {/* Prêmios habilitados */}
        {enabledAwards.length > 0 && (
          <div id="premiacao" className="space-y-4 scroll-mt-20">
            <h2 className="text-2xl font-black uppercase tracking-tighter flex items-center gap-3">
              <Trophy size={24} className="text-brand-primary-ink" /> Premiação
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {enabledAwards.map((award: any) => {
                // Sessão 2026-05-27 — card refatorado:
                // Nome → Valor R$ (se > 0, destaque emerald) → Descrição (se preenchida)
                // → badge formation (se != TODOS). Sem descrições padrão poluindo.
                const valor = typeof award.valor === 'number' && award.valor > 0 ? award.valor : null;
                // Vencedor só aparece quando o produtor REVELOU de fato no Telão
                // (winner_revealed) — salvar em Premiação só registra o resultado,
                // não publica. Sem esse gate, clicar "Salvar vencedores" (uma ação
                // interna, às vezes horas antes da cerimônia) já deixava o
                // resultado público na vitrine, antes da revelação ao vivo no
                // palco — quebrava a graça da cerimônia. Ouro/Prata/Bronze podem
                // ter várias coreografias na faixa (winner_items); os demais têm
                // 1 vencedor só (winner_nome).
                const revealed = award.winner_revealed === true;
                const winnerItems: { nome: string; estudio?: string }[] | undefined =
                  revealed && Array.isArray(award.winner_items) && award.winner_items.length > 0 ? award.winner_items : undefined;
                const winnerNome: string | undefined = revealed && !winnerItems ? award.winner_nome : undefined;
                return (
                  <div key={award.id} className="bg-white border border-slate-200 rounded-2xl p-5">
                    <p className="font-black uppercase text-sm tracking-tight text-slate-900">{award.name}</p>
                    {valor && (
                      <p className="text-lg font-black text-emerald-700 tabular-nums mt-1">
                        {valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                      </p>
                    )}
                    {award.description && (
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">{award.description}</p>
                    )}
                    {award.formation && award.formation !== 'TODOS' && (
                      <span className="inline-block mt-2 px-2 py-1 rounded-full bg-[#ff0068]/10 text-brand-primary-ink text-[9px] font-black uppercase tracking-widest">
                        {award.formation}
                      </span>
                    )}
                    {winnerItems && (
                      <div className="mt-3 pt-3 border-t border-slate-200 space-y-1.5">
                        <p className="text-[9px] font-black uppercase tracking-widest text-slate-600">Vencedores(as)</p>
                        {winnerItems.map((w, i) => (
                          <p key={i} className="text-sm font-black uppercase tracking-tight text-brand-primary-ink">
                            {w.nome}{w.estudio && <span className="text-slate-600 font-bold text-[10px] normal-case tracking-normal"> · {w.estudio}</span>}
                          </p>
                        ))}
                      </div>
                    )}
                    {winnerNome && (
                      <div className="mt-3 pt-3 border-t border-slate-200">
                        <p className="text-[9px] font-black uppercase tracking-widest text-slate-600">Vencedor(a)</p>
                        <p className="text-sm font-black uppercase tracking-tight text-brand-primary-ink mt-0.5">{winnerNome}</p>
                        {award.winner_estudio && (
                          <p className="text-[10px] text-slate-600 uppercase font-bold">{award.winner_estudio}</p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* CTA: com inscrição ('Pronto para dançar?') ou com workshops ('Ver workshops'). Evento só de ingresso não tem bloco. */}
        {!salesClosed && (hasFormacoes || hasWorkshopsSection) && (
        <div className="bg-gradient-to-r from-[#ff0068]/20 to-transparent border border-[#ff0068]/20 rounded-[3rem] p-10 flex flex-col md:flex-row items-center justify-between gap-8">
          <div>
            <h3 className="text-3xl font-black uppercase tracking-tighter italic">
              {hasFormacoes ? 'Pronto para dançar?' : 'Garanta sua vaga nos workshops'}
            </h3>
            <p className="text-slate-600 text-sm mt-2">
              {hasFormacoes
                ? (isRegistrationOpen ? 'As inscrições estão abertas. Garanta sua vaga agora.' : 'Inscrições encerradas.')
                : (hasWorkshopsSection ? 'Escolha seu pass e garanta sua vaga.' : 'Confira os detalhes do evento acima.')}
            </p>
          </div>
          <div className="flex flex-col gap-3 min-w-[200px]">
            {isRegistrationOpen && (
              isMarketingHost ? (
                <a
                  href={authedUrl(`/festival/${slugOrId}/register`)}
                  onClick={onInscrevaseClick}
                  className="px-8 py-4 bg-brand-primary-strong text-white rounded-2xl font-black text-[11px] uppercase tracking-[0.3em] text-center hover:scale-105 transition-all shadow-2xl shadow-[#ff0068]/30 flex items-center justify-center gap-2"
                >
                  Inscreva-se <ChevronRight size={16} />
                </a>
              ) : (
                <Link
                  to={`/festival/${slugOrId}/register`}
                  onClick={onInscrevaseClick}
                  className="px-8 py-4 bg-brand-primary-strong text-white rounded-2xl font-black text-[11px] uppercase tracking-[0.3em] text-center hover:scale-105 transition-all shadow-2xl shadow-[#ff0068]/30 flex items-center justify-center gap-2"
                >
                  Inscreva-se <ChevronRight size={16} />
                </Link>
              )
            )}
            {!hasFormacoes && hasWorkshopsSection && (
              <button
                type="button"
                onClick={() => scrollToSection('workshops')}
                className="px-8 py-4 bg-brand-primary-strong text-white rounded-2xl font-black text-[11px] uppercase tracking-[0.3em] text-center hover:scale-105 transition-all shadow-2xl shadow-[#ff0068]/30 flex items-center justify-center gap-2"
              >
                Ver workshops <ChevronRight size={16} />
              </button>
            )}
            {hasFormacoes && (
              <Link
                to={`/festival/${slugOrId}/leaderboard`}
                className="px-8 py-4 bg-white border border-slate-200 text-slate-900 rounded-2xl font-black text-[11px] uppercase tracking-[0.3em] text-center hover:border-[#ff0068]/50 transition-all flex items-center justify-center gap-2"
              >
                <Trophy size={16} /> Resultados
              </Link>
            )}
          </div>
        </div>
        )}

        {/* Patrocinadores */}
        {Array.isArray(event.patrocinadores_config) && event.patrocinadores_config.filter((s: any) => s.logo_url).length > 0 && (
          <div className="space-y-4">
            <h2 className="text-2xl font-black uppercase tracking-tighter">Realização & Apoio</h2>
            <div className="bg-white border border-slate-200 rounded-3xl p-8">
              <div className="flex flex-wrap items-center justify-center gap-8">
                {event.patrocinadores_config
                  .filter((s: any) => s.logo_url)
                  .map((s: any, i: number) => {
                    const Img = (
                      <img
                        src={s.logo_url}
                        alt={s.nome || 'Patrocinador'}
                        className="h-12 md:h-16 max-w-[180px] object-contain opacity-90 hover:opacity-100 transition-opacity"
                      />
                    );
                    return s.link ? (
                      <a key={i} href={safeHttpUrl(s.link)} target="_blank" rel="noopener noreferrer" title={s.nome}>{Img}</a>
                    ) : (
                      <div key={i} title={s.nome}>{Img}</div>
                    );
                  })}
              </div>
            </div>
          </div>
        )}

        {/* Live YouTube */}
        {config?.url_live && (
          <div className="bg-gradient-to-r from-red-600/10 to-transparent border border-red-500/20 rounded-3xl p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 bg-red-600 rounded-2xl flex items-center justify-center shrink-0">
                <Youtube size={22} className="text-slate-900" />
              </div>
              <div>
                <div className="flex items-center gap-2 mb-0.5">
                  <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
                  <span className="text-[9px] font-black text-red-700 uppercase tracking-widest">Transmissão ao Vivo</span>
                </div>
                <p className="font-black text-slate-900 text-sm uppercase tracking-tight">Acompanhe o festival pelo YouTube</p>
              </div>
            </div>
            <a
              href={safeHttpUrl(config.url_live)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 px-6 py-3 bg-red-600 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest hover:scale-105 transition-all shadow-lg shadow-red-600/20 whitespace-nowrap"
            >
              <Radio size={14} /> Assistir Live <ExternalLink size={12} />
            </a>
          </div>
        )}

        {/* Informações e regras + FAQ — fim da página (padrão Guichê Web/Eventbrite) */}
        {showInfo && <EventInfoSection info={infoConfig} />}

        {/* Compartilhar */}
        <div className="space-y-4">
          <h2 className="text-2xl font-black uppercase tracking-tighter flex items-center gap-3">
            <Share2 size={22} className="text-brand-primary-ink" /> Compartilhar
          </h2>
          <div className="flex flex-wrap gap-3">
            <button
              onClick={handleShareWhatsapp}
              className="text-white flex items-center gap-2 px-5 py-3 bg-emerald-700 rounded-2xl font-black text-[10px] uppercase tracking-widest hover:scale-105 transition-all"
            >
              <WhatsAppIcon size={16} /> Enviar via WhatsApp
            </button>
            <button
              onClick={handleShareCopy}
              className="flex items-center gap-2 px-5 py-3 bg-white border border-slate-200 rounded-2xl font-black text-[10px] uppercase tracking-widest hover:bg-slate-100 transition-all"
            >
              {copied ? (<><Check size={16} className="text-emerald-700" /> Link copiado!</>) : (<><Copy size={16} /> Copiar link</>)}
            </button>
          </div>
          {hasSocial && (
            <div className="space-y-3 lg:hidden pt-2">
              <h2 className="text-[10px] font-black uppercase tracking-widest text-slate-600">Siga o evento</h2>
              <div className="flex flex-wrap gap-2">
                {social.instagram && (
                  <a aria-label="Instagram" title="Instagram" href={social.instagram} target="_blank" rel="noopener noreferrer"
                     className="inline-flex items-center justify-center w-10 h-10 rounded-full border border-slate-300 bg-white text-slate-700 hover:border-slate-500 hover:text-slate-900 transition-colors">
                    <Instagram size={18} />
                  </a>
                )}
                {social.facebook && (
                  <a aria-label="Facebook" title="Facebook" href={social.facebook} target="_blank" rel="noopener noreferrer"
                     className="inline-flex items-center justify-center w-10 h-10 rounded-full border border-slate-300 bg-white text-slate-700 hover:border-slate-500 hover:text-slate-900 transition-colors">
                    <Facebook size={18} />
                  </a>
                )}
                {social.tiktok && (
                  <a aria-label="TikTok" title="TikTok" href={social.tiktok} target="_blank" rel="noopener noreferrer"
                     className="inline-flex items-center justify-center w-10 h-10 rounded-full border border-slate-300 bg-white text-slate-700 hover:border-slate-500 hover:text-slate-900 transition-colors">
                    <TikTokIcon size={18} />
                  </a>
                )}
                {social.youtube && (
                  <a aria-label="YouTube" title="YouTube" href={social.youtube} target="_blank" rel="noopener noreferrer"
                     className="inline-flex items-center justify-center w-10 h-10 rounded-full border border-slate-300 bg-white text-slate-700 hover:border-slate-500 hover:text-slate-900 transition-colors">
                    <Youtube size={18} />
                  </a>
                )}
                {social.whatsapp && (
                  <a aria-label="WhatsApp" title="WhatsApp" href={social.whatsapp} target="_blank" rel="noopener noreferrer"
                     className="inline-flex items-center justify-center w-10 h-10 rounded-full border border-slate-300 bg-white text-slate-700 hover:border-slate-500 hover:text-slate-900 transition-colors">
                    <WhatsAppIcon size={18} />
                  </a>
                )}
                {social.website && (
                  <a aria-label="Site oficial" title="Site oficial" href={social.website} target="_blank" rel="noopener noreferrer"
                     className="inline-flex items-center justify-center w-10 h-10 rounded-full border border-slate-300 bg-white text-slate-700 hover:border-slate-500 hover:text-slate-900 transition-colors">
                    <Globe size={18} />
                  </a>
                )}
                {social.email && (
                  <a aria-label="E-mail" title="E-mail" href={social.email}
                     className="inline-flex items-center justify-center w-10 h-10 rounded-full border border-slate-300 bg-white text-slate-700 hover:border-slate-500 hover:text-slate-900 transition-colors">
                    <Mail size={18} />
                  </a>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Link redundante removido — politica_ingressos=EXTERNO acima ja
            renderiza o botao "Comprar Ingressos" quando aplicavel (#11) */}

        {/* Espaçador pra sticky bar não cobrir o último bloco */}
        {cartTotalQty > 0 && <div className="h-24" aria-hidden="true" />}
      </div>

      {/* Sticky bar do carrinho — aparece quando há ≥1 ingresso selecionado.
          Mostra qty + total de face; checkout exibe taxa/cupom (padrão Sympla). */}
      {cartTotalQty > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-[60] bg-white/95 backdrop-blur border-t border-[#ff0068]/30 shadow-[0_-8px_30px_rgba(15,23,42,0.12)]">
          <div className="max-w-6xl mx-auto px-4 sm:px-8 py-3 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-600">
                {cartTotalQty} ingresso{cartTotalQty === 1 ? '' : 's'}
              </p>
              <p className="text-lg font-black text-slate-900 tabular-nums leading-tight">
                R$ {formatPrecoBR(cartTotalBRL)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate(`/checkout-ingresso/${slugOrId}`, { state: { cart } })}
              className="inline-flex items-center gap-2 px-5 sm:px-7 py-3 bg-brand-primary-strong text-white rounded-xl text-xs font-black uppercase tracking-widest hover:scale-105 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0b0f] shrink-0 shadow-lg shadow-[#ff0068]/20"
            >
              {event.seat_map_enabled ? <Armchair size={14} /> : <Ticket size={14} />}
              {event.seat_map_enabled ? 'Escolher lugares' : 'Ir pro carrinho'} <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default PublicEventPage;
