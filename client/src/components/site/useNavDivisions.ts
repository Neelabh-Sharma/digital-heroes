import { useMemo } from 'react';
import { useCategories, useProducts } from '@/hooks/useCatalog';
import { DIVISIONS } from './divisions';

export interface NavDivision {
  slug: string;
  name: string;
  code: string;
  tagline: string;
  image: string;
  spec: string;
  productCount?: number;
  products: { slug: string; name: string }[];
}

/**
 * Division list for navigation: API categories (ordered) merged with static metadata,
 * falling back to the static list so the header never renders empty.
 */
export function useNavDivisions(): NavDivision[] {
  const { data: cats } = useCategories();
  const { data: products } = useProducts();
  return useMemo(() => {
    const source = cats?.length
      ? cats.map((c) => ({ slug: c.slug, name: c.name, tagline: c.tagline, image: c.image, productCount: c.productCount }))
      : DIVISIONS.map((d) => ({ slug: d.slug, name: d.name, tagline: d.tagline, image: undefined as string | undefined, productCount: undefined as number | undefined }));
    return source.map((c, i) => {
      const meta = DIVISIONS.find((d) => d.slug === c.slug);
      const list = (products ?? []).filter((p) => p.category?.slug === c.slug).map((p) => ({ slug: p.slug, name: p.name }));
      return {
        slug: c.slug,
        spec: meta?.spec ?? '',
        productCount: c.productCount ?? (products ? list.length : undefined),
        name: c.name,
        code: meta?.code ?? `DIV-${String(i + 1).padStart(2, '0')}`,
        tagline: c.tagline || meta?.tagline || '',
        image: c.image || `/images/divisions/${c.slug}.svg`,
        products: list,
      };
    });
  }, [cats, products]);
}
