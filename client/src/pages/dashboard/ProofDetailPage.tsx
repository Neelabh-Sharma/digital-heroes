/**
 * Proof detail - shared by /dashboard/proofs/:proofId (customer) and /admin/proofs/:proofId (admin).
 * Customer: approve (explicit checklist + checksum) or request changes on the latest pending version.
 * Admin: issue a new version (with supersede confirmation when an approved version exists).
 *
 * Layout: status banner -> large zoomable preview with version switcher / compare -> specs -> decision bar
 * (inline on desktop, sticky above the bottom nav on mobile) -> comments + audit trail.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, ArrowRight, CheckCircle2, Columns2, Factory, FileText, MessageSquareWarning, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { PageHeader, ErrorState } from '@/components/common/PageHeader';
import { ProofBadge } from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import { errorMessage, get } from '@/services/api';
import { useAuth } from '@/store/auth';
import { cn, formatDate } from '@/lib/utils';
import type { Order, OrderItem, Proof } from '@/types/api';
import { Panel, Spec } from '@/components/dashboard/ui';
import { qk, refId } from '@/components/dashboard/lib';
import { ApprovalLog, ChecksumBadge, CommentThread, VersionList, VersionStatusChip, VersionTabs } from '@/components/proofs/ProofParts';
import { ApproveDialog, IssueVersionDialog, RequestChangesDialog } from '@/components/proofs/ProofDialogs';
import { ProofViewer } from '@/components/proofs/ProofViewer';

type PopOrder = Pick<Order, '_id' | 'orderNumber' | 'status'>;
type PopItem = Pick<OrderItem, '_id' | 'lineNumber' | 'productSnapshot' | 'configuration'>;

export default function ProofDetailPage() {
  const { proofId = '' } = useParams();
  const location = useLocation();
  const user = useAuth((s) => s.user);
  const adminView = location.pathname.startsWith('/admin') && user?.role === 'admin';
  const base = adminView ? '/admin' : '/dashboard';
  const reduceMotion = useReducedMotion();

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
  const selectedIdx = selected ? versions.findIndex((v) => v._id === selected._id) : -1;
  const previous = selectedIdx >= 0 ? versions[selectedIdx + 1] : undefined;
  const approvedVersion = versions.find((v) => v.status === 'approved');

  const [approveOpen, setApproveOpen] = useState(false);
  const [changesOpen, setChangesOpen] = useState(false);
  const [issueOpen, setIssueOpen] = useState(false);
  const [compare, setCompare] = useState(false);
  const [justApproved, setJustApproved] = useState<number>();
  const successRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!previous) setCompare(false);
  }, [previous]);
  useEffect(() => {
    if (justApproved == null || !successRef.current) return;
    successRef.current.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
    successRef.current.focus({ preventScroll: true });
  }, [justApproved, approvedVersion?._id, reduceMotion]);

  if (q.isLoading) return <ProofSkeleton />;
  if (q.isError || !proof) return <ErrorState message={q.error ? errorMessage(q.error) : 'Proof not found'} onRetry={() => q.refetch()} />;

  const order = (typeof proof.order === 'object' ? proof.order : undefined) as PopOrder | undefined;
  const item = (typeof proof.orderItem === 'object' ? proof.orderItem : undefined) as PopItem | undefined;
  const orderId = refId(proof.order);
  const itemId = refId(proof.orderItem) ?? '';
  const productName = item?.productSnapshot?.name ?? 'Order item';
  const canDecide = !adminView && user?.role !== 'admin' && !!selected && selected._id === latest?._id && selected.status === 'pending' && proof.status === 'awaiting_customer';
  const viewingOld = !!selected && !!latest && selected._id !== latest._id;
  const customer = !adminView;

  return (
    <div className="space-y-6">
      <Link to={`${base}/proofs`} className="inline-flex items-center gap-1.5 rounded text-sm font-medium text-ink-600 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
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

      {/* Customer status banners */}
      {customer && proof.status === 'awaiting_customer' && (
        <div className="flex items-start gap-3 rounded-xl border border-copper/40 bg-copper-100/60 p-4 text-sm">
          <MessageSquareWarning className="mt-0.5 h-5 w-5 shrink-0 text-copper-700" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-ink">Your approval is needed before we print</p>
            <p className="mt-0.5 text-ink-600">
              Check every detail on <strong>v{latest?.version}</strong> - zoom in on text and edges. Nothing goes to production until you approve.
            </p>
          </div>
        </div>
      )}
      {customer && proof.status === 'approved' && approvedVersion && (
        <motion.div
          ref={successRef}
          tabIndex={-1}
          initial={justApproved != null && !reduceMotion ? { opacity: 0, y: 8, scale: 0.98 } : false}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
          className="overflow-hidden rounded-xl border border-forest/30 bg-forest-100 focus:outline-none"
          role="status"
        >
          <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-forest text-paper">
              <CheckCircle2 className="h-6 w-6" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-forest">{justApproved != null ? 'Approved just now' : `Approved ${formatDate(approvedVersion.decidedAt, true)}`}</p>
              <h2 className="mt-0.5 font-display text-xl font-bold text-forest">Proof v{approvedVersion.version} approved - production unlocked</h2>
              <p className="mt-1 text-sm text-ink-600">Print files are generated from exactly this version. We will notify you as your order moves through production.</p>
            </div>
            {orderId && (
              <Button asChild variant="secondary" className="shrink-0">
                <Link to={`/dashboard/orders/${orderId}`}>
                  Track order <ArrowRight />
                </Link>
              </Button>
            )}
          </div>
          <ol className="grid grid-cols-3 border-t border-forest/20 bg-forest-100/60 text-center font-mono text-[10px] uppercase tracking-wider">
            <li className="flex items-center justify-center gap-1.5 px-2 py-2.5 text-forest">
              <ShieldCheck className="h-3.5 w-3.5" /> Approved
            </li>
            <li className="flex items-center justify-center gap-1.5 border-x border-forest/20 px-2 py-2.5 font-semibold text-ink">
              <Factory className="h-3.5 w-3.5" /> Production
            </li>
            <li className="px-2 py-2.5 text-ink-400">Dispatch</li>
          </ol>
        </motion.div>
      )}
      {customer && proof.status === 'changes_requested' && (
        <div className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 sm:flex-row sm:items-center">
          <RefreshCw className="h-5 w-5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Change request received</p>
            <p className="mt-0.5">Our studio is preparing a revised proof - we will notify you when it is ready. You can also supply new artwork yourself from the order page.</p>
          </div>
          {orderId && (
            <Button asChild variant="outline" size="sm" className="shrink-0 bg-card">
              <Link to={`/dashboard/orders/${orderId}`}>Revise artwork</Link>
            </Button>
          )}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          {selected ? (
            <Panel
              eyebrow={`Version ${selected.version} of ${versions.length}${selected._id === latest?._id ? ' · latest' : ''}`}
              title={
                <span className="flex flex-wrap items-center gap-2">
                  Proof v{selected.version} <VersionStatusChip status={selected.status} />
                </span>
              }
              action={
                <>
                  {previous && (
                    <Button variant={compare ? 'dark' : 'outline'} size="sm" onClick={() => setCompare((c) => !c)} aria-pressed={compare}>
                      <Columns2 /> {compare ? `Comparing with v${previous.version}` : `Compare with v${previous.version}`}
                    </Button>
                  )}
                  {selected.proofPdfUrl && (
                    <Button asChild variant="outline" size="sm">
                      <a href={selected.proofPdfUrl} target="_blank" rel="noreferrer">
                        <FileText /> PDF proof
                      </a>
                    </Button>
                  )}
                </>
              }
              bodyClassName="p-0 sm:p-0"
            >
              {versions.length > 1 && (
                <div className="border-b px-4 py-3 sm:px-5">
                  <VersionTabs versions={versions} selectedId={selected._id} onSelect={setSelectedId} />
                </div>
              )}
              {viewingOld && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b bg-muted px-4 py-2.5 text-sm text-ink-600 sm:px-5">
                  <span>
                    <strong>{selected.status === 'superseded' ? 'Superseded.' : 'Older version.'}</strong> You are viewing v{selected.version}; v{latest!.version} is the current proof{selected.status === 'superseded' ? ' and this one can no longer be approved' : ''}.
                  </span>
                  <button className="font-semibold text-copper-700 underline underline-offset-2" onClick={() => setSelectedId(latest!._id)}>
                    View v{latest!.version}
                  </button>
                </div>
              )}
              {selected.notes && (
                <div className="border-b bg-paper-50 px-4 py-3 text-sm sm:px-5">
                  <span className="eyebrow mr-2">{previous ? `What changed since v${previous.version}` : 'Studio notes'}</span>
                  <span className="text-ink">{selected.notes}</span>
                </div>
              )}
              <ProofViewer version={selected} compareTo={compare ? previous : undefined} />
              <dl className="grid grid-cols-2 gap-4 border-t p-4 sm:p-5 lg:grid-cols-4">
                <Spec label="Issued">{formatDate(selected.createdAt, true)}</Spec>
                <Spec label="Source">
                  <span className="capitalize">{selected.source}</span>
                </Spec>
                <Spec label="Decided">{selected.decidedAt ? formatDate(selected.decidedAt, true) : 'Not yet'}</Spec>
                {item?.configuration && (
                  <Spec label="Size · qty">
                    {item.configuration.widthMm}×{item.configuration.heightMm} mm · {item.configuration.quantity.toLocaleString('en-IN')}
                  </Spec>
                )}
                <div className="col-span-2 lg:col-span-4">
                  <dt className="mb-1 font-mono text-[10px] uppercase tracking-[0.16em] text-ink-400">Artwork checksum</dt>
                  <dd>
                    <ChecksumBadge checksum={selected.checksum} />
                  </dd>
                </div>
              </dl>
              {canDecide && (
                <div className="hidden items-center gap-3 border-t bg-paper-50 p-5 lg:flex">
                  <p className="mr-auto text-sm text-ink-600">Happy with everything? Approving unlocks production for this item.</p>
                  <Button variant="outline" onClick={() => setChangesOpen(true)}>
                    <RefreshCw /> Request changes
                  </Button>
                  <Button variant="secondary" size="lg" onClick={() => setApproveOpen(true)}>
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
          {approvedVersion && (adminView || proof.status !== 'approved') && (
            <div className="rounded-xl border border-forest/30 bg-forest-100 p-4 text-sm text-forest">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4" /> v{approvedVersion.version} approved
              </div>
              <p className="mt-1 text-xs">Production files are generated from this exact version.</p>
            </div>
          )}
          {customer && (
            <div className="rounded-xl border bg-card p-4 text-xs text-ink-600">
              <p className="eyebrow mb-2">How approval works</p>
              <ol className="list-decimal space-y-1 pl-4">
                <li>Check the watermarked proof - zoom in on text, edges and colours.</li>
                <li>Approve, or request changes with clear notes.</li>
                <li>Approval locks this exact artwork (checksum) and starts production.</li>
              </ol>
            </div>
          )}
        </aside>
      </div>

      {/* Mobile: decision bar stays reachable above the bottom navigation while the customer inspects the proof. */}
      {canDecide && selected && (
        <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 -mx-1 lg:hidden">
          <div className="flex items-center gap-2 rounded-xl border bg-card/95 p-2 shadow-lift backdrop-blur">
            <Button variant="outline" className="h-11 flex-1" onClick={() => setChangesOpen(true)}>
              <RefreshCw /> Changes
            </Button>
            <Button variant="secondary" className={cn('h-11 flex-[1.4]')} onClick={() => setApproveOpen(true)}>
              <CheckCircle2 /> Approve v{selected.version}
            </Button>
          </div>
        </div>
      )}

      {selected && canDecide && (
        <>
          <ApproveDialog open={approveOpen} onOpenChange={setApproveOpen} proofId={proof._id} version={selected} productName={productName} onApproved={(v) => setJustApproved(v.version)} />
          <RequestChangesDialog open={changesOpen} onOpenChange={setChangesOpen} proofId={proof._id} version={selected} />
        </>
      )}
      {adminView && itemId && <IssueVersionDialog open={issueOpen} onOpenChange={setIssueOpen} proofId={proof._id} itemId={itemId} approvedVersion={approvedVersion} />}
    </div>
  );
}

function ProofSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading proof">
      <Skeleton className="h-5 w-24" />
      <div className="space-y-2">
        <Skeleton className="h-3 w-48" />
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-5 w-56 rounded-full" />
      </div>
      <Skeleton className="h-[76px] rounded-xl" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Skeleton className="h-[640px] rounded-xl" />
        <Skeleton className="h-[300px] rounded-xl" />
      </div>
    </div>
  );
}
