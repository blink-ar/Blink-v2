import { getMerchantSeoSnippetPilot } from '../../shared/merchant-seo-snippet-pilot.js';
import { getBenefitBranchRestriction } from '../../shared/benefit-branch-restrictions.js';
import { getBenefitPercentage, getPromotionKind } from '../../shared/benefit-presentation.js';
import { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useParams, useNavigate, useLocation } from 'react-router-dom';
import { getInactiveMerchantDescription, getMerchantSeoAlternative } from '../../shared/merchant-seo-alternative.js';
import { Business, BankBenefit } from '../types';
import { fetchBusinessById, normalizeBusinesses } from '../services/api';
import { trackSelectBusiness, trackStartNavigation, trackViewBenefit } from '../analytics/intentTracking';
import { getBankAccent } from '../utils/bankColors';
import { useSEO } from '../hooks/useSEO';
import { SkeletonBusinessDetailPage } from '../components/skeletons';
import { useFavorites } from '../context/FavoritesContext';
import { useAuth } from '../contexts/AuthContext';
import { getMerchantSeoPath, parseMerchantSeoParam } from '../seo/merchantUrls';
import { formatLocalDateOnly, isBenefitActive } from '../utils/benefits';
import { buildBenefitPath } from '../utils/benefitIdentity';
import { getBenefitProviderDisplayName, getBenefitProviderSummary } from '../utils/benefitDisplay';
import BankLogo from '../components/BankLogos/BankLogo';
import { getOptimizedImageUrl } from '../utils/images';
import { hasInAppHistory } from '../utils/navigation';

const ALL_DAYS = ['lunes', 'martes', 'miércoles', 'miercoles', 'jueves', 'viernes', 'sábado', 'sabado', 'domingo'];
const DAY_ABBR: Record<string, string> = {
  lunes: 'L', martes: 'M', 'miércoles': 'X', miercoles: 'X',
  jueves: 'J', viernes: 'V', 'sábado': 'S', sabado: 'S', domingo: 'D',
};
const DAY_ORDER = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const DAY_FULL_LABEL: Record<string, string> = {
  L: 'Lunes',
  M: 'Martes',
  X: 'Miercoles',
  J: 'Jueves',
  V: 'Viernes',
  S: 'Sabado',
  D: 'Domingo',
};
const DAY_SHORT_LABEL: Record<string, string> = {
  L: 'Lun',
  M: 'Mar',
  X: 'Mie',
  J: 'Jue',
  V: 'Vie',
  S: 'Sab',
  D: 'Dom',
};
const DAY_TEXT_MAX_LENGTH = 24;

const isAllDays = (cuando?: string): boolean => {
  if (!cuando) return true;
  const lower = cuando.toLowerCase();
  const found = new Set(ALL_DAYS.filter(d => lower.includes(d)).map(d => DAY_ABBR[d]));
  return found.size >= 7;
};

const getActiveDays = (cuando?: string): Set<string> => {
  if (!cuando) return new Set(DAY_ORDER);
  const lower = cuando.toLowerCase();
  return new Set(ALL_DAYS.filter(d => lower.includes(d)).map(d => DAY_ABBR[d]));
};


