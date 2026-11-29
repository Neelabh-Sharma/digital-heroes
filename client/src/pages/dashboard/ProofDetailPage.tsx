/**
 * Proof detail - shared by /dashboard/proofs/:proofId (customer) and /admin/proofs/:proofId (admin).
 * Customer: approve (explicit statement + checksum) or request changes on the latest pending version.
 * Admin: issue a new version (with supersede confirmation when an approved version exists).
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, FileText, ImageOff, MessageSquareWarning, Plus, RefreshCw } from 'lucide-react';
import { PageHeader, ErrorState } from '@/components/common/PageHeader';
import { ProofBadge } from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import { errorMessage, get } from '@/services/api';
import { useAuth } from '@/store/auth';
import { formatDate } from '@/lib/utils';
import type { Order, OrderItem, Proof } from '@/types/api';
import { Panel, Spec } from '@/components/dashboard/ui';
import { qk, refId } from '@/components/dashboard/lib';
import { ApprovalLog, ChecksumBadge, CommentThread, VersionList, VersionStatusChip } from '@/components/proofs/ProofParts';
import { ApproveDialog, IssueVersionDialog, RequestChangesDialog } from '@/components/proofs/ProofDialogs';

type PopOrder = Pick<Order, '_id' | 'orderNumber' | 'status'>;
type PopItem = Pick<OrderItem, '_id' | 'lineNumber' | 'productSnapshot' | 'configuration'>;

export default function ProofDetailPage() {
  const { proofId = '' } = useParams();
  const location = useLocation();
  const user = useAuth((s) => s.user);
  const adminView = location.pathname.startsWith('/admin') && user?.role === 'admin';
  const base = adminView ? '/admin' : '/dashboard';

  const q = useQuery({ queryKey: qk.proof(proofId), queryFn: () => get<Proof>(`/proofs/${proofId}`), enabled: !!proofId });
  const proof = q.data;

  const versions = useMemo(() => [...(proof?.versions ?? [])].sort((a, b) => b.version - a.version), [proof?.versions]);
  const latest = versions[0];
  const [selectedId, setSelectedId] = useState<string>();
  useEffect(() => {
    // Default to the latest version; keep the user's selection across refetches if it still exists.
    if (versions.length && (!selectedId || !versions.some((v) => v._id === selectedId))) setSelectedId(versions[0]._id);
  }, [versions, selectedId]);
  const selected = versions.find((v) => v._id === selectedId) ?? latest;
  const approvedVersion = versions.find((v) => v.status === 'approved');

  const [approveOpen, setApproveOpen] = useState(false);
  const [changesOpen, setChangesOpen] = useState(false);
  const [issueOpen, setIssueOpen] = useState(false);

  if (q.isLoading) return <ProofSkeleton />;
  if (q.isError || !proof) return <ErrorState message={q.error ? errorMessage(q.error) : 'Proof not found'} onRetry={() => q.refetch()} />;

  const order = (typeof proof.order === 'object' ? proof.order : undefined) as PopOrder | undefined;
  const item = (typeof proof.orderItem === 'object' ? proof.orderItem : undefined) as PopItem | undefined;
  const orderId = refId(proof.order);
  const itemId = refId(proof.orderItem) ?? '';
  const productName = item?.productSnapshot?.name ?? 'Order item';
  const canDecide = !adminView && user?.role !== 'admin' && !!selected && selected._id === latest?._id && selected.status === 'pending' && proof.status === 'awaiting_customer';

  return (
    <div className="space-y-6">
      <Link to={`${base}/proofs`} className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-600 hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> All proofs
      </Link>
      <PageHeader
        eyebrow={`Proof · ${order?.orderNumber ?? 'Order'}${item ? ` · line ${item.lineNumber}` : ''}`}
        title={productName}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <ProofBadge state={proof.status} />
            <span>
              {versions.length} version{versions.length === 1 ? '' : 's'} · updated {formatDate(proof.updatedAt, true)}
            </span>
          </span>
        }
        actions={
          <>
            {orderId && (
              <Button asChild variant="outline" size="sm">
                <Link to={`${base}/orders/${orderId}`}>View order</Link>
              </Button>
            )}
            {adminView && itemId && (
              <Button size="sm" onClick={() => setIssueOpen(true)}>
                <Plus /> Issue new version
              </Button>
            )}
          </>
        }
      />

      {proof.status === 'awaiting_customer' && !adminView && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-copper/30 bg-copper-100/60 p-4 text-sm text-copper-700">
          <MessageSquareWarning className="h-5 w-5 shrink-0" />
          <span className="min-w-0 flex-1">Your approval is needed before we can print. Check every detail on version {latest?.version} below.</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          {selected ? (
            <Panel
              eyebrow={`Version ${selected.version} of ${versions.length}`}
              title={
                <span className="flex flex-wrap items-center gap-2">
                  Proof v{selected.version} <VersionStatusChip status={selected.status} />
                </span>
              }
              action={
                selected.proofPdfUrl ? (
                  <Button asChild variant="outline" size="sm">
                    <a href={selected.proofPdfUrl} target="_blank" rel="noreferrer">
                      <FileText /> PDF proof
                    </a>
                  </Button>
                ) : undefined
              }
              bodyClassName="p-0 sm:p-0"
            >
              {selected.status === 'superseded' && (
                <div className="border-b bg-muted px-4 py-2.5 text-sm text-ink-600 sm:px-5">
                  <strong>Superseded.</strong> This version has been replaced by a newer one and can no longer be approved.{' '}
                  {latest && latest._id !== selected._id && (
                    <button className="font-semibold text-copper-700 underline" onClick={() => setSelectedId(latest._id)}>
                      View v{latest.version}
                    </button>
                  )}
                </div>
              )}
              <div className="relative flex min-h-[280px] items-center justify-center bg-paper-200 p-4 grid-paper sm:min-h-[420px] sm:p-8">
                {selected.previewUrl ? (
                  <img src={selected.previewUrl} alt={`Watermarked proof version ${selected.version}`} className={`max-h-[70vh] max-w-full rounded shadow-lift ${selected.status === 'superseded' ? 'opacity-60 grayscale' : ''}`} />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-center text-sm text-ink-400">
                    <ImageOff className="h-8 w-8" />
                    Preview image not available for this version{selected.proofPdfUrl ? ' - open the PDF proof instead.' : '.'}
                  </div>
                )}
                <span className="absolute left-3 top-3 rounded bg-ink/85 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-paper">Watermarked proof · not for print</span>
              </div>
              <div className="grid gap-4 border-t p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-4">
                <Spec label="Issued">{formatDate(selected.createdAt, true)}</Spec>
                <Spec label="Source">{selected.source}</Spec>
                <Spec label="Decided">{selected.decidedAt ? formatDate(selected.decidedAt, true) : '-'}</Spec>
                {item?.configuration && (
                  <Spec label="Size · qty">
                    {item.configuration.widthMm}×{item.configuration.heightMm} mm · {item.configuration.quantity}
                  </Spec>
                )}
                <div className="sm:col-span-2 lg:col-span-4">
                  <div className="mb-1 font-mono text-[10px] uppercase tracking-[0.16em] text-ink-400">Artwork checksum</div>
                  <ChecksumBadge checksum={selected.checksum} />
                </div>
                {selected.notes && (
                  <div className="rounded-lg bg-paper-50 p-3 text-sm sm:col-span-2 lg:col-span-4">
                    <div className="eyebrow mb-1">Studio notes</div>
                    {selected.notes}
                  </div>
                )}
              </div>
              {canDecide && (
                <div className="flex flex-col gap-2 border-t bg-paper-50 p-4 sm:flex-row sm:items-center sm:justify-end sm:p-5">
                  <p className="mr-auto text-xs text-muted-foreground">Only approve when everything is exactly right.</p>
                  <Button variant="outline" onClick={() => setChangesOpen(true)}>
                    <RefreshCw /> Request changes
                  </Button>
                  <Button variant="secondary" onClick={() => setApproveOpen(true)}>
                    <CheckCircle2 /> Approve v{selected.version}
                  </Button>
                </div>
              )}
            </Panel>
          ) : (
            <Panel title="No versions yet">
              <p className="text-sm text-muted-foreground">{adminView ? 'Issue the first proof version to send it to the customer.' : 'Our studio is preparing your proof. You will be notified when it is ready.'}</p>
            </Panel>
          )}

          <Panel title="Comments & change requests">
            <CommentThread proofId={proof._id} comments={proof.comments ?? []} version={selected} />
          </Panel>

          <Panel title="Approval log" eyebrow="Audit trail">
            <ApprovalLog approvals={proof.approvals ?? []} />
          </Panel>
        </div>

        <aside className="min-w-0 space-y-4">
          <Panel title="Version history">
            {versions.length ? <VersionList versions={versions} selectedId={selected?._id} onSelect={setSelectedId} /> : <p className="text-sm text-muted-foreground">No versions issued.</p>}
          </Panel>
          {approvedVersion && (
            <div className="rounded-xl border border-forest/30 bg-forest-100 p-4 text-sm text-forest">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4" /> v{approvedVersion.version} approved
              </div>
              <p className="mt-1 text-xs">Production files are generated from this exact version.</p>
            </div>
          )}
        </aside>
      </div>

      {selected && canDecide && (
        <>
          <ApproveDialog open={approveOpen} onOpenChange={setApproveOpen} proofId={proof._id} version={selected} productName={productName} />
          <RequestChangesDialog open={changesOpen} onOpenChange={setChangesOpen} proofId={proof._id} version={selected} />
        </>
      )}
      {adminView && itemId && <IssueVersionDialog open={issueOpen} onOpenChange={setIssueOpen} proofId={proof._id} itemId={itemId} approvedVersion={approvedVersion} />}
    </div>
  );
}

function ProofSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-5 w-24" />
      <Skeleton className="h-10 w-72" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Skeleton className="h-[480px] rounded-xl" />
        <Skeleton className="h-[300px] rounded-xl" />
      </div>
    </div>
  );
}
