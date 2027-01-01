import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import BenefitDetailPage from '../BenefitDetailPage';
import { Business } from '../../types';
import { fetchBusinessById, fetchBusinessesPaginated } from '../../services/api';

const routerMocks = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockUseLocation: vi.fn(),
  mockUseParams: vi.fn()
}));

vi.mock('../../services/api', () => ({
  fetchBusinessById: vi.fn(),
  fetchBusinessesPaginated: vi.fn()
}));

vi.mock('../../analytics/intentTracking', () => ({
  trackSaveBenefit: vi.fn(),
  trackShareBenefit: vi.fn(),
  trackStartNavigation: vi.fn(),
  trackUnsaveBenefit: vi.fn(),
  trackViewBenefit: vi.fn()
}));

vi.mock('../../hooks/useSEO', () => ({
  useSEO: vi.fn()
}));

vi.mock('../../hooks/useSubscriptions', () => ({
  useSubscriptions: () => ({
    subscriptions: [],
    isLoading: false,
    error: null,
    getSubscriptionById: vi.fn(() => null),
    getSubscriptionName: vi.fn(() => null),
    getSubscriptionsByBank: vi.fn(() => [])
  })
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useParams: routerMocks.mockUseParams,
    useNavigate: () => routerMocks.mockNavigate,
    useLocation: routerMocks.mockUseLocation
  };
});

const makeBusiness = (overrides: Partial<Business> = {}): Business => ({
  id: 'merchant_69a6f51cb7ff0ecb9e33bdf3',
  name: "McDonald's",
  category: 'gastronomia',
  description: 'Fast food',
  rating: 5,
  image: 'https://cdn.example.com/mcdonalds.jpg',
  location: [
    {
      lat: -34.614943,
      lng: -58.429508,
      formattedAddress: 'Av. Rivadavia 5108',
      source: 'address',
      provider: 'google',
      confidence: 1,
      raw: 'Av. Rivadavia 5108',
      updatedAt: '2026-04-30T00:00:00.000Z'
    }
  ],
  benefits: [
    {
      bankName: 'Naranja X',
      cardName: 'Visa',
      benefit: '25% reintegro',
      rewardRate: '25%',
      color: '#000000',
      icon: 'credit_card'
    },
    {
      bankName: 'Galicia',
      cardName: 'Mastercard',
      benefit: '30% OFF',
      rewardRate: '30%',
      color: '#000000',
      icon: 'credit_card'
    }
  ],
  ...overrides
});