const formatDistanceText = (business: Business): string => {
  if (business.distance === undefined || business.distance === null) {
    return business.hasOnline ? 'Online' : '';
  }
  const km = business.distance;
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1)} km`;
};

const isBenefitAvailableToday = (b: BankBenefit): boolean => {
  const names = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const todayAbbr = DAY_ABBR[names[new Date().getDay()]] || '';
  return isAllDays(b.cuando) || getActiveDays(b.cuando).has(todayAbbr);
};

const hasPercentDiscount = (benefit: BankBenefit): boolean => {
  const discount = getBenefitPercentage(benefit);
  return !!(discount && discount > 0);
};

const normalizeValidityDate = (validUntil?: string | null): string => {
  if (!validUntil) return 'SIN_VIGENCIA';
  const trimmed = String(validUntil).trim();
  if (!trimmed) return 'SIN_VIGENCIA';

  const slashMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slashMatch) {
    const [, day, month, year] = slashMatch;
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? trimmed.toLowerCase() : formatLocalDateOnly(parsed);
};

const getInstallmentValiditySignature = (benefit: BankBenefit): string => {
  const orderedDays = DAY_ORDER.filter((day) => getInstallmentRowDays(benefit).has(day));
  return `${orderedDays.join(',')}::${normalizeValidityDate(benefit.validUntil)}`;
};

const getInstallmentRowDays = (benefit: BankBenefit): Set<string> => {
  if (!benefit.cuando) return new Set(DAY_ORDER);
  return isAllDays(benefit.cuando) ? new Set(DAY_ORDER) : getActiveDays(benefit.cuando);
};

const formatInstallmentDays = (days: Set<string>): string => {
  const ordered = DAY_ORDER.filter((day) => days.has(day));
  const full = ordered.map((day) => DAY_FULL_LABEL[day]).join(' ');
  if (full.length <= DAY_TEXT_MAX_LENGTH) return full;
  return ordered.map((day) => DAY_SHORT_LABEL[day]).join(' ');
};

const INITIAL_SHOW = 2;

type ViewMode = 'por-beneficio' | 'sucursal' | null;

const MERCHANT_BOOTSTRAP_ELEMENT_ID = 'blink-merchant-bootstrap';

const readMerchantBootstrap = (merchantId: string): Business | null => {
  if (!merchantId || typeof document === 'undefined') return null;

  const element = document.getElementById(MERCHANT_BOOTSTRAP_ELEMENT_ID);
  if (!element?.textContent) return null;

  try {
    const payload = JSON.parse(element.textContent) as {
      merchantId?: unknown;
      business?: Partial<Business>;
    };
    const business = payload.business;
    if (
      payload.merchantId !== merchantId ||
      business?.id !== merchantId ||
      typeof business.name !== 'string' ||
      !Array.isArray(business.location) ||
      !Array.isArray(business.benefits)
    ) {
      return null;
    }

    return normalizeBusinesses([business], { includeExpired: true })[0] || null;
  } catch {
    return null;
  }
};


function BusinessDetailPage() {
  const { id, slugId } = useParams<{ id?: string; slugId?: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const passedBusiness = (location.state as { business?: Business } | null)?.business;
  const parsedSeoParam = parseMerchantSeoParam(slugId);
  const routeMerchantId = parsedSeoParam?.merchantId || id || '';
  const routePassedBusiness = passedBusiness && (!routeMerchantId || passedBusiness.id === routeMerchantId)
    ? passedBusiness
    : null;
  const bootstrapBusiness = useMemo(
    () => readMerchantBootstrap(routeMerchantId),
    [routeMerchantId],
  );
  const initialBusiness = routePassedBusiness || bootstrapBusiness;
  const [business, setBusiness] = useState<Business | null>(initialBusiness || null);
  const [loading, setLoading] = useState(!initialBusiness);
  const [error, setError] = useState<string | null>(null);
  const businessViewSignatureRef = useRef('');
  const containerRef = useRef<HTMLDivElement>(null);
  const isScrollingRef = useRef(false);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const businessCategory = business?.category?.toLowerCase() || 'comercios';
  const merchantSeoAlternative = getMerchantSeoAlternative(businessCategory);
  const routePath = slugId && parsedSeoParam
    ? `/comercios/${slugId}`
    : routeMerchantId
      ? `/business/${routeMerchantId}`
      : '/business';
  const canonicalBusinessPath = business ? getMerchantSeoPath({ id: business.id, name: business.name }) : routePath;

  const [viewMode, setViewMode] = useState<ViewMode>(null);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [filterToday, setFilterToday] = useState(false);
  const { isFavorite, toggleFavorite } = useFavorites();
  const { isAuthenticated } = useAuth();

  const sortedBenefits = useMemo(() => {
    if (!business) return [];
    return [...business.benefits].sort((a, b) => {
      const dA = getBenefitPercentage(a) || 0;
      const dB = getBenefitPercentage(b) || 0;
      if (dB !== dA) return dB - dA;
      return (b.installments || 0) - (a.installments || 0);
    });
  }, [business]);

  const { activeBenefits, pastBenefits } = useMemo(() => {
    const now = new Date();
    return sortedBenefits.reduce(
      (groups, benefit) => {
        if (isBenefitActive(benefit, now)) {
          groups.activeBenefits.push(benefit);
        } else {
          groups.pastBenefits.push(benefit);
        }
        return groups;
      },
      {
        activeBenefits: [] as BankBenefit[],
        pastBenefits: [] as BankBenefit[],
      },
    );
  }, [sortedBenefits]);

  const activeBenefitCount = activeBenefits.length;
  const pastBenefitCount = pastBenefits.length;

  const topInstallmentGroupsByBank = useMemo(() => {
    const byBank = new Map<string, BankBenefit[]>();

    activeBenefits.forEach((benefit) => {
      const count = benefit.installments || 0;
      if (count <= 0 || hasPercentDiscount(benefit)) return;

      const bank = getBenefitProviderDisplayName(benefit);
      if (!byBank.has(bank)) byBank.set(bank, []);
      byBank.get(bank)!.push(benefit);
    });

    return [...byBank.entries()]
      .sort((left, right) => left[0].localeCompare(right[0]))
      .flatMap(([bankName, benefits]) => {
        const orderedByInstallments = [...benefits].sort((a, b) => (b.installments || 0) - (a.installments || 0));
        const maxInstallments = orderedByInstallments[0]?.installments || 0;
        if (maxInstallments <= 0) return [];

        const topBenefits = orderedByInstallments.filter((benefit) => (benefit.installments || 0) === maxInstallments);
        const topSignatures = new Set(topBenefits.map((benefit) => getInstallmentValiditySignature(benefit)));

        const selectedBenefits = [...topBenefits];
        orderedByInstallments.forEach((benefit) => {
          const count = benefit.installments || 0;
          if (count === maxInstallments) return;
          const signature = getInstallmentValiditySignature(benefit);
          if (topSignatures.has(signature)) return;
          selectedBenefits.push(benefit);
        });

        return selectedBenefits.map((benefit) => ({
          bankName,
          count: benefit.installments || 0,
          benefits: [benefit],
        }));
      })
      .sort((left, right) => right.count - left.count || left.bankName.localeCompare(right.bankName));
  }, [activeBenefits]);

  const topInstallmentGroupsByAmount = useMemo(() => {
    const byAmount = new Map<number, { count: number; benefits: BankBenefit[] }>();

    topInstallmentGroupsByBank.forEach(({ count, benefits }) => {
      const current = byAmount.get(count);
      if (!current) {
        byAmount.set(count, { count, benefits: [...benefits] });
        return;
      }

      current.benefits.push(...benefits);
    });

    return [...byAmount.entries()]
      .sort((left, right) => right[0] - left[0])
      .map(([count, entry]) => ({ count, benefits: entry.benefits }));
  }, [topInstallmentGroupsByBank]);

  const snippet = business
    ? getMerchantSeoSnippetPilot(business.id, business.name, activeBenefits)
    : null;
  useSEO({
    title: snippet?.title ?? (business
      ? `${business.name}: descuentos y beneficios bancarios | Blink`
      : 'Beneficios por comercio | Blink'),
    description: snippet?.description ?? (business
      ? activeBenefitCount > 0
        ? `${activeBenefitCount} beneficios activos en ${business.name} para ${businessCategory} en Argentina.`
        : getInactiveMerchantDescription(business.name)
      : 'Consulta descuentos, topes y condiciones por comercio en Blink.'),
    path: canonicalBusinessPath,
    type: 'article',
    structuredData: business
      ? {
          '@context': 'https://schema.org',
          '@type': 'LocalBusiness',
          name: business.name,
          image: business.image || undefined,
          address: business.location[0]?.formattedAddress
            ? {
                '@type': 'PostalAddress',
                streetAddress: business.location[0].formattedAddress,
                addressCountry: 'AR',
              }
            : undefined,
        }
      : undefined,
  });

  useEffect(() => {
    // Paint SSR immediately, but always revalidate: CDN HTML can outlive a benefit.
    // Canonical navigation carries fresh API data; never replace it with old SSR.
    const fallbackBusiness = routePassedBusiness || bootstrapBusiness;
    if (fallbackBusiness) {
      setBusiness(fallbackBusiness);
      setError(null);
      setLoading(false);
    }

    let cancelled = false;

    const load = async () => {
      if (!routeMerchantId) {
        setBusiness(null);
        setError('Comercio no encontrado');
        setLoading(false);
        return;
      }

      try {
        setLoading(!fallbackBusiness);
        setError(null);
        if (!fallbackBusiness) {
          setBusiness(null);
        }

        const resolvedBusiness = await fetchBusinessById(routeMerchantId, { includeExpired: true });
        if (cancelled) return;

        if (resolvedBusiness) {
          setBusiness(resolvedBusiness);
        } else if (!fallbackBusiness) {
          setError('Comercio no encontrado');
        }
      } catch {
        if (cancelled) return;
        if (!fallbackBusiness) {
          setBusiness(null);
          setError('Error al cargar');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();
    return () => { cancelled = true; };
  }, [bootstrapBusiness, routeMerchantId, routePassedBusiness]);

  useEffect(() => {
    if (!business) return;

    const canonicalPath = getMerchantSeoPath({ id: business.id, name: business.name });
    if (location.pathname === canonicalPath) return;

    navigate(canonicalPath, { replace: true, state: { business } });
  }, [business, location.pathname, navigate]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onScroll = () => {
      isScrollingRef.current = true;
      clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = setTimeout(() => { isScrollingRef.current = false; }, 300);
    };
    container.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', onScroll);
      clearTimeout(scrollTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!business) return;
    const signature = `${business.id}|business_detail`;
    if (businessViewSignatureRef.current === signature) return;
    businessViewSignatureRef.current = signature;
    trackSelectBusiness({ source: 'business_detail_page', businessId: business.id, category: business.category });
  }, [business]);

  const groupedBenefits = useMemo(() => {
    return activeBenefits
      .filter((b) => {
        const discount = getBenefitPercentage(b) || 0;
        return !((b.installments ?? 0) > 0 && discount === 0);
      })
      .reduce((acc, benefit) => {
        const bank = getBenefitProviderDisplayName(benefit);
        if (!acc[bank]) acc[bank] = [];
        acc[bank].push(benefit);
        return acc;
      }, {} as Record<string, BankBenefit[]>);
  }, [activeBenefits]);

  const filteredGroupedBenefits = useMemo(() => {
    if (!filterToday) return groupedBenefits;
    const result: Record<string, BankBenefit[]> = {};
    for (const [bank, benefits] of Object.entries(groupedBenefits)) {
      const filtered = benefits.filter(isBenefitAvailableToday);
      if (filtered.length > 0) result[bank] = filtered;
    }
    return result;
  }, [groupedBenefits, filterToday]);

  const filteredSortedBenefits = useMemo(
    () => filterToday ? activeBenefits.filter(isBenefitAvailableToday) : activeBenefits,
    [activeBenefits, filterToday],
  );


  const handleBenefitSelect = (selectedBenefit: BankBenefit, position: number) => {
    if (!business || isScrollingRef.current) return;
    const selectedIndex = business.benefits.indexOf(selectedBenefit);
    if (selectedIndex < 0) return;
    trackViewBenefit({ source: 'business_detail_benefit_list', benefitId: `${business.id}:${selectedIndex}`, businessId: business.id, category: business.category, position });
    navigate(buildBenefitPath(business.id, selectedBenefit, selectedIndex), { state: { business } });
  };

  const handleBack = () => {
    // Direct/deep link (e.g. coming up from a shared benefit URL): go to the
    // search page instead of leaving the app.
    if (hasInAppHistory()) navigate(-1);
    else navigate('/search', { replace: true });
  };

  const handleOpenMap = () => {
    if (!business) return;
    trackStartNavigation({ source: 'business_detail_page', destinationBusinessId: business.id, provider: 'in_app_map' });
    navigate(`/map?business=${business.id}`);
  };

  const toggleGroup = (bankName: string) => {
    if (isScrollingRef.current) return;
    setExpandedGroups(prev => ({ ...prev, [bankName]: !prev[bankName] }));
  };

  if (loading) return <SkeletonBusinessDetailPage />;

  if (error || !business) {
    return (
      <div className="min-h-screen bg-blink-bg flex flex-col items-center justify-center gap-4 px-6">
        <div className="w-16 h-16 rounded-2xl bg-blink-border flex items-center justify-center">
          <span className="material-symbols-outlined text-blink-muted" style={{ fontSize: 32 }}>storefront_off</span>
        </div>
        <p className="font-semibold text-blink-ink">{error || 'No encontrado'}</p>
        <button onClick={handleBack} className="text-primary font-medium text-sm">← Volver</button>
      </div>
    );
  }

  const distanceText = formatDistanceText(business);
  const branchCount = business.location.length;
  const branchLabel = branchCount > 1 ? `${branchCount} sucursales` : branchCount === 1 ? '1 sucursal' : '';

  return (
    <div className="flex h-[100dvh] flex-col bg-blink-bg font-body text-blink-ink lg:h-auto lg:min-h-[calc(100dvh-64px)]">
      <div className="flex min-h-0 flex-1 flex-col lg:mx-auto lg:grid lg:w-full lg:max-w-7xl lg:grid-cols-[360px_minmax(0,1fr)] lg:gap-8 lg:px-8 lg:py-8">

      {/* ── Header ── */}
      <header className="flex-shrink-0 bg-white lg:sticky lg:top-24 lg:self-start lg:overflow-hidden lg:rounded-2xl lg:border lg:border-blink-border lg:shadow-soft" style={{ borderBottom: '1px solid #E8E6E1' }}>

        {/* Top row */}
        <div className="flex items-center gap-3 px-4 py-4">
          <button
            onClick={handleBack}
            className="flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-full active:bg-gray-100 transition-colors"
          >
            <span className="material-symbols-outlined text-blink-ink" style={{ fontSize: 22 }}>arrow_back</span>
          </button>

          <div
            className="flex-shrink-0 w-[64px] h-[64px] rounded-2xl bg-white flex items-center justify-center overflow-hidden"
            style={{ boxShadow: '0 2px 12px rgba(0,0,0,0.10)', border: '1px solid #E8E6E1' }}
          >
            {business.image ? (
              <img alt={business.name} className="w-full h-full object-cover" src={getOptimizedImageUrl(business.image, { width: 160 })} decoding="async" referrerPolicy="no-referrer" />
            ) : (
              <span className="font-black text-2xl text-blink-muted">{business.name?.charAt(0)}</span>
            )}
          </div>

          <div className="flex-1 min-w-0">
            <h1 className="font-bold text-[17px] text-blink-ink leading-tight truncate">{business.name}</h1>
            <p className="text-xs text-blink-muted capitalize mt-0.5">{business.category || 'Comercio'}</p>
            <div className="flex items-center gap-1.5 mt-1.5">
              <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${activeBenefitCount > 0 ? 'bg-green-500' : 'bg-amber-500'}`} />
              <span className="text-xs font-medium text-blink-muted">
                {activeBenefitCount > 0
                  ? `${activeBenefitCount} beneficio${activeBenefitCount !== 1 ? 's' : ''} activo${activeBenefitCount !== 1 ? 's' : ''}`
                  : 'Sin beneficios activos'}
              </span>
            </div>
          </div>

          <button
            className="flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-full active:bg-gray-100 transition-colors"
            onClick={() => {
              if (!isAuthenticated) {
                navigate('/login');
                return;
              }
              toggleFavorite(business);
            }}
            aria-label={
              !isAuthenticated
                ? 'Iniciá sesión para guardar'
                : isFavorite(business.id)
                  ? 'Quitar de guardados'
                  : 'Guardar'
            }
          >
            <span
              className="material-symbols-outlined"
              style={{
                fontSize: 24,
                color: isFavorite(business.id) ? '#ef4444' : '#9ca3af',
                fontVariationSettings: isFavorite(business.id) ? "'FILL' 1" : "'FILL' 0",
              }}
            >
              favorite
            </span>
          </button>

        </div>

        {/* Filter pills */}
        <div className="w-full overflow-x-auto no-scrollbar py-3 px-4" style={{ borderTop: '1px solid #E8E6E1' }}>
          <div className="flex gap-2 min-w-max items-center">
            <button
              onClick={() => setFilterToday(f => !f)}
              aria-pressed={filterToday}
              className={`flex items-center h-9 gap-1.5 px-3 rounded-xl text-sm font-medium transition-all duration-150 active:scale-95 ${
                filterToday
                  ? 'bg-primary text-white'
                  : 'bg-blink-bg border border-blink-border text-blink-ink'
              }`}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>today</span>
              Hoy
            </button>
            <button
              onClick={() => setViewMode(v => v === 'por-beneficio' ? null : 'por-beneficio')}
              className={`flex items-center h-9 gap-1.5 px-3 rounded-xl text-sm font-medium transition-all duration-150 active:scale-95 ${
                viewMode === 'por-beneficio'
                  ? 'bg-primary text-white'
                  : 'bg-blink-bg border border-blink-border text-blink-ink'
              }`}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>visibility</span>
              Por beneficio
            </button>
            <button
              onClick={() => setViewMode(v => v === 'sucursal' ? null : 'sucursal')}
              className={`flex items-center h-9 gap-1.5 px-3 rounded-xl text-sm font-medium transition-all duration-150 active:scale-95 ${
                viewMode === 'sucursal'
                  ? 'bg-primary text-white'
                  : 'bg-blink-bg border border-blink-border text-blink-ink'
              }`}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>storefront</span>
              Sucursal
            </button>
          </div>
        </div>
      </header>

