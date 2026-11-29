/** Design templates per product: thumbnails, placeholders, open in designer, deactivate / delete. */
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EyeOff, LayoutTemplate, PenTool } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState, ErrorState, PageHeader } from '@/components/common/PageHeader';
import { Badge, Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { del, errorMessage, get, patch } from '@/services/api';
import type { Product, Template, TemplateSummary } from '@/types/api';
import { fetchPage, qk } from '@/components/dashboard/lib';
import { CardGridSkeleton, ConfirmDialog, NativeSelect } from '@/components/dashboard/ui';
import { designerLink } from '@/components/orders/ReviseArtworkDialog';

type Row = TemplateSummary & Partial<Pick<Template, 'isActive'>>;

export default function AdminTemplatesPage() {
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const products = useQuery({ queryKey: [...qk.products, 'admin-all'], queryFn: () => fetchPage<Product>('/products/admin/all', { status: 'all', limit: 100 }) });
  const productId = sp.get('product') ?? '';
  const product = products.data?.data.find((p) => p._id === productId);
  useEffect(() => {
    if (!productId && products.data?.data.length) setSp({ product: products.data.data[0]._id }, { replace: true });
  }, [productId, products.data, setSp]);

  const templates = useQuery({
    queryKey: [...qk.templates, productId],
    queryFn: () => get<Row[]>('/templates', { product: productId, includeInactive: 'true' }),
    enabled: !!productId,
  });
  const [action, setAction] = useState<{ kind: 'deactivate'; t: Row } | null>(null);
  const invalidate = () => qc.invalidateQueries({ queryKey: qk.templates });
  const mutate = useMutation({
    // DELETE /templates/:id is a soft delete (deactivate) server-side; reactivation is a PATCH.
    mutationFn: (a: { kind: 'deactivate' | 'activate'; id: string }) => (a.kind === 'deactivate' ? del(`/templates/${a.id}`) : patch(`/templates/${a.id}`, { isActive: true })),
    onSuccess: (_r, a) => {
      toast.success(a.kind === 'activate' ? 'Template is live - customers can start from it' : 'Template deactivated - hidden from customers');
      setAction(null);
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e, 'Template action failed')),
  });

  return (
    <div>
      <PageHeader
        eyebrow="Catalogue"
        title="Templates"
        description="Starting layouts customers can open in the designer. Variable-data templates expose {{placeholders}} for CSV merge."
        actions={
          product && (
            <Button asChild size="sm">
              <Link to={designerLink(product.slug, { widthMm: product.dimensions?.defaultWidthMm, heightMm: product.dimensions?.defaultHeightMm })}>
                <PenTool /> Open designer
              </Link>
            </Button>
          )
        }
      />
      <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        <label htmlFor="template-product" className="eyebrow shrink-0">
          Product
        </label>
        <NativeSelect id="template-product" className="sm:max-w-sm" value={productId} onChange={(e) => setSp({ product: e.target.value }, { replace: true })} disabled={products.isLoading}>
          {(products.data?.data ?? []).map((p) => (
            <option key={p._id} value={p._id}>
              {p.category?.name ? `${p.category.name} - ` : ''}
              {p.name}
            </option>
          ))}
        </NativeSelect>
        {templates.data && (
          <span className="font-mono text-[11px] text-muted-foreground sm:ml-auto">
            {templates.data.length} template{templates.data.length === 1 ? '' : 's'} · {templates.data.filter((t) => t.isActive !== false).length} live
          </span>
        )}
      </div>

      {products.isError ? (
        <ErrorState message={errorMessage(products.error)} onRetry={() => products.refetch()} />
      ) : templates.isLoading || products.isLoading ? (
        <CardGridSkeleton count={6} />
      ) : templates.isError ? (
        <ErrorState message={errorMessage(templates.error)} onRetry={() => templates.refetch()} />
      ) : !templates.data?.length ? (
        <EmptyState
          icon={<LayoutTemplate className="h-5 w-5" />}
          title={`No templates for ${product?.name ?? 'this product'} yet`}
          description="Customers start from a blank canvas. Templates are loaded from the seed data or created via the API."
          action={
            product ? (
              <Button asChild size="sm" variant="outline">
                <Link to={designerLink(product.slug, { widthMm: product.dimensions?.defaultWidthMm, heightMm: product.dimensions?.defaultHeightMm })}>
                  <PenTool /> Open blank designer
                </Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {templates.data.map((t) => {
            const inactive = t.isActive === false;
            return (
              <Card key={t._id} className={`flex flex-col overflow-hidden ${inactive ? 'opacity-60' : ''}`}>
                <div className="flex aspect-[4/3] items-center justify-center bg-paper-200 grid-paper">
                  {t.thumbnail ? <img src={t.thumbnail} alt="" className="max-h-full max-w-full object-contain p-3" loading="lazy" /> : <LayoutTemplate className="h-6 w-6 text-ink-300" />}
                </div>
                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-display text-sm font-semibold">{t.name}</h3>
                    {inactive && <Badge variant="muted">Inactive</Badge>}
                  </div>
                  {t.description && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{t.description}</p>}
                  <p className="mt-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    {t.widthMm} × {t.heightMm} mm
                  </p>
                  {t.placeholders?.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {t.placeholders.map((ph) => (
                        <span key={ph} className="rounded bg-forest-100 px-1.5 py-0.5 font-mono text-[10px] text-forest">{`{{${ph}}}`}</span>
                      ))}
                    </div>
                  )}
                  <div className="mt-auto flex flex-wrap gap-2 pt-4">
                    {product && (
                      <Button asChild size="sm" variant="outline">
                        <Link to={designerLink(product.slug, { templateId: t._id, widthMm: t.widthMm, heightMm: t.heightMm })}>
                          <PenTool /> Designer
                        </Link>
                      </Button>
                    )}
                    {inactive ? (
                      <Button size="sm" variant="ghost" className="ml-auto" loading={mutate.isPending && mutate.variables?.id === t._id} onClick={() => mutate.mutate({ kind: 'activate', id: t._id })}>
                        Activate
                      </Button>
                    ) : (
                      <Button size="sm" variant="ghost" className="ml-auto text-red-700" onClick={() => setAction({ kind: 'deactivate', t })}>
                        <EyeOff /> Deactivate
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={!!action}
        onOpenChange={(o) => !o && setAction(null)}
        title={`Deactivate “${action?.t.name ?? ''}”?`}
        description="Customers will no longer see this starting layout. Designs already created from it are not affected, and you can reactivate it later."
        confirmLabel="Deactivate template"
        destructive
        loading={mutate.isPending}
        onConfirm={() => action && mutate.mutate({ kind: action.kind, id: action.t._id })}
      />
    </div>
  );
}
