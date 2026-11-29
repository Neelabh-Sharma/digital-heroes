/** Saved designs: open in designer, duplicate, preview (server-rendered PNG with guides), archive. */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Copy, Eye, MoreHorizontal, Palette, PenTool } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState, ErrorState, PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, Skeleton } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/misc';
import { del, errorMessage, post } from '@/services/api';
import { formatDate } from '@/lib/utils';
import type { Design, Product } from '@/types/api';
import { fetchPage, qk, refId } from '@/components/dashboard/lib';
import { CardGridSkeleton, ConfirmDialog, Pagination } from '@/components/dashboard/ui';
import { designerLink } from '@/components/orders/ReviseArtworkDialog';

export default function DesignsPage() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [archiveTarget, setArchiveTarget] = useState<Design | null>(null);
  const [preview, setPreview] = useState<{ design: Design; url?: string } | null>(null);

  const q = useQuery({ queryKey: [...qk.designs, 'list', page], queryFn: () => fetchPage<Design>('/designs', { page, limit: 12 }), placeholderData: keepPreviousData });

  // Design.product may arrive as an id; resolve slugs from the public catalogue in that case.
  const needsLookup = !!q.data?.data.some((d) => typeof d.product !== 'object');
  const products = useQuery({ queryKey: [...qk.products, 'slug-map'], queryFn: () => fetchPage<Product>('/products', { limit: 100 }), enabled: needsLookup, staleTime: 5 * 60_000 });
  const productById = useMemo(() => new Map((products.data?.data ?? []).map((p) => [p._id, p])), [products.data]);
  const productOf = (d: Design): Pick<Product, '_id' | 'slug' | 'name'> | undefined => (typeof d.product === 'object' ? d.product : productById.get(d.product));

  const invalidate = () => qc.invalidateQueries({ queryKey: qk.designs });
  const duplicate = useMutation({
    mutationFn: (id: string) => post<Design>(`/designs/${id}/duplicate`),
    onSuccess: (d) => {
      toast.success(`Duplicated as “${d?.name ?? 'copy'}”`);
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not duplicate design')),
  });
  const archive = useMutation({
    mutationFn: (id: string) => del(`/designs/${id}`),
    onSuccess: () => {
      toast.success('Design archived');
      setArchiveTarget(null);
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not archive design')),
  });
  const renderPreview = useMutation({
    mutationFn: (id: string) => post<{ url: string }>(`/designs/${id}/preview`),
    onSuccess: (r, id) => setPreview((p) => (p && p.design._id === id ? { ...p, url: r.url } : p)),
    onError: (e) => {
      toast.error(errorMessage(e, 'Could not render preview'));
      setPreview(null);
    },
  });

  function openPreview(d: Design) {
    setPreview({ design: d });
    renderPreview.mutate(d._id);
  }

  return (
    <div>
      <PageHeader
        eyebrow="Designs"
        title="Saved designs"
        description="Designs you created in the online designer. Open one to edit and order again."
        actions={
          <Button asChild>
            <Link to="/products">
              <PenTool /> New design
            </Link>
          </Button>
        }
      />
      {q.isLoading ? (
        <CardGridSkeleton count={6} className="lg:grid-cols-4" />
      ) : q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState
          icon={<Palette className="h-5 w-5" />}
          title="No saved designs yet"
          description="Pick a product and choose “Design online” to create artwork in your browser. Saved designs show up here."
          action={
            <Button asChild variant="outline">
              <Link to="/products">Browse products</Link>
            </Button>
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {q.data.data.map((d) => {
              const product = productOf(d);
              const href = product ? designerLink(product.slug, { designId: d._id, widthMm: d.widthMm, heightMm: d.heightMm }) : undefined;
              return (
                <Card key={d._id} className="group flex flex-col overflow-hidden">
                  <button onClick={() => openPreview(d)} className="relative flex aspect-[4/3] items-center justify-center bg-paper-200 grid-paper" aria-label={`Preview ${d.name}`}>
                    {d.thumbnailUrl ? (
                      <img src={d.thumbnailUrl} alt="" className="max-h-full max-w-full object-contain p-3 transition-transform group-hover:scale-[1.02]" loading="lazy" />
                    ) : (
                      <span className="flex flex-col items-center gap-1 text-ink-300">
                        <Palette className="h-6 w-6" />
                        <span className="font-mono text-[10px] uppercase">Click to render preview</span>
                      </span>
                    )}
                    <span className="absolute right-2 top-2 rounded bg-ink/80 px-1.5 py-0.5 font-mono text-[10px] text-paper">v{d.version}</span>
                  </button>
                  <div className="flex flex-1 flex-col p-4">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate font-display text-sm font-semibold">{d.name}</h3>
                        <p className="truncate text-xs text-muted-foreground">{product?.name ?? (products.isLoading ? 'Loading product…' : 'Product')}</p>
                      </div>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="-mr-2 -mt-1 h-8 w-8" aria-label={`Actions for ${d.name}`}>
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => openPreview(d)}>
                            <Eye /> Preview
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => duplicate.mutate(d._id)} disabled={duplicate.isPending}>
                            <Copy /> Duplicate
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onSelect={() => setArchiveTarget(d)} className="text-red-700 focus:bg-red-50">
                            <Archive /> Archive
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                    <div className="mt-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      {d.widthMm} × {d.heightMm} mm · {d.elements?.length ?? 0} elements
                      {d.placeholders?.length ? ` · ${d.placeholders.length} fields` : ''}
                    </div>
                    <div className="font-mono text-[10px] text-muted-foreground">Updated {formatDate(d.updatedAt)}</div>
                    <div className="mt-auto pt-3">
                      {href ? (
                        <Button asChild size="sm" className="w-full">
                          <Link to={href}>
                            <PenTool /> Open in designer
                          </Link>
                        </Button>
                      ) : (
                        <Button size="sm" className="w-full" disabled>
                          Open in designer
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
          <Pagination meta={q.data.meta} onPage={setPage} />
        </>
      )}

      <ConfirmDialog
        open={!!archiveTarget}
        onOpenChange={(o) => !o && setArchiveTarget(null)}
        title={`Archive “${archiveTarget?.name ?? ''}”?`}
        description="The design is removed from this list. Orders that already use it keep their artwork snapshot."
        confirmLabel="Archive design"
        destructive
        loading={archive.isPending}
        onConfirm={() => archiveTarget && archive.mutate(archiveTarget._id)}
      />

      <Dialog open={!!preview} onOpenChange={(o) => !o && setPreview(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{preview?.design.name}</DialogTitle>
            <DialogDescription>
              Server-rendered preview with trim, bleed and safe-area guides · {preview?.design.widthMm} × {preview?.design.heightMm} mm
            </DialogDescription>
          </DialogHeader>
          <div className="flex min-h-[260px] items-center justify-center rounded-lg bg-paper-200 p-4 grid-paper">
            {preview?.url ? <img src={preview.url} alt={`Preview of ${preview.design.name}`} className="max-h-[65vh] max-w-full rounded shadow-lift" /> : <Skeleton className="h-64 w-full max-w-md" />}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
