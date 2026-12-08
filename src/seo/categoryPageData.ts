export interface CategoryPageData {
  path: string;
  page: number;
  total: number;
  totalPages: number;
  previousPath: string | null;
  nextPath: string | null;
  merchants: Array<{
    position: number;
    id: string;
    name: string;
    path: string;
    image: string | null;
    benefitCount: number;
    banks: string;
  }>;
}

export function readCategoryPageSeed(path: string): CategoryPageData | undefined {
  if (typeof document === 'undefined') return;
  try {
    const seed = JSON.parse(document.getElementById('blink-category-data')?.textContent ?? 'null');
    return seed?.path === path && Array.isArray(seed.merchants) ? seed : undefined;
  } catch {
    return;
  }
}

export async function fetchCategoryPage(path: string, signal?: AbortSignal): Promise<CategoryPageData> {
  const response = await fetch(path.replace('/categorias/', '/api/category-page-data/'), { signal });
  if (!response.ok) throw new Error(`Category page unavailable (${response.status})`);
  const data = await response.json();
  if (data?.path !== path || !Array.isArray(data.merchants)) throw new Error('Invalid category page');
  return data;
}
