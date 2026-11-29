/**
 * Replace the artwork on an order item before its proof is approved:
 *  - pick a saved design for the same product (optionally after editing it in the designer), or
 *  - upload print-ready file(s) via the shared ArtworkUploader.
 * -> PATCH /orders/:orderId/items/:itemId/artwork  ({ designId } | { artworkFileIds })
 * The server snapshots the new artwork and issues a new proof version.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, FileText, Palette, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/misc';
import { ArtworkUploader } from '@/components/upload/ArtworkUploader';
import { errorMessage, patch } from '@/services/api';
import { cn, formatDate } from '@/lib/utils';
import type { ArtworkFile, Design, OrderItem } from '@/types/api';
import { fetchPage, formatBytes, qk, refId } from '@/components/dashboard/lib';

export function designerLink(slug: string, opts: { designId?: string; templateId?: string; widthMm?: number; heightMm?: number; quantity?: number }) {
  const p = new URLSearchParams();
  if (opts.widthMm) p.set('w', String(opts.widthMm));
  if (opts.heightMm) p.set('h', String(opts.heightMm));
  if (opts.quantity) p.set('qty', String(opts.quantity));
  if (opts.designId) p.set('design', opts.designId);
  if (opts.templateId) p.set('template', opts.templateId);
  return `/designer/${slug}?${p.toString()}`;
}

export function ReviseArtworkDialog({ open, onOpenChange, orderId, item }: { open: boolean; onOpenChange: (o: boolean) => void; orderId: string; item: OrderItem }) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<'design' | 'upload'>(item.artworkSource === 'upload' ? 'upload' : 'design');
  const [designId, setDesignId] = useState<string | undefined>();
  const [files, setFiles] = useState<ArtworkFile[]>([]);

  const designs = useQuery({
    queryKey: [...qk.designs, 'for-product', item.product],
    queryFn: () => fetchPage<Design>('/designs', { limit: 50 }),
    enabled: open && tab === 'design',
    select: (r) => r.data.filter((d) => refId(d.product) === refId(item.product)),
  });

  const submit = useMutation({
    mutationFn: () => patch(`/orders/${orderId}/items/${item._id}/artwork`, tab === 'design' ? { designId } : { artworkFileIds: files.map((f) => f._id) }),
    onSuccess: () => {
      toast.success('Artwork updated', { description: 'A new proof version will be prepared for your approval.' });
      qc.invalidateQueries({ queryKey: qk.orders });
      qc.invalidateQueries({ queryKey: qk.proofs });
      onOpenChange(false);
      setFiles([]);
      setDesignId(undefined);
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not update artwork')),
  });

  const canSubmit = tab === 'design' ? !!designId : files.length > 0;
  const cfg = item.configuration;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Revise artwork · line {item.lineNumber}</DialogTitle>
          <DialogDescription>
            {item.productSnapshot.name} · {cfg.widthMm} × {cfg.heightMm} mm. Replacing the artwork creates a new proof version; earlier versions stay in the proof history.
          </DialogDescription>
        </DialogHeader>

        <Tabs value={tab} onValueChange={(v) => setTab(v as 'design' | 'upload')}>
          <TabsList>
            <TabsTrigger value="design">
              <Palette className="mr-1.5 h-4 w-4" /> Saved design
            </TabsTrigger>
            <TabsTrigger value="upload">
              <Upload className="mr-1.5 h-4 w-4" /> Upload file
            </TabsTrigger>
          </TabsList>

          <TabsContent value="design" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed bg-paper-50 p-3 text-xs text-muted-foreground">
              <span>Need to change something? Edit in the designer and save, then pick the updated design below.</span>
              <Button asChild variant="outline" size="sm">
                <Link to={designerLink(item.productSnapshot.slug, { designId: item.design, widthMm: cfg.widthMm, heightMm: cfg.heightMm, quantity: cfg.quantity })} target="_blank" rel="noreferrer">
                  Open designer <ExternalLink />
                </Link>
              </Button>
            </div>
            {designs.isLoading ? (
              <div className="grid gap-3 sm:grid-cols-3">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-36" />
                ))}
              </div>
            ) : designs.isError ? (
              <p className="text-sm text-red-700">{errorMessage(designs.error)}</p>
            ) : !designs.data?.length ? (
              <p className="rounded-lg bg-muted p-4 text-sm text-muted-foreground">No saved designs for this product yet. Create one in the designer, or upload a print-ready file instead.</p>
            ) : (
              <div className="grid max-h-[40vh] gap-3 overflow-y-auto sm:grid-cols-3">
                {designs.data.map((d) => (
                  <button
                    key={d._id}
                    onClick={() => setDesignId(d._id)}
                    className={cn('overflow-hidden rounded-lg border bg-card text-left transition-shadow hover:shadow-card', designId === d._id && 'ring-2 ring-copper')}
                  >
                    <div className="flex aspect-[4/3] items-center justify-center bg-paper-200 grid-paper">
                      {d.thumbnailUrl ? <img src={d.thumbnailUrl} alt="" className="max-h-full max-w-full object-contain" /> : <Palette className="h-6 w-6 text-ink-300" />}
                    </div>
                    <div className="p-2">
                      <div className="truncate text-sm font-medium">{d.name}</div>
                      <div className="font-mono text-[10px] text-muted-foreground">
                        {d.widthMm}×{d.heightMm} mm · v{d.version} · {formatDate(d.updatedAt)}
                      </div>
                      {d._id === item.design && <div className="mt-1 font-mono text-[10px] uppercase text-copper-700">current</div>}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="upload" className="space-y-3">
            <ArtworkUploader purpose="print-ready" onUploaded={(f) => setFiles((prev) => [...prev, f])} />
            {files.length > 0 && (
              <ul className="space-y-1.5">
                {files.map((f) => (
                  <li key={f._id} className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm">
                    <FileText className="h-4 w-4 text-ink-400" />
                    <span className="min-w-0 flex-1 truncate">{f.originalName}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">{formatBytes(f.sizeBytes)}</span>
                    <button onClick={() => setFiles((prev) => prev.filter((x) => x._id !== f._id))} aria-label={`Remove ${f.originalName}`} className="rounded p-1 hover:bg-muted">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </TabsContent>
        </Tabs>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!canSubmit} loading={submit.isPending} onClick={() => submit.mutate()}>
            Submit revised artwork
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
