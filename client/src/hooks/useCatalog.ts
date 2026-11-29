/**
 * Catalogue queries (public endpoints). Listing pages share one cached product list
 * (the catalogue is small - 12 products) and filter client-side, so navigating between
 * the catalogue, division pages and the mega-nav never refetches.
 */
import { useQuery } from '@tanstack/react-query';
import { get } from '@/services/api';
import type { Category, GalleryItem, Product, ProductDetail } from '@/types/api';

export const catalogKeys = {
  categories: ['catalog', 'categories'] as const,
  products: ['catalog', 'products'] as const,
  product: (slug: string) => ['catalog', 'product', slug] as const,
  gallery: (category?: string) => ['catalog', 'gallery', category ?? 'all'] as const,
};

const FIVE_MIN = 5 * 60_000;

export function useCategories() {
  return useQuery({
    queryKey: catalogKeys.categories,
    queryFn: async () => {
      const cats = await get<Category[]>('/products/categories');
      return [...cats].sort((a, b) => a.sortOrder - b.sortOrder);
    },
    staleTime: FIVE_MIN,
  });
}

/** Every active product (populated category/materials/finishes, with `fromPrice`). */
export function useProducts() {
  return useQuery({
    queryKey: catalogKeys.products,
    queryFn: () => get<Product[]>('/products', { limit: 100 }),
    staleTime: FIVE_MIN,
  });
}

/** Products of one division, derived from the shared list. */
export function useDivisionProducts(categorySlug: string | undefined) {
  const q = useProducts();
  const data = q.data?.filter((p) => p.category?.slug === categorySlug);
  return { ...q, data };
}

export function useProductDetail(slug: string | undefined) {
  return useQuery({
    queryKey: catalogKeys.product(slug ?? ''),
    queryFn: () => get<ProductDetail>(`/products/${slug}`),
    enabled: !!slug,
    staleTime: 60_000,
  });
}

export function useGallery(category?: string) {
  return useQuery({
    queryKey: catalogKeys.gallery(category),
    queryFn: () => get<GalleryItem[]>('/gallery', category ? { category } : undefined),
    staleTime: FIVE_MIN,
  });
}

/** Image helpers - fall back to the conventional asset paths for seeded slugs. */
export const productImage = (p: Pick<Product, 'slug' | 'images'>) => p.images?.[0] || `/images/products/${p.slug}.svg`;
export const categoryImage = (c: Pick<Category, 'slug' | 'image'>) => c.image || `/images/divisions/${c.slug}.svg`;
