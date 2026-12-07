import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BusinessDetailPage from '../BusinessDetailPage';
import { Business } from '../../types';
import { fetchBusinessById } from '../../services/api';
import { useSEO } from '../../hooks/useSEO';
import { MemoryRouter } from 'react-router-dom';

const TEST_SYSTEM_TIME = new Date('2026-05-15T12:00:00.000Z');
const EXPIRED_VALID_UNTIL = '2020-01-01';
const ACTIVE_VALID_UNTIL = '2026-06-30';
const EARLIER_ACTIVE_VALID_UNTIL = '2026-05-31';

const routerMocks = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockUseLocation: vi.fn(),
  mockUseParams: vi.fn()
}));

vi.mock('../../services/api', () => ({
  fetchBusinessById: vi.fn(),
  normalizeBusinesses: vi.fn((businesses: Business[]) => businesses)
}));

vi.mock('../../analytics/intentTracking', () => ({
  trackSelectBusiness: vi.fn(),
  trackStartNavigation: vi.fn(),
  trackViewBenefit: vi.fn()
}));

vi.mock('../../hooks/useSEO', () => ({
  useSEO: vi.fn()
}));

vi.mock('../../context/FavoritesContext', () => ({
  useFavorites: () => ({
    isFavorite: vi.fn(() => false),
    toggleFavorite: vi.fn(),
    favorites: [],
    requiresAuth: false
  })
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    user: { id: 'test-user', name: 'Test', email: 'test@example.com' }
  })
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useParams: () => routerMocks.mockUseParams(),
    useNavigate: () => routerMocks.mockNavigate,
    useLocation: routerMocks.mockUseLocation
  };
});

const mockBusiness: Business = {
  id: 'merchant_69a6f741b7ff0ecb9e33cf58',
  name: 'Mostaza',
  category: 'gastronomia',
  description: 'Fast food',
  rating: 4.4,
  location: [
    {
      lat: -34.6,
      lng: -58.38,
      formattedAddress: 'Store 1',
      source: 'address',
      provider: 'google',
      confidence: 1,
      raw: 'Store 1',
      updatedAt: '2026-04-20T00:00:00.000Z'
    }
  ],
  image: 'https://cdn.example.com/mostaza.jpg',
  benefits: [
    {
      bankName: 'BBVA',
      cardName: 'Visa',
      benefit: '20% OFF',
      rewardRate: '20%',
      color: '#000000',
      icon: 'credit_card'
    }
  ]
};

