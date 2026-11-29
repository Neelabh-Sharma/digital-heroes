/** Products (incl. inactive) with active toggle, plus the pricing-rules editor tab. */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Boxes, Pencil, Search } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState, ErrorState, PageHeader } from '@/components/common/PageHeader';
import { Badge, Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch, Table, TBody, TD, TH, THead, TR, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/misc';
import { errorMessage, patch } from '@/services/api';
import { formatMoney } from '@/lib/utils';
import type { Product } from '@/types/api';
import { fetchPage, qk } from '@/components/dashboard/lib';
import { ConfirmDialog, TableSkeleton } from '@/components/dashboard/ui';
import { PricingRulesEditor } from '@/components/admin/PricingRulesEditor';

export function useAdminProducts() {
  return useQuery({ queryKey: [...qk.products, 'admin-all'], queryFn: () => fetchPage<Product>('/products/admin/all', { status: 'all', limit: 200 }) });
}

export default function AdminProductsPage() {
  const qc = useQueryClient();
  const q = useAdminProducts();
  const [search, setSearch] = useState('');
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

  const products = useMemo(() => {
    const s = search.trim().toLowerCase();
    const list = q.data?.data ?? [];
    return s ? list.filter((p) => `${p.name} ${p.slug} ${p.category?.name ?? ''}`.toLowerCase().includes(s)) : list;
  }, [q.data, search]);

  return (
    <div>
      <PageHeader eyebrow="Catalogue" title="Products & pricing" description="Manage the catalogue, base pricing, print specs and volume-discount / tax rules." />
      <Tabs defaultValue="products">
        <TabsList>
          <TabsTrigger value="products">Products</TabsTrigger>
          <TabsTrigger value="pricing">Pricing rules</TabsTrigger>
        </TabsList>
        <TabsContent value="products">
          <div className="relative mb-4 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter products…" className="pl-9" aria-label="Filter products" />
          </div>
          {q.isLoading ? (
            <Card>
              <TableSkeleton rows={8} />
            </Card>
          ) : q.isError ? (
            <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
          ) : !products.length ? (
            <EmptyState icon={<Boxes className="h-5 w-5" />} title="No products" description={search ? 'Nothing matches that filter.' : 'Run the seed script to load the catalogue.'} />
          ) : (
            <Card>
              <Table>
                <THead>
                  <TR>
                    <TH>Product</TH>
                    <TH>Division</TH>
                    <TH className="text-right">Base / unit</TH>
                    <TH className="text-right">Setup</TH>
                    <TH>Capabilities</TH>
                    <TH>Lead</TH>
                    <TH>Active</TH>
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
                        <Switch checked={p.isActive} onCheckedChange={() => (p.isActive ? setTarget(p) : toggle.mutate(p))} aria-label={`${p.name} active`} />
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
