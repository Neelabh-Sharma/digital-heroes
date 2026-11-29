/** Proof page building blocks: version list, comment thread, approval log. */
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, MessageSquare, Send, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/card';
import { Textarea } from '@/components/ui/input';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/misc';
import { errorMessage, post } from '@/services/api';
import { cn, formatDate } from '@/lib/utils';
import type { ProofApproval, ProofComment, ProofVersion } from '@/types/api';
import { qk } from '@/components/dashboard/lib';

const VERSION_STATUS: Record<ProofVersion['status'], { label: string; variant: 'copper' | 'forest' | 'warning' | 'muted' }> = {
  pending: { label: 'Awaiting approval', variant: 'copper' },
  approved: { label: 'Approved', variant: 'forest' },
  changes_requested: { label: 'Changes requested', variant: 'warning' },
  superseded: { label: 'Superseded', variant: 'muted' },
};

export function VersionStatusChip({ status }: { status: ProofVersion['status'] }) {
  const s = VERSION_STATUS[status] ?? VERSION_STATUS.pending;
  return <Badge variant={s.variant}>{s.label}</Badge>;
}

export function shortChecksum(c?: string) {
  if (!c) return '-';
  return c.length > 16 ? `${c.slice(0, 8)}…${c.slice(-8)}` : c;
}

export function ChecksumBadge({ checksum }: { checksum?: string }) {
  const [copied, setCopied] = useState(false);
  if (!checksum) return null;
  return (
    <button
      onClick={() => {
        navigator.clipboard?.writeText(checksum).then(
          () => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          },
          () => toast.error('Could not copy checksum'),
        );
      }}
      title={`SHA-256 ${checksum}`}
      className="inline-flex max-w-full items-center gap-1.5 rounded-md border bg-paper-50 px-2 py-1 font-mono text-[11px] text-ink-600 hover:border-ink-300"
    >
      <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-forest" />
      <span className="truncate">sha256 {shortChecksum(checksum)}</span>
      {copied ? <Check className="h-3 w-3 shrink-0 text-forest" /> : <Copy className="h-3 w-3 shrink-0" />}
    </button>
  );
}

