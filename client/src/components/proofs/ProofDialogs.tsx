/** Proof decision dialogs: customer approve / request changes, admin issue new version. */
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label, Textarea } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/misc';
import { errorCode, errorMessage, post } from '@/services/api';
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

/**
 * Explicit approval: the customer must tick a statement. The checksum of the exact artwork shown is
 * sent back so the server can refuse if the version changed underneath (POST /proofs/versions/:id/approve).
 */
export function ApproveDialog({ open, onOpenChange, proofId, version, productName }: { open: boolean; onOpenChange: (o: boolean) => void; proofId: string; version: ProofVersion; productName: string }) {
  const [agreed, setAgreed] = useState(false);
  const invalidate = useProofInvalidation(proofId);
  const approve = useMutation({
    mutationFn: () => post(`/proofs/versions/${version._id}/approve`, { checksum: version.checksum }),
    onSuccess: () => {
      toast.success(`Proof v${version.version} approved`, { description: 'Thank you - your job is cleared for production.' });
      invalidate();
      onOpenChange(false);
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
        if (!o) setAgreed(false);
        onOpenChange(o);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Approve proof v{version.version}</DialogTitle>
          <DialogDescription>{productName}. Approval is final for this version and releases it to production.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 rounded-lg border bg-paper-50 p-4 text-sm">
          <p className="font-medium text-ink">By approving I confirm that:</p>
          <ul className="list-disc space-y-1 pl-5 text-ink-600">
            <li>I have checked spelling, names, numbers, layout and colours on this proof.</li>
            <li>The size, quantity, material and finish shown on the order are correct.</li>
            <li>The job will be printed exactly as this proof shows (without the watermark), and changes after approval may require a new order.</li>
          </ul>
          <ChecksumBadge checksum={version.checksum} />
        </div>
        <label className="flex cursor-pointer items-start gap-3 text-sm">
          <Checkbox checked={agreed} onCheckedChange={(v) => setAgreed(v === true)} className="mt-0.5" aria-label="I approve this proof" />
          <span>
            I approve proof <strong>version {version.version}</strong> for production.
          </span>
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={approve.isPending}>
            Cancel
          </Button>
          <Button variant="secondary" disabled={!agreed} loading={approve.isPending} onClick={() => approve.mutate()}>
            <CheckCircle2 /> Approve for production
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RequestChangesDialog({ open, onOpenChange, proofId, version }: { open: boolean; onOpenChange: (o: boolean) => void; proofId: string; version: ProofVersion }) {
  const [message, setMessage] = useState('');
  const invalidate = useProofInvalidation(proofId);
  const req = useMutation({
    mutationFn: () => post(`/proofs/versions/${version._id}/request-changes`, { message: message.trim() }),
    onSuccess: () => {
      toast.success('Change request sent', { description: 'Our studio will prepare a revised proof. You can also upload new artwork from the order page.' });
      invalidate();
      setMessage('');
      onOpenChange(false);
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not send change request')),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request changes to v{version.version}</DialogTitle>
          <DialogDescription>Describe exactly what should change - text, positions, colours. Be specific so the next version is right first time.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="change-message">What needs to change?</Label>
          <Textarea id="change-message" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} className="min-h-[130px]" placeholder="e.g. Move the logo 5 mm left and change 'Marathon' to 'Half Marathon'." />
          <p className="text-right font-mono text-[10px] text-muted-foreground">{message.length}/2000</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={message.trim().length < 5} loading={req.isPending} onClick={() => req.mutate()}>
            Send change request
          </Button>
        </DialogFooter>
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
