/** Proof decision dialogs: customer approve / request changes, admin issue new version. */
import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label, Textarea } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/misc';
import { errorCode, errorMessage, post } from '@/services/api';
import { cn } from '@/lib/utils';
import type { ProofVersion } from '@/types/api';
import { qk } from '@/components/dashboard/lib';
import { ChecksumBadge } from './ProofParts';

function useProofInvalidation(proofId: string) {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: qk.proof(proofId) });
    qc.invalidateQueries({ queryKey: qk.proofs });
    qc.invalidateQueries({ queryKey: qk.orders });
    qc.invalidateQueries({ queryKey: qk.notifications });
  };
}

const APPROVAL_CHECKS = [
  { id: 'text', label: 'Spelling, names, numbers and dates are correct' },
  { id: 'layout', label: 'Layout, positions and colours look the way I want' },
  { id: 'spec', label: 'Size, quantity, material and finish on the order are right' },
  { id: 'final', label: 'I understand it will be printed exactly as shown (without the watermark), and changes after approval may need a new order' },
] as const;

/**
 * Explicit approval: the customer ticks every checklist item. The checksum of the exact artwork shown is
 * sent back so the server can refuse if the version changed underneath (POST /proofs/versions/:id/approve).
 */
export function ApproveDialog({
  open,
  onOpenChange,
  proofId,
  version,
  productName,
  onApproved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  proofId: string;
  version: ProofVersion;
  productName: string;
  /** called after the server confirms the approval */
  onApproved?: (version: ProofVersion) => void;
}) {
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const allChecked = APPROVAL_CHECKS.every((c) => checked[c.id]);
  const remaining = APPROVAL_CHECKS.filter((c) => !checked[c.id]).length;
  const invalidate = useProofInvalidation(proofId);
  const approve = useMutation({
    mutationFn: () => post(`/proofs/versions/${version._id}/approve`, { checksum: version.checksum }),
    onSuccess: () => {
      toast.success(`Proof v${version.version} approved - production unlocked`, { description: 'We will print from this exact version and keep you posted.' });
      invalidate();
      setChecked({});
      onOpenChange(false);
      onApproved?.(version);
    },
    onError: (e) => {
      if (errorCode(e) === 'CHECKSUM_MISMATCH') toast.error('This proof was updated since you opened it. Please review the latest version.');
      else toast.error(errorMessage(e, 'Approval failed'));
      invalidate();
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (approve.isPending) return;
        if (!o) setChecked({});
        onOpenChange(o);
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Approve proof v{version.version} for production?</DialogTitle>
          <DialogDescription>{productName}. Approval is final for this version - it unlocks production, and print files are generated from exactly this artwork.</DialogDescription>
        </DialogHeader>
        <fieldset className="space-y-0.5 rounded-lg border bg-paper-50 p-1.5">
          <legend className="sr-only">Approval checklist - tick every item</legend>
          {APPROVAL_CHECKS.map((c) => {
            const id = `approve-${c.id}`;
            return (
              <label key={c.id} htmlFor={id} className="flex cursor-pointer items-start gap-3 rounded-md p-2.5 text-sm transition-colors hover:bg-card">
                <Checkbox id={id} checked={!!checked[c.id]} onCheckedChange={(v) => setChecked((prev) => ({ ...prev, [c.id]: v === true }))} className="mt-0.5" />
                <span className={cn(checked[c.id] ? 'text-ink' : 'text-ink-600')}>{c.label}</span>
              </label>
            );
          })}
        </fieldset>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>Artwork fingerprint of this version</span>
          <ChecksumBadge checksum={version.checksum} />
        </div>
        <DialogFooter className="sm:items-center">
          <p className="text-xs text-muted-foreground sm:mr-auto" aria-live="polite">
            {allChecked ? 'Ready to approve.' : `Tick ${remaining} more item${remaining === 1 ? '' : 's'} to approve.`}
          </p>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={approve.isPending}>
            Not yet
          </Button>
          <Button variant="secondary" disabled={!allChecked} loading={approve.isPending} onClick={() => approve.mutate()}>
            <CheckCircle2 /> Approve v{version.version}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const CHANGE_TOPICS = ['Text / spelling', 'Colours', 'Layout / position', 'Image quality', 'Size / format'];
const MIN_CHANGE = 5;

export function RequestChangesDialog({ open, onOpenChange, proofId, version }: { open: boolean; onOpenChange: (o: boolean) => void; proofId: string; version: ProofVersion }) {
  const [message, setMessage] = useState('');
  const [touched, setTouched] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const invalidate = useProofInvalidation(proofId);
  const req = useMutation({
    mutationFn: () => post(`/proofs/versions/${version._id}/request-changes`, { message: message.trim() }),
    onSuccess: () => {
      toast.success(`Change request sent for v${version.version}`, { description: 'Our studio will prepare a revised proof. You can also upload new artwork from the order page.' });
      invalidate();
      setMessage('');
      setTouched(false);
      onOpenChange(false);
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not send change request')),
  });
  const tooShort = message.trim().length < MIN_CHANGE;
  const submit = () => {
    setTouched(true);
    if (!tooShort && !req.isPending) req.mutate();
  };
  const addTopic = (topic: string) => {
    setMessage((m) => `${m.trimEnd()}${m.trim() ? '\n' : ''}${topic}: `);
    requestAnimationFrame(() => {
      const el = area.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setTouched(false);
        onOpenChange(o);
      }}
    >
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          area.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Request changes to v{version.version}</DialogTitle>
          <DialogDescription>Tell us exactly what should change. Specific notes - what, where and to what - get the next version right first time.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="space-y-3"
        >
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Add a topic line">
            {CHANGE_TOPICS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => addTopic(t)}
                className="rounded-full border bg-card px-2.5 py-1 text-xs font-medium text-ink-600 transition-colors hover:border-ink-300 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                + {t}
              </button>
            ))}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="change-message">What needs to change?</Label>
            <Textarea
              id="change-message"
              ref={area}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onBlur={() => message && setTouched(true)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  submit();
                }
              }}
              maxLength={2000}
              rows={6}
              aria-invalid={touched && tooShort}
              aria-describedby="change-message-help"
              className="min-h-[150px] resize-y leading-relaxed"
              placeholder={'e.g. Move the logo 5 mm to the left.\nChange "Marathon" to "Half Marathon" on the back.'}
            />
            <div id="change-message-help" className="flex items-start justify-between gap-3 text-xs">
              {touched && tooShort ? (
                <span className="text-destructive">Please describe the change in a few words (at least {MIN_CHANGE} characters).</span>
              ) : (
                <span className="hidden text-muted-foreground sm:inline">
                  <kbd className="rounded border bg-muted px-1 font-mono text-[10px]">Ctrl</kbd> + <kbd className="rounded border bg-muted px-1 font-mono text-[10px]">Enter</kbd> to send
                </span>
              )}
              <span className="ml-auto shrink-0 font-mono text-[10px] text-muted-foreground">{message.length}/2000</span>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={req.isPending}>
              Send change request
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Admin: issue a new proof version from the item's current artwork (POST /proofs/items/:itemId/versions).
 * When an approved version exists the server refuses unless supersedeApproved + reason are sent,
 * so the dialog makes that explicit.
 */
export function IssueVersionDialog({ open, onOpenChange, proofId, itemId, approvedVersion }: { open: boolean; onOpenChange: (o: boolean) => void; proofId: string; itemId: string; approvedVersion?: ProofVersion }) {
  const [notes, setNotes] = useState('');
  const [supersede, setSupersede] = useState(false);
  const [reason, setReason] = useState('');
  const invalidate = useProofInvalidation(proofId);
  const needsSupersede = !!approvedVersion;
  const issue = useMutation({
    mutationFn: () =>
      post(`/proofs/items/${itemId}/versions`, {
        notes: notes.trim() || undefined,
        ...(needsSupersede ? { supersedeApproved: true, reason: reason.trim() } : {}),
      }),
    onSuccess: () => {
      toast.success('New proof version issued', { description: 'The customer has been notified.' });
      invalidate();
      setNotes('');
      setReason('');
      setSupersede(false);
      onOpenChange(false);
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not issue version')),
  });
  const valid = !needsSupersede || (supersede && reason.trim().length >= 5);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Issue new proof version</DialogTitle>
          <DialogDescription>Renders a fresh watermarked proof from the item's current artwork and sends it to the customer for approval.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="version-notes">Notes for the customer (optional)</Label>
          <Textarea id="version-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} placeholder="What changed in this version?" />
        </div>
        {needsSupersede && (
          <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="flex items-start gap-2 font-medium">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              Version {approvedVersion.version} is already approved. Issuing a new version supersedes that approval, locks production files and requires the customer to approve again.
            </p>
            <label className="flex cursor-pointer items-start gap-3">
              <Checkbox checked={supersede} onCheckedChange={(v) => setSupersede(v === true)} className="mt-0.5" />
              <span>I understand and want to supersede approved v{approvedVersion.version}.</span>
            </label>
            <div className="space-y-1.5">
              <Label htmlFor="supersede-reason">Reason (recorded in the audit log)</Label>
              <Textarea id="supersede-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className="bg-card" />
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant={needsSupersede ? 'destructive' : 'default'} disabled={!valid} loading={issue.isPending} onClick={() => issue.mutate()}>
            {needsSupersede ? 'Supersede & issue' : 'Issue version'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