export function VersionList({ versions, selectedId, onSelect }: { versions: ProofVersion[]; selectedId?: string; onSelect: (id: string) => void }) {
  return (
    <ol className="space-y-2">
      {versions.map((v) => (
        <li key={v._id}>
          <button
            onClick={() => onSelect(v._id)}
            aria-current={selectedId === v._id}
            className={cn(
              'flex w-full items-start gap-3 rounded-lg border bg-card p-3 text-left transition-colors hover:border-ink-300',
              selectedId === v._id && 'border-copper ring-1 ring-copper',
              v.status === 'superseded' && 'opacity-70',
            )}
          >
            <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-md font-mono text-xs font-semibold', v.status === 'approved' ? 'bg-forest text-paper' : v.status === 'superseded' ? 'bg-muted text-ink-400 line-through' : 'bg-ink text-paper')}>
              v{v.version}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-1.5">
                <VersionStatusChip status={v.status} />
                <span className="font-mono text-[10px] uppercase text-muted-foreground">{v.source}</span>
              </span>
              <span className="mt-1 block font-mono text-[11px] text-muted-foreground">{formatDate(v.createdAt, true)}</span>
              {v.notes && <span className="mt-1 line-clamp-2 block text-xs text-ink-600">{v.notes}</span>}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/**
 * Horizontal version switcher shown above the preview: newest first, each chip labelled with
 * version, "latest" marker, decision and date so versions are easy to tell apart at a glance.
 */
export function VersionTabs({ versions, selectedId, onSelect }: { versions: ProofVersion[]; selectedId?: string; onSelect: (id: string) => void }) {
  if (versions.length < 2) return null;
  const latestId = versions[0]?._id;
  return (
    <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Proof versions">
      {versions.map((v) => {
        const active = v._id === selectedId;
        const dot = v.status === 'approved' ? 'bg-forest' : v.status === 'changes_requested' ? 'bg-amber-500' : v.status === 'superseded' ? 'bg-ink-300' : 'bg-copper';
        return (
          <button
            key={v._id}
            role="tab"
            aria-selected={active}
            onClick={() => onSelect(v._id)}
            className={cn(
              'flex shrink-0 items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              active ? 'border-ink bg-ink text-paper' : 'bg-card text-ink-600 hover:border-ink-300',
            )}
          >
            <span className="font-mono text-xs font-semibold">v{v.version}</span>
            <span className="flex flex-col leading-tight">
              <span className="flex items-center gap-1.5 text-[11px] font-medium">
                <span className={cn('h-1.5 w-1.5 rounded-full', dot)} aria-hidden />
                {v._id === latestId ? 'Latest · ' : ''}
                {VERSION_STATUS[v.status]?.label ?? v.status}
              </span>
              <span className={cn('font-mono text-[10px]', active ? 'text-ink-300' : 'text-muted-foreground')}>{formatDate(v.createdAt)}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Comment thread across all versions; new comments attach to the selected version. */
export function CommentThread({ proofId, comments, version }: { proofId: string; comments: ProofComment[]; version?: ProofVersion }) {
  const qc = useQueryClient();
  const [message, setMessage] = useState('');
  const send = useMutation({
    mutationFn: () => post(`/proofs/versions/${version!._id}/comments`, { message: message.trim() }),
    onSuccess: () => {
      setMessage('');
      qc.invalidateQueries({ queryKey: qk.proof(proofId) });
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not post comment')),
  });
  const sorted = [...comments].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  return (
    <div className="space-y-4">
      {!sorted.length ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <MessageSquare className="h-4 w-4" /> No comments yet.
        </p>
      ) : (
        <ul className="space-y-3">
          {sorted.map((c) => (
            <li key={c._id} className={cn('flex', c.authorRole === 'admin' ? 'justify-start' : 'justify-end')}>
              <div
                className={cn(
                  'max-w-[88%] rounded-xl border px-3.5 py-2.5 text-sm',
                  c.kind === 'change_request' ? 'border-amber-200 bg-amber-50' : c.authorRole === 'admin' ? 'bg-card' : 'border-ink-700 bg-ink text-paper',
                )}
              >
                <div className={cn('mb-1 flex flex-wrap items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider', c.authorRole === 'customer' && c.kind !== 'change_request' ? 'text-ink-300' : 'text-muted-foreground')}>
                  <span className="font-semibold">{c.authorName}</span>
                  <span>· {c.authorRole === 'admin' ? 'Digital Heroes' : 'customer'}</span>
                  <span>· v{c.version}</span>
                  {c.kind === 'change_request' && <span className="rounded bg-amber-200 px-1 text-amber-900">change request</span>}
                </div>
                <p className="whitespace-pre-wrap break-words">{c.message}</p>
                <div className={cn('mt-1 font-mono text-[10px]', c.authorRole === 'customer' && c.kind !== 'change_request' ? 'text-ink-300' : 'text-muted-foreground')}>{formatDate(c.createdAt, true)}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {version && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (message.trim()) send.mutate();
          }}
          className="space-y-2"
        >
          <Textarea value={message} onChange={(e) => setMessage(e.target.value)} placeholder={`Comment on v${version.version}…`} maxLength={2000} className="min-h-[70px]" aria-label="Comment" />
          <div className="flex justify-end">
            <Button type="submit" variant="outline" size="sm" disabled={!message.trim()} loading={send.isPending}>
              <Send /> Post comment
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

export function ApprovalLog({ approvals }: { approvals: ProofApproval[] }) {
  if (!approvals.length) return <p className="text-sm text-muted-foreground">No approvals recorded yet.</p>;
  return (
    <div className="-mx-4 sm:-mx-5">
      <Table>
        <THead>
          <TR>
            <TH>Version</TH>
            <TH>Approved by</TH>
            <TH>When</TH>
            <TH>Method</TH>
            <TH>IP</TH>
            <TH>Checksum</TH>
          </TR>
        </THead>
        <TBody>
          {approvals.map((a) => (
            <TR key={a._id}>
              <TD className="font-mono text-xs font-semibold">v{a.version}</TD>
              <TD>
                <div className="whitespace-nowrap text-sm font-medium">{a.approvedByName}</div>
                <div className="text-xs text-muted-foreground">{a.approvedByEmail}</div>
              </TD>
              <TD className="whitespace-nowrap font-mono text-xs">{formatDate(a.approvedAt, true)}</TD>
              <TD>
                <Badge variant={a.method === 'customer' ? 'forest' : 'outline'}>{a.method === 'customer' ? 'Customer' : 'Reorder carry-over'}</Badge>
              </TD>
              <TD className="font-mono text-xs">{a.ip ?? '-'}</TD>
              <TD className="font-mono text-[11px] text-muted-foreground" title={a.checksum}>
                {shortChecksum(a.checksum)}
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </div>
  );
}