describe('BenefitDetailPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    routerMocks.mockUseLocation.mockReturnValue({ state: null });
    routerMocks.mockUseParams.mockReturnValue({
      id: 'merchant_69a6f51cb7ff0ecb9e33bdf3',
      benefitIndex: '1'
    });
  });

  it.each([
    { id: 'modo-promos-raw-6b099d5ac71db59c84eb6b05', minimum: 100000, minimumText: '$100.000', savingsText: '−$20.000', netText: '$80.000' },
    { id: 'modo-promos-raw-vea-enero-2027', minimum: 60000, minimumText: '$60.000', savingsText: '−$12.000', netText: '$48.000' },
  ])('gates the Vea MODO rebate at the issuer minimum $minimum and separates checkout from net cost', async ({ id, minimum, minimumText, savingsText, netText }) => {
    const business = makeBusiness({ name: 'Vea', benefits: [{
      ...makeBusiness().benefits[0],
      id,
      benefit: '20% en Vea',
      tipo: 'descuento',
      description: '20% de reintegro en Vea los viernes, pagando con MODO.',
      discountPercentage: 20,
      rewardRate: '20%',
      minimumPurchaseAmount: { amount: minimum, currency: 'ARS' },
      tope: '25000',
    }] });
    vi.mocked(fetchBusinessById).mockResolvedValue(business);
    render(<BenefitDetailPage />);
    const heading = await screen.findByRole('heading', { name: 'Simulación de ahorro' });
    const simulator = within(heading.parentElement!.parentElement!);
    expect(simulator.getByRole('status')).toHaveTextContent(`No alcanza el mínimo de ${minimumText}.`);
    expect(simulator.getByText('$0')).toBeVisible();
    expect(simulator.queryByText('−$2.400')).not.toBeInTheDocument();
    expect(simulator.queryByText('Total a pagar')).not.toBeInTheDocument();

    fireEvent.click(simulator.getByRole('button', { name: /Tu monto/ }));
    const input = simulator.getByPlaceholderText('Monto');
    fireEvent.change(input, { target: { value: String(minimum - 1) } });
    expect(simulator.getByRole('status')).toBeVisible();
    expect(simulator.getByText('$0')).toBeVisible();
    fireEvent.change(input, { target: { value: String(minimum) } });
    expect(simulator.queryByRole('status')).not.toBeInTheDocument();
    expect(simulator.getByText(savingsText)).toBeVisible();
    expect(simulator.getByText(netText)).toBeVisible();
    expect(simulator.getByText(text => text.includes(`Pagás ${minimumText} en la compra`))).toBeVisible();
    fireEvent.change(input, { target: { value: '125000' } });
    expect(simulator.getByText('−$25.000')).toBeVisible();
    fireEvent.change(input, { target: { value: '150000' } });
    expect(simulator.getByText('−$25.000')).toBeVisible();
    expect(simulator.getByText('Tope aplicado')).toBeVisible();
  });

  it('still estimates an ordinary discount when the offer has no minimum', async () => {
    const business = makeBusiness({ benefits: [makeBusiness().benefits[1]] });
    vi.mocked(fetchBusinessById).mockResolvedValue(business);
    render(<BenefitDetailPage />);
    const heading = await screen.findByRole('heading', { name: 'Simulación de ahorro' });
    const simulator = within(heading.parentElement!.parentElement!);
    expect(simulator.getByText('−$3.600')).toBeVisible();
    expect(simulator.getByText('$8.400')).toBeVisible();
    expect(simulator.queryByRole('status')).not.toBeInTheDocument();
    expect(simulator.queryByText(/El reintegro se acredita/)).not.toBeInTheDocument();
  });

  it('lists only the verified La Coope addresses even if the cached merchant has other locations', async () => {
    const business = makeBusiness();
    business.benefits = [{
      ...business.benefits[0], id: 'cuentadni-benefit-1087-d69ae6319a85ec60', bankName: 'Cuenta DNI',
    }];
    vi.mocked(fetchBusinessById).mockResolvedValue(business);
    render(<BenefitDetailPage />);
    expect(await screen.findByText('Albertini 9, Lobos')).toBeVisible();
    expect(screen.getByText('Calle 7 Nº 1224, La Plata')).toBeVisible();
    expect(screen.getByText('Pago Clave DNI en caja')).toBeVisible();
    expect(screen.queryByText('Av. Rivadavia 5108')).not.toBeInTheDocument();
    expect(screen.queryByText('Disponible en:')).not.toBeInTheDocument();
  });


  it('starts terms closed below the calculator and locations, preserving content without source links', async () => {
    const business = makeBusiness({ benefits: [{
      bankName: 'Club La Gaceta', cardName: '', cardTypes: [], benefit: 'Porter Brew House',
      rewardRate: '15%', color: '', icon: '',
      condicion: 'Presentar tarjeta de socio y documento. Avisar antes de pedir la factura.',
      textoAplicacion: 'https://club.lagaceta.com.ar/beneficio/7421/porter-brew-house',
    }] });
    vi.mocked(fetchBusinessById).mockResolvedValue(business);
    render(<BenefitDetailPage />);
    const toggle = await screen.findByRole('button', { name: /Términos y condiciones/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(business.benefits[0].condicion!)).not.toBeInTheDocument();
    expect(screen.getByText('Simulación de ahorro').compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('Disponible en:').compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(toggle);
    const terms = await screen.findByText(business.benefits[0].condicion!);
    expect(terms).toBeVisible();
    expect(screen.queryByText('Pagando con')).not.toBeInTheDocument();
    expect(screen.queryByText(/Tarjeta de Cr[eé]dito/i)).not.toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryByRole('link', { name: 'Ver beneficio en la fuente original' })).not.toBeInTheDocument();
    expect(screen.queryByText(business.benefits[0].textoAplicacion!)).not.toBeInTheDocument();
    expect(business.benefits[0].textoAplicacion).toBe('https://club.lagaceta.com.ar/beneficio/7421/porter-brew-house');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: 'Ver beneficio en la fuente original' })).not.toBeInTheDocument();
  });

  it('preserves substantive terms with embedded URLs as plain text', async () => {
    const terms = 'Una vez por día. Consultar https://club.lagaceta.com.ar/condiciones. No acumulable.';
    vi.mocked(fetchBusinessById).mockResolvedValue(makeBusiness({ benefits: [{
      bankName: 'Club', cardName: '', benefit: 'Oferta', rewardRate: '15%', color: '', icon: '',
      condicion: terms, textoAplicacion: 'Presentar documento y tarjeta de socio.',
    }] }));
    render(<BenefitDetailPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Términos y condiciones/ }));
    const text = await screen.findByText(/Una vez por día/);
    expect(text).toHaveTextContent(terms);
    expect(text).toHaveTextContent('Presentar documento y tarjeta de socio.');
    expect(text.querySelector('a')).toBeNull();
    expect(document.querySelector('a[href^="https://club.lagaceta.com.ar"]')).toBeNull();
  });

  it('does not show an empty terms panel when only a provenance URL exists', async () => {
    vi.mocked(fetchBusinessById).mockResolvedValue(makeBusiness({ benefits: [{
      bankName: 'Club', cardName: '', benefit: 'Oferta', rewardRate: '15%', color: '', icon: '',
      textoAplicacion: 'https://club.lagaceta.com.ar/beneficio/7421/porter-brew-house',
    }] }));
    render(<BenefitDetailPage />);
    await screen.findByText('Oferta');
    expect(screen.queryByRole('button', { name: /Términos y condiciones/ })).not.toBeInTheDocument();
  });

  it('keeps non-URL application text as visible terms without creating unsafe links', async () => {
    vi.mocked(fetchBusinessById).mockResolvedValue(makeBusiness({ benefits: [{
      bankName: 'Club', cardName: '', benefit: 'Oferta', rewardRate: '15%', color: '', icon: '',
      textoAplicacion: 'javascript:alert(1)',
    }] }));
    render(<BenefitDetailPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Términos y condiciones/ }));
    expect(await screen.findByText('javascript:alert(1)')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Ver beneficio en la fuente original' })).not.toBeInTheDocument();
  });

  it('loads direct benefit URLs by exact merchant id when route state is missing', async () => {
    vi.mocked(fetchBusinessById).mockResolvedValue(makeBusiness());

    render(<BenefitDetailPage />);

    await waitFor(() => {
      expect(fetchBusinessById).toHaveBeenCalledWith(
        'merchant_69a6f51cb7ff0ecb9e33bdf3',
        { includeExpired: true },
      );
    });
    expect(fetchBusinessesPaginated).not.toHaveBeenCalled();
    expect(await screen.findByText("McDonald's")).toBeInTheDocument();
    expect(screen.getByText('Galicia · Mastercard')).toBeInTheDocument();
    expect(screen.getByText('30% OFF')).toBeInTheDocument();
  });

  it('selects a benefit by stable benefit id instead of array position', async () => {
    routerMocks.mockUseParams.mockReturnValue({
      id: 'merchant_69a6f51cb7ff0ecb9e33bdf3',
      benefitIndex: 'benefit-galicia'
    });
    vi.mocked(fetchBusinessById).mockResolvedValue(makeBusiness({
      benefits: [
        {
          id: 'benefit-naranja',
          bankName: 'Naranja X',
          cardName: 'Visa',
          benefit: '25% reintegro',
          rewardRate: '25%',
          color: '#000000',
          icon: 'credit_card'
        },
        {
          id: 'benefit-galicia',
          bankName: 'Galicia',
          cardName: 'Mastercard',
          benefit: '30% OFF',
          rewardRate: '30%',
          color: '#000000',
          icon: 'credit_card'
        }
      ]
    }));

    render(<BenefitDetailPage />);

    expect(await screen.findByText("McDonald's")).toBeInTheDocument();
    expect(screen.getByText('Galicia · Mastercard')).toBeInTheDocument();
    expect(screen.getByText('30% OFF')).toBeInTheDocument();
  });

  it('replaces legacy index URLs with stable benefit id URLs', async () => {
    routerMocks.mockUseParams.mockReturnValue({
      id: 'merchant_69a6f51cb7ff0ecb9e33bdf3',
      benefitIndex: '1'
    });
    vi.mocked(fetchBusinessById).mockResolvedValue(makeBusiness({
      benefits: [
        {
          id: 'benefit-naranja',
          bankName: 'Naranja X',
          cardName: 'Visa',
          benefit: '25% reintegro',
          rewardRate: '25%',
          color: '#000000',
          icon: 'credit_card'
        },
        {
          id: 'benefit-galicia',
          bankName: 'Galicia',
          cardName: 'Mastercard',
          benefit: '30% OFF',
          rewardRate: '30%',
          color: '#000000',
          icon: 'credit_card'
        }
      ]
    }));

    render(<BenefitDetailPage />);

    expect(await screen.findByText('Galicia · Mastercard')).toBeInTheDocument();
    await waitFor(() => {
      expect(routerMocks.mockNavigate).toHaveBeenCalledWith(
        '/benefit/merchant_69a6f51cb7ff0ecb9e33bdf3/benefit-galicia',
        { replace: true, state: null },
      );
    });
  });

  it('falls back to the legacy search lookup for non-merchant route ids', async () => {
    const legacyBusiness = makeBusiness({
      id: 'legacy-merchant',
      name: 'Legacy Merchant',
      benefits: [
        {
          bankName: 'BBVA',
          cardName: 'Visa',
          benefit: '10% OFF',
          rewardRate: '10%',
          color: '#000000',
          icon: 'credit_card'
        }
      ]
    });

    routerMocks.mockUseParams.mockReturnValue({
      id: 'legacy-merchant',
      benefitIndex: undefined
    });
    vi.mocked(fetchBusinessById).mockResolvedValue(null);
    vi.mocked(fetchBusinessesPaginated).mockResolvedValue({
      success: true,
      businesses: [legacyBusiness],
      pagination: {
        total: 1,
        limit: 1,
        offset: 0,
        hasMore: false
      },
      filters: {
        search: 'legacy merchant'
      }
    });

    render(<BenefitDetailPage />);

    await waitFor(() => {
      expect(fetchBusinessesPaginated).toHaveBeenCalledWith({
        search: 'legacy merchant',
        limit: 1,
        includeExpired: true,
        view: 'full'
      });
    });
    expect(await screen.findByText('Legacy Merchant')).toBeInTheDocument();
  });

  it('renders an expired benefit when the direct URL uses its stable benefit id', async () => {
    routerMocks.mockUseParams.mockReturnValue({
      id: 'merchant_6a1ef9c6059b06602e18f939',
      benefitIndex: 'modo-promos-raw-6a1ef7690313fbce935b147b'
    });
    vi.mocked(fetchBusinessById).mockResolvedValue(makeBusiness({
      id: 'merchant_6a1ef9c6059b06602e18f939',
      name: 'Modo Merchant',
      benefits: [
        {
          id: 'modo-promos-raw-6a1ef7690313fbce935b147b',
          bankName: 'Banco Nación, Galicia',
          cardName: 'Tarjeta de credito',
          benefit: '6 cuotas sin interés',
          rewardRate: '6 cuotas s/int',
          color: '#000000',
          icon: 'credit_card',
          installments: 6,
          validUntil: '2000-01-01',
          rawBenefitCollection: 'MODO_PROMOS_RAW',
          eligibilities: [
            {
              bank: 'nacion',
              bankDisplayName: 'Banco Nación',
              cardTypes: [],
              cardResolutionStatus: 'not_required',
              subscription: null,
              subscriptionResolutionStatus: 'not_required'
            },
            {
              bank: 'galicia',
              bankDisplayName: 'Galicia',
              cardTypes: [],
              cardResolutionStatus: 'not_required',
              subscription: null,
              subscriptionResolutionStatus: 'not_required'
            }
          ]
        }
      ]
    }));

    render(<BenefitDetailPage />);

    await waitFor(() => {
      expect(fetchBusinessById).toHaveBeenCalledWith(
        'merchant_6a1ef9c6059b06602e18f939',
        { includeExpired: true },
      );
    });
    expect(await screen.findByText('Modo Merchant')).toBeInTheDocument();
    expect(screen.getByText('Este beneficio ya venció')).toBeInTheDocument();
    expect(screen.getByText('Venció 01/01/2000')).toBeInTheDocument();
    expect(screen.queryByText('Beneficio no encontrado')).not.toBeInTheDocument();
  });

  it('shows multi-bank MODO benefits without rendering the full bank list as the provider', async () => {
    const longBankName = 'Banco Nación, Galicia, NaranjaX';
    routerMocks.mockUseParams.mockReturnValue({
      id: 'merchant_69a6f51cb7ff0ecb9e33bdf3',
      benefitIndex: 'modo-promos-raw-1'
    });
    vi.mocked(fetchBusinessById).mockResolvedValue(makeBusiness({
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
          validUntil: '2099-12-31',
          eligibilities: [
            {
              bank: 'nacion',
              bankDisplayName: 'Banco Nación',
              cardTypes: [],
              cardResolutionStatus: 'not_required',
              subscription: null,
              subscriptionResolutionStatus: 'not_required'
            },
            {
              bank: 'galicia',
              bankDisplayName: 'Galicia',
              cardTypes: [],
              cardResolutionStatus: 'not_required',
              subscription: null,
              subscriptionResolutionStatus: 'not_required'
            },
            {
              bank: 'naranjax',
              bankDisplayName: 'NaranjaX',
              cardTypes: [],
              cardResolutionStatus: 'not_required',
              subscription: null,
              subscriptionResolutionStatus: 'not_required'
            }
          ]
        }
      ]
    }));

    render(<BenefitDetailPage />);

    expect(await screen.findByText('MODO · Tarjeta de credito')).toBeInTheDocument();
    expect(screen.getAllByText('3 bancos adheridos').length).toBeGreaterThan(0);
    expect(screen.getByText('Bancos adheridos')).toBeInTheDocument();
    expect(screen.getByText('Banco Nación')).toBeInTheDocument();
    expect(screen.getByText('Galicia')).toBeInTheDocument();
    expect(screen.getByText('NaranjaX')).toBeInTheDocument();
    expect(screen.queryByText(longBankName)).not.toBeInTheDocument();
  });

  it('opens and closes the full eligible bank list inside a bottom-sheet modal', async () => {
    const eligibilities = Array.from({ length: 14 }, (_, index) => ({
      bank: `bank-${index + 1}`,
      bankDisplayName: `Banco ${index + 1}`,
      cardTypes: [],
      cardResolutionStatus: 'not_required' as const,
      subscription: null,
      subscriptionResolutionStatus: 'not_required' as const
    }));

    routerMocks.mockUseParams.mockReturnValue({
      id: 'merchant_69a6f51cb7ff0ecb9e33bdf3',
      benefitIndex: 'modo-promos-raw-1'
    });
    vi.mocked(fetchBusinessById).mockResolvedValue(makeBusiness({
      benefits: [
        {
          id: 'modo-promos-raw-1',
          bankName: eligibilities.map((eligibility) => eligibility.bankDisplayName).join(', '),
          cardName: 'Tarjeta de credito',
          benefit: '6 cuotas sin interés',
          rewardRate: '6 cuotas s/int',
          color: '#000000',
          icon: 'credit_card',
          installments: 6,
          validUntil: '2099-12-31',
          eligibilities
        }
      ]
    }));

    render(<BenefitDetailPage />);

    expect(await screen.findByText('Banco 1')).toBeInTheDocument();
    expect(screen.getByText('Banco 12')).toBeInTheDocument();
    expect(screen.queryByText('Banco 13')).not.toBeInTheDocument();

    const openButton = screen.getByRole('button', { name: 'Ver todos los bancos adheridos' });
    expect(openButton).toHaveTextContent('Ver todos (14)');
    fireEvent.click(openButton);

    // After clicking, the modal is shown and shows all bank names including the ones above 12
    expect(await screen.findByText('Banco 13')).toBeInTheDocument();
    expect(await screen.findByText('Banco 14')).toBeInTheDocument();

    // Close the modal clicking the close button inside the modal
    const closeButtons = screen.getAllByRole('button');
    const closeButton = closeButtons.find(btn => btn.querySelector('.material-symbols-outlined')?.textContent === 'close');
    expect(closeButton).toBeDefined();
    fireEvent.click(closeButton!);

    // Now bank 13 and bank 14 should not be in the document
    await waitFor(() => {
      expect(screen.queryByText('Banco 13')).not.toBeInTheDocument();
      expect(screen.queryByText('Banco 14')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Ver todos los bancos adheridos' })).toBeInTheDocument();
  });
});
