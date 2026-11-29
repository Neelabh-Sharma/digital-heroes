/** Products (incl. inactive) with active toggle, plus the pricing-rules editor tab. */
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Boxes, ChevronRight, Pencil, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState, ErrorState, PageHeader } from '@/components/common/PageHeader';
import { Badge, Card, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch, Table, TBody, TD, TH, THead, TR, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/misc';
import { errorMessage, patch } from '@/services/api';
import { cn, formatMoney } from '@/lib/utils';
import type { Product } from '@/types/api';
import { fetchPage, qk } from '@/components/dashboard/lib';
import { ChipFilter, ConfirmDialog, TableSkeleton } from '@/components/dashboard/ui';
import { PricingRulesEditor } from '@/components/admin/PricingRulesEditor';

export function useAdminProducts() {
  return useQuery({ queryKey: [...qk.products, 'admin-all'], queryFn: () => fetchPage<Product>('/products/admin/all', { status: 'all', limit: 100 }) });
}

export default function AdminProductsPage() {
  const qc = useQueryClient();
  const q = useAdminProducts();
  const [search, setSearch] = useState('');
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') === 'pricing' ? 'pricing' : 'products';
  const [visibility, setVisibility] = useState<'all' | 'live' | 'hidden'>('all');
  const [target, setTarget] = useState<Product | null>(null);

  const toggle = useMutation({
    mutationFn: (p: Product) => patch<Product>(`/products/${p._id}`, { isActive: !p.isActive }),
    onSuccess: (_r, p) => {
      toast.success(p.isActive ? `${p.name} hidden from the storefront` : `${p.name} is live`);
      setTarget(null);
      qc.invalidateQueries({ queryKey: qk.products });
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not update product')),
  });

  const all = q.data?.data ?? [];
  const liveCount = all.filter((p) => p.isActive).length;
  const products = useMemo(() => {
    const s = search.trim().toLowerCase();
    let list = q.data?.data ?? [];
    if (visibility !== 'all') list = list.filter((p) => (visibility === 'live' ? p.isActive : !p.isActive));
    return s ? list.filter((p) => `${p.name} ${p.slug} ${p.category?.name ?? ''}`.toLowerCase().includes(s)) : list;
  }, [q.data, search, visibility]);
  const filtered = !!search.trim() || visibility !== 'all';

  return (
    <div>
      <PageHeader eyebrow="Catalogue" title="Products & pricing" description="Manage the catalogue, base pricing and print specs, plus the volume-discount and tax rules every quote uses." />
      <Tabs value={tab} onValueChange={(v) => setSp(v === 'pricing' ? { tab: 'pricing' } : {}, { replace: true })}>
        <TabsList>
          <TabsTrigger value="products">Products</TabsTrigger>
          <TabsTrigger value="pricing">Pricing rules</TabsTrigger>
        </TabsList>
        <TabsContent value="products">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative w-full sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
              <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter by name, slug or division…" className="pl-9 pr-9" aria-label="Filter products" />
              {search && (
                <button type="button" onClick={() => setSearch('')} className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-ink-400 hover:bg-muted" aria-label="Clear filter">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <ChipFilter
              value={visibility}
              onChange={setVisibility}
              options={[
                { value: 'all', label: 'All', count: q.data ? all.length : undefined },
                { value: 'live', label: 'Live', count: q.data ? liveCount : undefined },
                { value: 'hidden', label: 'Hidden', count: q.data ? all.length - liveCount : undefined },
              ]}
            />
          </div>
          {q.isLoading ? (
            <>
              <Card className="hidden md:block">
                <TableSkeleton rows={8} cols={6} />
              </Card>
              <div className="space-y-2 md:hidden">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-[72px] rounded-xl" />
                ))}
              </div>
            </>
          ) : q.isError ? (
            <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
          ) : !products.length ? (
            <EmptyState
              icon={<Boxes className="h-5 w-5" />}
              title={filtered ? 'No products match' : 'No products yet'}
              description={filtered ? 'Try another name or show all products.' : 'Run the seed script to load the catalogue.'}
              action={
                filtered ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSearch('');
                      setVisibility('all');
                    }}
                  >
                    Show all products
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
            <Card className="hidden md:block">
              <Table>
                <THead>
                  <TR>
                    <TH>Product</TH>
                    <TH>Division</TH>
                    <TH className="text-right">Base / unit</TH>
                    <TH className="text-right">Setup</TH>
                    <TH>Capabilities</TH>
                    <TH>Lead</TH>
                    <TH>Live</TH>
                    <TH className="text-right">Edit</TH>
                  </TR>
                </THead>
                <TBody>
                  {products.map((p) => (
                    <TR key={p._id} className={p.isActive ? '' : 'opacity-60'}>
                      <TD className="min-w-[200px]">
                        <div className="flex items-center gap-3">
                          <img src={p.images?.[0] ?? `/images/products/${p.slug}.svg`} alt="" className="h-10 w-10 shrink-0 rounded-md border bg-paper-200 object-cover" loading="lazy" />
                          <div className="min-w-0">
                            <Link to={`/admin/products/${p._id}`} className="block truncate text-sm font-medium hover:text-copper-700">
                              {p.name}
                            </Link>
                            <span className="font-mono text-[10px] text-muted-foreground">{p.slug}</span>
                          </div>
                        </div>
                      </TD>
                      <TD className="whitespace-nowrap text-sm">{p.category?.name ?? '-'}</TD>
                      <TD className="whitespace-nowrap text-right tabular-nums">{formatMoney(p.pricing?.baseUnitPrice)}</TD>
                      <TD className="whitespace-nowrap text-right tabular-nums">{formatMoney(p.pricing?.setupFee)}</TD>
                      <TD>
                        <div className="flex flex-wrap gap-1">
                          {p.supportsDesigner && <Badge variant="outline">Designer</Badge>}
                          {p.supportsUpload && <Badge variant="outline">Upload</Badge>}
                          {p.supportsVariableData && <Badge variant="forest">VDP</Badge>}
                        </div>
                      </TD>
                      <TD className="whitespace-nowrap font-mono text-xs">{p.leadTimeDays}d</TD>
                      <TD>
                        <Switch checked={p.isActive} onCheckedChange={() => (p.isActive ? setTarget(p) : toggle.mutate(p))} aria-label={`${p.name} live on storefront`} disabled={toggle.isPending && toggle.variables?._id === p._id} />
                      </TD>
                      <TD className="text-right">
                        <Button asChild variant="ghost" size="sm">
                          <Link to={`/admin/products/${p._id}`}>
                            <Pencil /> Edit
                          </Link>
                        </Button>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </Card>
            <ul className="space-y-2 md:hidden">
              {products.map((p) => (
                <li key={p._id} className={cn('flex items-center gap-3 rounded-xl border bg-card p-3 shadow-card', !p.isActive && 'opacity-70')}>
                  <img src={p.images?.[0] ?? `/images/products/${p.slug}.svg`} alt="" className="h-11 w-11 shrink-0 rounded-md border bg-paper-200 object-cover" loading="lazy" />
                  <Link to={`/admin/products/${p._id}`} className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{p.name}</span>
                    <span className="block truncate font-mono text-[10px] text-muted-foreground">
                      {p.category?.name ?? '-'} · {formatMoney(p.pricing?.baseUnitPrice)}/unit · {p.leadTimeDays}d
                    </span>
                  </Link>
                  <Switch checked={p.isActive} onCheckedChange={() => (p.isActive ? setTarget(p) : toggle.mutate(p))} aria-label={`${p.name} live on storefront`} disabled={toggle.isPending && toggle.variables?._id === p._id} />
                  <Link to={`/admin/products/${p._id}`} aria-label={`Edit ${p.name}`} className="flex h-10 w-8 items-center justify-center text-ink-300">
                    <ChevronRight className="h-4 w-4" />
                  </Link>
                </li>
              ))}
            </ul>
            </>
          )}
        </TabsContent>
        <TabsContent value="pricing">
          <PricingRulesEditor />
        </TabsContent>
      </Tabs>
      <ConfirmDialog
        open={!!target}
        onOpenChange={(o) => !o && setTarget(null)}
        title={`Deactivate ${target?.name ?? ''}?`}
        description="The product disappears from the storefront and cannot be ordered. Existing orders are unaffected; you can reactivate it at any time."
        confirmLabel="Deactivate"
        destructive
        loading={toggle.isPending}
        onConfirm={() => target && toggle.mutate(target)}
      />
    </div>
  );
}