describe('BusinessDetailPage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(TEST_SYSTEM_TIME);
    vi.clearAllMocks();
    routerMocks.mockUseParams.mockReturnValue({ id: 'merchant_69a6f741b7ff0ecb9e33cf58' });
    routerMocks.mockUseLocation.mockReturnValue({
      state: null,
      pathname: '/business/merchant_69a6f741b7ff0ecb9e33cf58'
    });
  });

  afterEach(() => {
    document.getElementById('blink-merchant-bootstrap')?.remove();
    vi.useRealTimers();
  });

  it('shows the exact offer branches rather than the merchant-wide online and branch badge', async () => {
    vi.mocked(fetchBusinessById).mockResolvedValue({
      ...mockBusiness, hasOnline: true, benefits: [{
        ...mockBusiness.benefits[0], id: 'cuentadni-benefit-1087-d69ae6319a85ec60',
        bankName: 'Cuenta DNI', benefit: 'Promo de La Coope', validUntil: ACTIVE_VALID_UNTIL
      }]
    });
    render(<BusinessDetailPage />);
    const label = await screen.findByText(/Pago Clave DNI en caja.*Albertini 9, Lobos.*Calle 7 Nº 1224, La Plata/);
    expect(label).toBeVisible();
    expect(screen.queryByText('Online • 1 sucursal')).not.toBeInTheDocument();
  });


  it('explains an empty today filter and restores all active benefits', async () => {
    vi.mocked(fetchBusinessById).mockResolvedValue({ ...mockBusiness, benefits: [{
      ...mockBusiness.benefits[0], cuando: 'Lunes, Martes, Miercoles', validUntil: ACTIVE_VALID_UNTIL,
    }] });
    render(<BusinessDetailPage />);
    await screen.findByText('Mostaza');
    fireEvent.click(screen.getByRole('button', { name: /Hoy/ }));
    expect(screen.getByText('No hay beneficios disponibles para hoy.')).toBeVisible();
    expect(screen.getByText('0 de 1 beneficios activos disponibles hoy.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Ver todos los beneficios activos' }));
    expect(screen.queryByText('No hay beneficios disponibles para hoy.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Hoy/ })).toHaveAttribute('aria-pressed', 'false');
  });

  it.each([
    ['2026-05-18T12:00:00.000Z', 1], // Monday: the benefit applies.
    ['2026-05-22T12:00:00.000Z', 0], // Friday: the benefit does not apply.
  ])('uses the current date after module import for the today filter (%s)', async (date, availableCount) => {
    vi.setSystemTime(new Date(date));
    vi.mocked(fetchBusinessById).mockResolvedValue({ ...mockBusiness, benefits: [{
      ...mockBusiness.benefits[0], cuando: 'Lunes, Martes, Miercoles', validUntil: ACTIVE_VALID_UNTIL,
    }] });

    render(<BusinessDetailPage />);
    await screen.findByText('Mostaza');
    fireEvent.click(screen.getByRole('button', { name: /Hoy/ }));

    expect(screen.getByText(`${availableCount} de 1 beneficios activos disponibles hoy.`)).toBeVisible();
    if (availableCount === 0) {
      expect(screen.getByText('No hay beneficios disponibles para hoy.')).toBeVisible();
    } else {
      expect(screen.queryByText('No hay beneficios disponibles para hoy.')).not.toBeInTheDocument();
    }
  });

  it('loads the business by exact merchant id when route state is missing', async () => {
    vi.mocked(fetchBusinessById).mockResolvedValue(mockBusiness);

    render(<BusinessDetailPage />);

    await waitFor(() => {
      expect(fetchBusinessById).toHaveBeenCalledWith(
        'merchant_69a6f741b7ff0ecb9e33cf58',
        { includeExpired: true },
      );
    });
    expect(await screen.findByText('Mostaza')).toBeInTheDocument();
    expect(screen.getByText('gastronomia')).toBeInTheDocument();
    await waitFor(() => {
      expect(routerMocks.mockNavigate).toHaveBeenCalledWith(
        '/comercios/mostaza--merchant_69a6f741b7ff0ecb9e33cf58',
        { replace: true, state: { business: mockBusiness } },
      );
    });
  });

  it('retains the same pilot snippet after loading the merchant in React', async () => {
    const id = 'merchant_69a6ed2cb7ff0ecb9e33b0ee';
    const pathname = '/comercios/coto--' + id;
    routerMocks.mockUseParams.mockReturnValue({ slugId: 'coto--' + id });
    routerMocks.mockUseLocation.mockReturnValue({ state: null, pathname });
    vi.mocked(fetchBusinessById).mockResolvedValue({
      ...mockBusiness, id, name: 'Coto',
      benefits: [{ ...mockBusiness.benefits[0], validUntil: ACTIVE_VALID_UNTIL }],
    });
    render(<BusinessDetailPage />);
    await waitFor(() => expect(vi.mocked(useSEO).mock.lastCall?.[0]).toEqual(expect.objectContaining({
      title: 'Descuentos en Coto: qué promos aplican | Blink',
      description: 'Compará las promociones publicadas para Coto. Revisá con qué medio de pago aplican, los días y el tope cuando está informado.',
      path: pathname,
    })));
  });

  it('loads canonical merchant URLs by parsed merchant id without redirecting', async () => {
    vi.mocked(fetchBusinessById).mockResolvedValue(mockBusiness);
    routerMocks.mockUseParams.mockReturnValue({
      slugId: 'mostaza--merchant_69a6f741b7ff0ecb9e33cf58'
    });
    routerMocks.mockUseLocation.mockReturnValue({
      state: null,
      pathname: '/comercios/mostaza--merchant_69a6f741b7ff0ecb9e33cf58'
    });

    render(<BusinessDetailPage />);

    await waitFor(() => {
      expect(fetchBusinessById).toHaveBeenCalledWith(
        'merchant_69a6f741b7ff0ecb9e33cf58',
        { includeExpired: true },
      );
    });
    expect(await screen.findByText('Mostaza')).toBeInTheDocument();
    expect(routerMocks.mockNavigate).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(vi.mocked(useSEO)).toHaveBeenCalledWith(
        expect.objectContaining({
          path: '/comercios/mostaza--merchant_69a6f741b7ff0ecb9e33cf58'
        }),
      );
    });
  });

  it.each(['updated', 'failed', 'empty'] as const)('paints bootstrap immediately and safely handles %s revalidation', async (outcome) => {
    routerMocks.mockUseParams.mockReturnValue({ slugId: 'mostaza--' + mockBusiness.id });
    routerMocks.mockUseLocation.mockReturnValue({ state: null, pathname: '/comercios/mostaza--' + mockBusiness.id });
    const bootstrap = document.createElement('script');
    bootstrap.id = 'blink-merchant-bootstrap';
    bootstrap.type = 'application/json';
    bootstrap.textContent = JSON.stringify({ merchantId: mockBusiness.id, business: mockBusiness });
    document.head.appendChild(bootstrap);
    let resolve!: (value: Business | null) => void;
    let reject!: (reason: Error) => void;
    vi.mocked(fetchBusinessById).mockReturnValue(new Promise((res, rej) => { resolve = res; reject = rej; }));

    render(<BusinessDetailPage />);
    expect(screen.getByText('Mostaza')).toBeInTheDocument();
    expect(fetchBusinessById).toHaveBeenCalledTimes(1);
    await act(async () => {
      if (outcome === 'failed') reject(new Error('offline'));
      else resolve(outcome === 'empty' ? null : { ...mockBusiness, category: 'categoria actualizada' });
    });
    if (outcome === 'updated') expect(await screen.findByText('categoria actualizada')).toBeInTheDocument();
    else {
      // A transient failure or missing catalog response must not destroy useful SSR.
      await waitFor(() => expect(screen.getByText('Mostaza')).toBeInTheDocument());
      expect(screen.queryByText('Error al cargar')).not.toBeInTheDocument();
    }
    expect(routerMocks.mockNavigate).not.toHaveBeenCalled();
  });

  it('keeps fresh API data when a merchant rename navigates to its new canonical slug', async () => {
    const refreshed = { ...mockBusiness, name: 'Mostaza Nuevo' };
    const oldPath = '/comercios/mostaza--' + mockBusiness.id;
    const newPath = '/comercios/mostaza-nuevo--' + mockBusiness.id;
    routerMocks.mockUseParams.mockReturnValue({ slugId: 'mostaza--' + mockBusiness.id });
    routerMocks.mockUseLocation.mockReturnValue({ state: null, pathname: oldPath });
    const bootstrap = document.createElement('script');
    bootstrap.id = 'blink-merchant-bootstrap';
    bootstrap.type = 'application/json';
    bootstrap.textContent = JSON.stringify({ merchantId: mockBusiness.id, business: mockBusiness });
    document.head.appendChild(bootstrap);
    vi.mocked(fetchBusinessById).mockResolvedValue(refreshed);
    const view = render(<BusinessDetailPage />);
    expect(await screen.findByText('Mostaza Nuevo')).toBeInTheDocument();
    await waitFor(() => expect(routerMocks.mockNavigate).toHaveBeenCalledWith(newPath, { replace: true, state: { business: refreshed } }));
    routerMocks.mockNavigate.mockClear();
    routerMocks.mockUseParams.mockReturnValue({ slugId: 'mostaza-nuevo--' + mockBusiness.id });
    routerMocks.mockUseLocation.mockReturnValue({ state: { business: refreshed }, pathname: newPath });
    // Hold the second request: a slow refresh must not restore old bootstrap/name.
    vi.mocked(fetchBusinessById).mockReturnValue(new Promise(() => {}));
    view.rerender(<BusinessDetailPage />);
    await act(async () => {});
    expect(screen.getByText('Mostaza Nuevo')).toBeInTheDocument();
    expect(screen.queryByText('Mostaza')).not.toBeInTheDocument();
    expect(routerMocks.mockNavigate).not.toHaveBeenCalled();
  });

  it('ignores server-rendered data for a different merchant', async () => {
    const bootstrap = document.createElement('script');
    bootstrap.id = 'blink-merchant-bootstrap';
    bootstrap.type = 'application/json';
    bootstrap.textContent = JSON.stringify({
      merchantId: 'merchant_other',
      business: { ...mockBusiness, id: 'merchant_other' },
    });
    document.head.appendChild(bootstrap);
    vi.mocked(fetchBusinessById).mockResolvedValue(mockBusiness);

    render(<BusinessDetailPage />);

    await waitFor(() => {
      expect(fetchBusinessById).toHaveBeenCalledWith(
        'merchant_69a6f741b7ff0ecb9e33cf58',
        { includeExpired: true },
      );
    });
  });

  it('renders a not found state when the business id does not resolve', async () => {
    vi.mocked(fetchBusinessById).mockResolvedValue(null);

    render(<BusinessDetailPage />);

    expect(await screen.findByText('Comercio no encontrado')).toBeInTheDocument();
  });

  it('shows previous benefits when the merchant has no active benefits', async () => {
    vi.mocked(fetchBusinessById).mockResolvedValue({
      ...mockBusiness,
      benefits: [
        {
          ...mockBusiness.benefits[0],
          validUntil: EXPIRED_VALID_UNTIL,
        },
      ],
    });
    routerMocks.mockUseParams.mockReturnValue({
      slugId: 'mostaza--merchant_69a6f741b7ff0ecb9e33cf58'
    });
    routerMocks.mockUseLocation.mockReturnValue({
      state: null,
      pathname: '/comercios/mostaza--merchant_69a6f741b7ff0ecb9e33cf58'
    });

    render(<MemoryRouter><BusinessDetailPage /></MemoryRouter>);

    expect(await screen.findByText('No hay descuentos activos ahora')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Ver descuentos en gastronom[ií]a$/ })).toHaveAttribute(
      'href', '/categorias/gastronomia',
    );
    expect(vi.mocked(useSEO).mock.lastCall?.[0].description).toContain('Mostaza no tiene descuentos activos');
    expect(screen.getByText('Beneficios anteriores')).toBeInTheDocument();
    expect(screen.getByText(`Venció: ${EXPIRED_VALID_UNTIL}`)).toBeInTheDocument();
  });

  it('shows lower-installment rows from the same bank when validity differs', async () => {
    vi.mocked(fetchBusinessById).mockResolvedValue({
      ...mockBusiness,
      benefits: [
        {
          bankName: 'Naranja X',
          cardName: 'Mastercard',
          benefit: '12 cuotas sin interés',
          rewardRate: '12 cuotas s/int',
          color: '#000000',
          icon: 'credit_card',
          installments: 12,
          cuando: 'Lunes, Martes',
          validUntil: ACTIVE_VALID_UNTIL
        },
        {
          bankName: 'Naranja X',
          cardName: 'Mastercard',
          benefit: '10 cuotas sin interés',
          rewardRate: '10 cuotas s/int',
          color: '#000000',
          icon: 'credit_card',
          installments: 10,
          cuando: 'Lunes, Martes, Miercoles, Jueves, Viernes, Sabado, Domingo',
          validUntil: EARLIER_ACTIVE_VALID_UNTIL
        },
      ],
    });

    render(<BusinessDetailPage />);

    expect(await screen.findByText('hasta 12 cuotas sin interés')).toBeInTheDocument();
    expect(screen.getByText('hasta 10 cuotas sin interés')).toBeInTheDocument();
  });

  it('renders multi-bank MODO installment benefits with a compact provider label', async () => {
    const longBankName = 'Banco Nación, Galicia, NaranjaX';
    vi.mocked(fetchBusinessById).mockResolvedValue({
      ...mockBusiness,
      benefits: [
        {
          id: 'modo-promos-raw-1',
          bankName: longBankName,
          cardName: 'Tarjeta de credito',
          benefit: '6 cuotas sin interés',
          rewardRate: '6 cuotas s/int',
          color: '#000000',
          icon: 'credit_card',
          installments: 6,
          cuando: 'Lunes, Martes, Miercoles, Jueves, Viernes, Sabado, Domingo',
          eligibilities: [
            {
              bank: 'nacion',
              bankDisplayName: 'Banco Nación',
              cardTypes: [],
              cardResolutionStatus: 'not_required',
              subscription: null,
              subscriptionResolutionStatus: 'not_required',
            },
            {
              bank: 'galicia',
              bankDisplayName: 'Galicia',
              cardTypes: [],
              cardResolutionStatus: 'not_required',
              subscription: null,
              subscriptionResolutionStatus: 'not_required',
            },
            {
              bank: 'naranjax',
              bankDisplayName: 'NaranjaX',
              cardTypes: [],
              cardResolutionStatus: 'not_required',
              subscription: null,
              subscriptionResolutionStatus: 'not_required',
            },
          ],
        },
      ],
    });

    render(<BusinessDetailPage />);

    expect(await screen.findByText('hasta 6 cuotas sin interés')).toBeInTheDocument();
    expect(screen.getAllByAltText('Modo').length).toBeGreaterThan(0);
    expect(screen.getByText('3 bancos adheridos')).toBeInTheDocument();
    expect(screen.queryByText(longBankName)).not.toBeInTheDocument();
  });
});