{/* ── Content ── */}
      <main
        ref={containerRef}
        className="flex-1 overflow-y-auto pb-4 lg:min-w-0 lg:overflow-visible lg:pb-0"
        style={{ overscrollBehavior: 'contain' }}
      >

        {filterToday && (
          <div className="mx-4 mt-3 rounded-2xl border border-blink-border bg-white p-4" role="status">
            <p className="text-sm text-blink-muted">
              {filteredSortedBenefits.length} de {activeBenefitCount} beneficios activos disponibles hoy.
            </p>
            {filteredSortedBenefits.length === 0 && (
              <>
                <p className="mt-2 text-sm font-semibold text-blink-ink">No hay beneficios disponibles para hoy.</p>
                <button onClick={() => setFilterToday(false)} className="mt-3 text-sm font-semibold text-primary underline underline-offset-2">
                  Ver todos los beneficios activos
                </button>
              </>
            )}
          </div>
        )}

        {/* Grouped by bank — default view */}
        {viewMode !== 'por-beneficio' && viewMode !== 'sucursal' && (
          <div className="space-y-3 pt-3 px-4">

            {Object.entries(filteredGroupedBenefits).map(([bankName, bankBenefits]) => {
              const accent = getBankAccent(bankName);
              const expanded = expandedGroups[bankName];
              const visible = expanded ? bankBenefits : bankBenefits.slice(0, INITIAL_SHOW);
              const hiddenCount = bankBenefits.length - INITIAL_SHOW;

              return (
                <div
                  key={bankName}
                  className="bg-white rounded-2xl overflow-hidden"
                  style={{ border: '1px solid #E8E6E1', boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}
                >
                  {/* Bank section header */}
                  <div className="flex items-center gap-2.5 px-4 py-3" style={{ background: accent.bg }}>
                    <BankLogo bankName={bankName} size={28} />
                    <span className="font-bold text-[13px] tracking-wide uppercase" style={{ color: accent.text }}>
                      {bankName}
                    </span>
                  </div>

                  {/* Benefit rows */}
                  {visible.map((benefit, i) => {
                    const discount = getBenefitPercentage(benefit);
                    const hasDiscount = !!(discount && discount > 0);
                    const hasInstallments = !hasDiscount && (benefit.installments ?? 0) > 0;
                    const allDays = isAllDays(benefit.cuando);
                    const activeDays = !allDays ? getActiveDays(benefit.cuando) : new Set<string>();
                    const benefitIdx = business.benefits.indexOf(benefit);
                    const providerSummary = getBenefitProviderSummary(benefit);
                    const minPurchase = benefit.minimumPurchaseAmount?.amount ?? null;
                    const restriction = benefit.branchRestriction ?? getBenefitBranchRestriction(benefit);
                    const offerLocationLabel = restriction
                      ? [restriction.payment, restriction.branches.length ? restriction.branches.join(' · ') : 'Sucursales por confirmar'].join(' • ')
                      : [distanceText, branchLabel].filter(Boolean).join(' • ');

                    return (
                      <div
                        key={`${bankName}-${i}`}
                        onClick={() => { if (benefitIdx >= 0) handleBenefitSelect(benefit, benefitIdx + 1); }}
                        className="px-4 py-4 cursor-pointer active:bg-gray-50 transition-colors"
                        style={{ borderTop: '1px solid #E8E6E1' }}
                      >
                        <div className="flex items-start gap-2">

                          {/* Left content */}
                          <div className="flex-1 min-w-0">
                            <p className="font-bold text-[15px] text-blink-ink leading-tight mb-1">
                              {benefit.benefit || benefit.cardName}
                            </p>

                            {offerLocationLabel && (
                              <div className="flex items-center gap-1 mb-1">
                                <span className="material-symbols-outlined text-blink-muted" style={{ fontSize: 12 }}>location_on</span>
                                <span className="text-xs text-blink-muted">
                                  {offerLocationLabel}
                                </span>
                              </div>
                            )}

                            {benefit.cardName && (
                              <p className="text-xs text-blink-muted mb-2">{benefit.cardName}</p>
                            )}

                            <div className="flex items-center gap-1.5 flex-wrap">
                              <BankLogo bankName={bankName} size={18} />

                              {providerSummary && (
                                <span
                                  className="text-[10px] font-bold px-1.5 py-0.5 rounded-md border"
                                  style={{ background: 'transparent', borderColor: accent.border, color: accent.text }}
                                >
                                  {providerSummary}
                                </span>
                              )}

                              {allDays ? (
                                <span
                                  className="text-[10px] font-bold px-1.5 py-0.5 rounded-md uppercase tracking-wide"
                                  style={{ border: '1px solid #DC2626', color: '#DC2626' }}
                                >
                                  Todos los días
                                </span>
                              ) : activeDays.size > 0 ? (
                                <div className="flex gap-0.5">
                                  {DAY_ORDER.map(d => (
                                    <span
                                      key={d}
                                      className="w-[18px] h-[18px] rounded-full flex items-center justify-center text-[8px] font-bold"
                                      style={
                                        activeDays.has(d)
                                          ? { background: accent.text, color: '#fff' }
                                          : { background: '#F3F4F6', color: '#9CA3AF' }
                                      }
                                    >
                                      {d}
                                    </span>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                          </div>

                          {/* Right content */}
                          <div className="flex items-center gap-0.5 flex-shrink-0">
                            <div className="text-right">
                              {hasDiscount ? (
                                <>
                                  <p className="font-black text-[26px] leading-tight text-blink-ink">{discount}%</p>
                                  <p className="text-[11px] text-blink-muted -mt-0.5">{getPromotionKind(benefit) === 'reintegro' ? 'de reintegro' : 'de ahorro'}</p>
                                  {benefit.tope && !String(benefit.tope).toUpperCase().includes('SIN TOPE') && (
                                    <p className="text-[10px] text-blink-muted mt-0.5 leading-tight">
                                      Tope: {benefit.tope}
                                    </p>
                                  )}
                                </>
                              ) : hasInstallments ? (
                                <>
                                  <p className="font-black text-[22px] leading-tight text-blink-ink">{benefit.installments}</p>
                                  <p className="text-[11px] text-primary font-semibold -mt-0.5">cuotas sin int.</p>
                                </>
                              ) : (
                                <p className="text-xs font-medium text-blink-muted max-w-[80px] text-right leading-tight">
                                  {benefit.rewardRate}
                                </p>
                              )}
                              {minPurchase !== null && (
                                <p className="text-[10px] text-blink-muted mt-0.5 leading-tight">
                                  Mín: ${minPurchase.toLocaleString('es-AR')}
                                </p>
                              )}
                            </div>
                            <span className="material-symbols-outlined text-blink-muted" style={{ fontSize: 18 }}>chevron_right</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {/* Expand button */}
                  {!expanded && hiddenCount > 0 && (
                    <button
                      onClick={() => toggleGroup(bankName)}
                      className="w-full py-3 text-sm font-semibold flex items-center justify-center gap-1"
                      style={{ color: '#DC2626', borderTop: '1px solid #E8E6E1' }}
                    >
                      Ver otros {hiddenCount} beneficio{hiddenCount !== 1 ? 's' : ''} ↓
                    </button>
                  )}
                </div>
              );
            })}

            {/* Installment group — one card, one row per tier */}
            {!!topInstallmentGroupsByAmount.length && !filterToday && (
              <div
                className="bg-white rounded-2xl overflow-hidden"
                style={{ border: '1px solid #E8E6E1', boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}
              >
                <div className="flex items-center gap-2.5 px-4 py-3" style={{ background: '#EEF2FF' }}>
                  <div
                    className="w-7 h-7 rounded-md flex items-center justify-center text-[9px] font-black text-white flex-shrink-0"
                    style={{ background: '#4338CA' }}
                  >
                    CI
                  </div>
                  <span className="font-bold text-[13px] tracking-wide uppercase" style={{ color: '#4338CA' }}>
                    Cuotas sin interés
                  </span>
                </div>

                {topInstallmentGroupsByAmount.map(({ count, benefits }) => {
                  return (
                    <div
                      key={`tier-${count}`}
                      className="px-4 py-4"
                      style={{ borderTop: '1px solid #E8E6E1' }}
                    >
                      <p className="font-bold text-[15px] text-blink-ink leading-tight mb-2.5">
                        hasta {count} cuotas sin interés
                      </p>
                      <div className="flex flex-col gap-2">
                        {benefits.map((benefit, i) => {
                          const benefitIdx = business.benefits.indexOf(benefit);
                          const daySet = getInstallmentRowDays(benefit);
                          const allDays = isAllDays(benefit.cuando);
                          const providerName = getBenefitProviderDisplayName(benefit);
                          const providerSummary = getBenefitProviderSummary(benefit);

                          return (
                            <button
                              key={`tier-${count}-bank-${i}`}
                              onClick={() => { if (benefitIdx >= 0) handleBenefitSelect(benefit, benefitIdx + 1); }}
                              className="rounded-lg border border-[#E8E6E1] bg-white px-2.5 py-2 text-left transition-all"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="min-w-0 flex items-center gap-2 flex-wrap">
                                    <BankLogo bankName={providerName} size={20} />
                                    {providerSummary && (
                                      <span
                                        className="text-[9px] font-bold px-1.5 py-0.5 rounded-md border"
                                        style={{ background: 'transparent', borderColor: getBankAccent(providerName).border, color: getBankAccent(providerName).text }}
                                      >
                                        {providerSummary}
                                      </span>
                                    )}
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      {allDays ? (
                                        <span className="text-[10px] font-bold text-[#DC2626]">
                                          Todos los días
                                        </span>
                                      ) : (
                                        <span className="text-[10px] text-blink-muted">
                                          {formatInstallmentDays(daySet)}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <span
                                    className="px-2 py-0.5 rounded-md border border-[#C7D2FE] text-[10px] font-bold text-[#4338CA] flex-shrink-0"
                                  >
                                    Ver
                                  </span>
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Por beneficio — flat sorted list */}
        {viewMode === 'por-beneficio' && (
          <div className="space-y-2 pt-3 px-4">
            {filteredSortedBenefits.map((benefit, idx) => {
              const discount = getBenefitPercentage(benefit);
              const hasDiscount = !!(discount && discount > 0);
              const hasInstallments = !hasDiscount && (benefit.installments ?? 0) > 0;
              const providerName = getBenefitProviderDisplayName(benefit);
              const providerSummary = getBenefitProviderSummary(benefit);
              const accent = getBankAccent(providerName);
              const benefitIdx = business.benefits.indexOf(benefit);

              return (
                <div
                  key={`flat-${idx}`}
                  onClick={() => { if (benefitIdx >= 0) handleBenefitSelect(benefit, idx + 1); }}
                  className="bg-white rounded-xl px-4 py-3.5 flex items-center justify-between cursor-pointer active:scale-[0.98] transition-all"
                  style={{ border: '1px solid #E8E6E1', boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <BankLogo bankName={providerName} size={24} />
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-blink-ink leading-tight truncate">
                        {benefit.benefit || benefit.cardName}
                      </p>
                      {providerSummary && (
                        <span
                          className="inline-block text-[9px] font-bold px-1.5 py-0.5 rounded-md border mt-1"
                          style={{ background: 'transparent', borderColor: accent.border, color: accent.text }}
                        >
                          {providerSummary}
                        </span>
                      )}
                      {benefit.tope && !String(benefit.tope).toUpperCase().includes('SIN TOPE') && (
                        <p className="text-[10px] text-blink-muted mt-0.5">{benefit.tope}</p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 flex-shrink-0 ml-2">
                    <div className="text-right">
                      {hasDiscount ? (
                        <p className="font-bold text-base text-blink-ink">{discount}%</p>
                      ) : hasInstallments ? (
                        <p className="font-bold text-sm text-primary">{benefit.installments} cuotas</p>
                      ) : (
                        <p className="text-xs text-blink-muted">{benefit.rewardRate}</p>
                      )}
                    </div>
                    <span className="material-symbols-outlined text-blink-muted" style={{ fontSize: 16 }}>chevron_right</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {viewMode !== 'sucursal' && activeBenefitCount === 0 && (
          <section
            className="mx-4 mt-3 bg-white rounded-2xl p-4"
            style={{ border: '1px solid #E8E6E1', boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}
          >
            <p className="text-sm font-semibold text-blink-ink">No hay descuentos activos ahora</p>
            {pastBenefitCount > 0 && (
              <p className="text-xs text-blink-muted mt-1">
                También podés revisar promociones anteriores de {business.name}.
              </p>
            )}
            <Link to={merchantSeoAlternative.href} className="mt-2 inline-block text-sm font-semibold text-primary">
              {merchantSeoAlternative.label}
            </Link>
          </section>
        )}

        {viewMode !== 'sucursal' && pastBenefits.length > 0 && (
          <section className="space-y-2 pt-3 px-4">
            <h2 className="font-semibold text-base text-gray-400">Beneficios anteriores</h2>
            {pastBenefits.map((benefit, idx) => {
              const discount = getBenefitPercentage(benefit);
              const hasDiscount = !!(discount && discount > 0);
              const hasInstallments = !hasDiscount && (benefit.installments ?? 0) > 0;
              const benefitIdx = business.benefits.indexOf(benefit);
              const providerName = getBenefitProviderDisplayName(benefit);
              const providerSummary = getBenefitProviderSummary(benefit);

              return (
                <div
                  key={`past-${benefit.bankName}-${idx}`}
                  onClick={() => { if (benefitIdx >= 0) handleBenefitSelect(benefit, activeBenefitCount + idx + 1); }}
                  className="bg-gray-50 rounded-xl px-4 py-3.5 flex items-center justify-between cursor-pointer active:scale-[0.98] transition-all"
                  style={{ border: '1px solid #E8E6E1', filter: 'grayscale(0.6)', opacity: 0.7 }}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <BankLogo bankName={providerName} size={24} />
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-gray-500 leading-tight truncate">
                        {benefit.benefit || benefit.cardName}
                      </p>
                      {providerSummary && (
                        <span className="inline-block text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-gray-100 text-gray-400 border border-gray-200 mt-1">
                          {providerSummary}
                        </span>
                      )}
                      <p className="text-[10px] text-gray-400 mt-0.5">
                        {benefit.validUntil ? `Venció: ${benefit.validUntil}` : 'Promoción anterior'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 flex-shrink-0 ml-2">
                    <div className="text-right">
                      {hasDiscount ? (
                        <p className="font-bold text-base text-gray-400">{discount}%</p>
                      ) : hasInstallments ? (
                        <p className="font-bold text-sm text-gray-400">{benefit.installments} cuotas</p>
                      ) : (
                        <p className="text-xs text-gray-400">{benefit.rewardRate}</p>
                      )}
                    </div>
                    <span className="material-symbols-outlined text-gray-400" style={{ fontSize: 16 }}>chevron_right</span>
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {/* Sucursal — map CTA */}
        {viewMode === 'sucursal' && (
          <div className="flex flex-col items-center gap-5 pt-14 px-6">
            <div className="w-20 h-20 rounded-2xl bg-indigo-50 flex items-center justify-center">
              <span className="material-symbols-outlined text-primary" style={{ fontSize: 40 }}>map</span>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-lg text-blink-ink mb-1">
                {branchCount} sucursal{branchCount !== 1 ? 'es' : ''}
              </h3>
              <p className="text-sm text-blink-muted">Encontrá la sucursal más cercana</p>
            </div>
            <button
              onClick={handleOpenMap}
              className="w-full text-white font-semibold py-4 rounded-2xl text-base active:scale-[0.98] transition-all flex items-center justify-center gap-2"
              style={{ background: 'linear-gradient(135deg, #6366F1 0%, #818CF8 100%)', boxShadow: '0 4px 16px rgba(99,102,241,0.30)' }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 20 }}>location_on</span>
              Ver en el mapa
            </button>
          </div>
        )}

      </main>
      </div>
    </div>
  );
}

export default BusinessDetailPage;
