/** Dialogs: server proof preview, admin "save as template", unsaved-changes confirmation. */
import { useEffect, useState } from 'react';
import { AlertTriangle, ExternalLink, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/input';

export function ProofPreviewDialog({ open, onOpenChange, url, loading, error, onRefresh }: { open: boolean; onOpenChange: (o: boolean) => void; url?: string; loading: boolean; error?: string; onRefresh: () => void }) {
  const [imgLoaded, setImgLoaded] = useState(false);
  useEffect(() => setImgLoaded(false), [url]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Print engine preview</DialogTitle>
          <DialogDescription>Rendered on the server by the same engine that produces your print file - fonts converted to vector outlines, with trim and safe guides. This is what will be printed.</DialogDescription>
        </DialogHeader>
        <div className="relative flex min-h-[280px] items-center justify-center overflow-hidden rounded-lg border bg-[conic-gradient(#efe9df_25%,#fbf9f5_0_50%,#efe9df_0_75%,#fbf9f5_0)] bg-[length:16px_16px] p-3">
          {error ? (
            <p className="flex max-w-md items-start gap-2 text-sm text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              {error}
            </p>
          ) : (
            <>
              {(loading || (url && !imgLoaded)) && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 font-mono text-xs uppercase tracking-widest text-ink-400">
                  <Loader2 className="h-5 w-5 animate-spin text-copper" /> Rendering proof…
                </div>
              )}
              {url && !loading && <img src={url} alt="Server-rendered proof preview" className="max-h-[65vh] w-auto max-w-full shadow-card" onLoad={() => setImgLoaded(true)} />}
            </>
          )}
        </div>
        <DialogFooter>
          {url && (
            <Button variant="ghost" asChild>
              <a href={url} target="_blank" rel="noreferrer">
                <ExternalLink /> Open full size
              </a>
            </Button>
          )}
          <Button variant="outline" onClick={onRefresh} loading={loading}>
            Re-render
          </Button>
          <Button onClick={() => onOpenChange(false)}>Back to design</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SaveTemplateDialog({ open, onOpenChange, defaultName, onSave, saving }: { open: boolean; onOpenChange: (o: boolean) => void; defaultName: string; onSave: (v: { name: string; description: string }) => void; saving: boolean }) {
  const [name, setName] = useState(defaultName);
  const [description, setDescription] = useState('');
  useEffect(() => {
    if (open) setName(defaultName);
  }, [open, defaultName]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Save as product template</DialogTitle>
          <DialogDescription>Customers will be able to start from this layout. Placeholders like {'{{name}}'} are kept for variable data.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) onSave({ name: name.trim(), description: description.trim() });
          }}
        >
          <Field label="Template name" htmlFor="tpl-name">
            <Input id="tpl-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
          </Field>
          <Field label="Description (optional)" htmlFor="tpl-desc">
            <Textarea id="tpl-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={3} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving} disabled={!name.trim()}>
              Save template
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function LeaveDialog({ open, onOpenChange, onDiscard, onSaveAndLeave, saving }: { open: boolean; onOpenChange: (o: boolean) => void; onDiscard: () => void; onSaveAndLeave: () => void; saving: boolean }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Unsaved changes</DialogTitle>
          <DialogDescription>Your latest edits have not been saved to your account. A local draft is kept on this device, but other devices will not see it.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={onDiscard}>
            Leave without saving
          </Button>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Keep editing
          </Button>
          <Button onClick={onSaveAndLeave} loading={saving}>
            Save & leave
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
