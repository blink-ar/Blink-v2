import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderCategorySeoHtml, resolveSeoCategory } from '../../../api/category-seo.js';
import CategoryPage from '../CategoryPage';

vi.mock('../../components/neo/BottomNav', () => ({ default: () => null }));

const category = resolveSeoCategory('supermercados')!;
const firstPath = '/categorias/supermercados';
const lastPath = firstPath + '/page/129';
const firstMerchant = { merchantId: 'merchant_cadena', merchantName: 'Cadena <Especial>', benefitCount: 3 };
const lastMerchant = { merchantId: 'merchant_final', merchantName: 'Almacén Final', benefitCount: 1 };
const shell = '<html><head></head><body><div id="root"></div></body></html>';

function serverPage(path: string, page: number, merchants: Array<typeof firstMerchant>) {
  return new DOMParser().parseFromString(renderCategorySeoHtml({
    category, path, page, merchants, total: 12900, appShell: shell, siteUrl: 'https://www.blinkapp.com.ar',
  }), 'text/html');
}

function mount(path: string) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/categorias/:category" element={<CategoryPage />} />
          <Route path="/categorias/:category/page/:page" element={<CategoryPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  document.getElementById('blink-category-data')?.remove();
  vi.unstubAllGlobals();
});

describe('CategoryPage pagination contract', () => {
  it('renders server body and ItemList links in the same order after React mounts, without a second request', () => {
    const html = serverPage(firstPath, 1, [firstMerchant, lastMerchant]);
    document.head.append(html.querySelector('#blink-category-data')!);
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    mount(firstPath);
    const serverLinks = Array.from(html.querySelectorAll('.blink-category-list a'), (a) => a.getAttribute('href'));
    const itemList = JSON.parse(html.querySelector('[type="application/ld+json"]')!.textContent!)
      .find((node: { '@type': string }) => node['@type'] === 'ItemList');
    expect(Array.from(within(screen.getByRole('list')).getAllByRole('link'), (a) => a.getAttribute('href'))).toEqual(serverLinks);
    expect(itemList.itemListElement.map((item: { url: string }) => new URL(item.url).pathname)).toEqual(serverLinks);
    expect(screen.getByRole('link', { name: 'Siguiente' })).toHaveAttribute('href', firstPath + '/page/2');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('ignores stale seed on another route and uses server bounds for page 129', async () => {
    document.head.append(serverPage(firstPath, 1, [firstMerchant]).querySelector('#blink-category-data')!);
    const expected = JSON.parse(serverPage(lastPath, 129, [lastMerchant]).querySelector('#blink-category-data')!.textContent!);
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(expected)));
    vi.stubGlobal('fetch', fetch);
    mount(lastPath);
    expect(await screen.findByRole('heading', { name: 'Almacén Final' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Cadena <Especial>' })).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith('/api/category-page-data/supermercados/page/129', expect.anything());
    expect(screen.getByRole('link', { name: 'Anterior' })).toHaveAttribute('href', firstPath + '/page/128');
    expect(screen.queryByRole('link', { name: 'Siguiente' })).not.toBeInTheDocument();
  });

  it('distinguishes a missing page from a valid empty category', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
    mount(firstPath + '/page/130');
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar');
    expect(screen.queryByText('Todavia no hay comercios publicados')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Siguiente' })).not.toBeInTheDocument();
  });
});
