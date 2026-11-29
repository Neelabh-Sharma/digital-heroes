/**
 * Product attributes (configurable options) editor.
 * GET/POST /products/:id/attributes · PATCH/DELETE /products/attributes/:attrId. Prices edited in rupees.
 */
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Switch } from '@/components/ui/misc';
import { cn } from '@/lib/utils';
import { del, errorMessage, get, patch, post } from '@/services/api';
import type { AttributeOption, ProductAttribute } from '@/types/api';
import { toPaise, toRupees } from '@/components/dashboard/lib';
import { ConfirmDialog, NativeSelect } from '@/components/dashboard/ui';

export function AttributesEditor({ productId }: { productId: string }) {
  const qc = useQueryClient();
  const key = ['product-attributes', productId];
  const q = useQuery({ queryKey: key, queryFn: () => get<ProductAttribute[]>(`/products/${productId}/attributes`) });
  const [newKey, setNewKey] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newType, setNewType] = useState<ProductAttribute['type']>('select');
  const create = useMutation({
    mutationFn: () =>
      post(`/products/${productId}/attributes`, {
        key: newKey.trim(),
        label: newLabel.trim(),
        type: newType,
        required: false,
        options: newType === 'select' ? [{ value: 'standard', label: 'Standard', pricePerUnit: 0, pricePerOrder: 0, priceMultiplier: 1 }] : [],
        sortOrder: (q.data?.length ?? 0) + 1,
      }),
    onSuccess: () => {
      toast.success(`"${newLabel.trim()}" option added`, { description: 'Edit its choices and prices below, then save.' });
      setNewKey('');
      setNewLabel('');
      qc.invalidateQueries({ queryKey: key });
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not add attribute')),
  });

  if (q.isLoading) return <Skeleton className="h-40" />;
  if (q.isError) return <p className="text-sm text-red-700">{errorMessage(q.error)}</p>;
  const attrs = [...(q.data ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
  const keyTaken = !!newKey && attrs.some((a) => a.key === newKey);
  const newError = newKey.length < 2 ? 'Key needs at least 2 characters' : keyTaken ? 'Key already used' : newLabel.trim().length < 2 ? 'Label needs at least 2 characters' : null;

  return (
    <div className="space-y-4">
      {attrs.length === 0 && <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">No configurable options yet - customers order the base product only. Add one below (e.g. lamination, corners, packaging).</p>}
      {attrs.map((a) => (
        <AttributeCard key={a._id} attr={a} onChanged={() => qc.invalidateQueries({ queryKey: key })} />
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!newError) create.mutate();
        }}
        className="grid gap-2 rounded-lg border border-dashed p-3 sm:grid-cols-[1fr_1fr_140px_auto] sm:items-start"
        aria-label="Add a configurable option"
      >
        <div className="eyebrow sm:col-span-4">New option</div>
        <div className="space-y-1.5">
          <Label htmlFor={`new-attr-key-${productId}`}>Key</Label>
          <Input id={`new-attr-key-${productId}`} aria-invalid={keyTaken} value={newKey} onChange={(e) => setNewKey(e.target.value.replace(/[^a-z0-9_]/gi, '_').toLowerCase())} placeholder="e.g. lamination" />
          {keyTaken && <p className="text-[11px] text-destructive">This product already has a "{newKey}" option</p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`new-attr-label-${productId}`}>Label</Label>
          <Input id={`new-attr-label-${productId}`} value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="Lamination" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`new-attr-type-${productId}`}>Type</Label>
          <NativeSelect id={`new-attr-type-${productId}`} value={newType} onChange={(e) => setNewType(e.target.value as ProductAttribute['type'])}>
            <option value="select">Select</option>
            <option value="boolean">Yes / no</option>
            <option value="number">Number</option>
            <option value="text">Text</option>
          </NativeSelect>
        </div>
        <Button type="submit" variant="outline" className="sm:mt-6" disabled={!!newError} loading={create.isPending} title={newError ?? undefined}>
          <Plus /> Add option
        </Button>
      </form>
    </div>
  );
}

function AttributeCard({ attr, onChanged }: { attr: ProductAttribute; onChanged: () => void }) {
  const [label, setLabel] = useState(attr.label);
  const [helpText, setHelpText] = useState(attr.helpText ?? '');
  const [required, setRequired] = useState(attr.required);
  const [options, setOptions] = useState<AttributeOption[]>(attr.options ?? []);
  const [boolUnit, setBoolUnit] = useState(toRupees(attr.booleanPrice?.pricePerUnit));
  const [boolOrder, setBoolOrder] = useState(toRupees(attr.booleanPrice?.pricePerOrder));
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    setLabel(attr.label);
    setHelpText(attr.helpText ?? '');
    setRequired(attr.required);
    setOptions(attr.options ?? []);
    setBoolUnit(toRupees(attr.booleanPrice?.pricePerUnit));
    setBoolOrder(toRupees(attr.booleanPrice?.pricePerOrder));
  }, [attr]);

  const save = useMutation({
    mutationFn: () =>
      patch(`/products/attributes/${attr._id}`, {
        label,
        helpText: helpText || undefined,
        required,
        ...(attr.type === 'select' ? { options } : {}),
        ...(attr.type === 'boolean' ? { booleanPrice: { pricePerUnit: toPaise(boolUnit), pricePerOrder: toPaise(boolOrder) } } : {}),
      }),
    onSuccess: () => {
      toast.success(`${label} saved`, { description: 'New quotes use the updated option prices.' });
      onChanged();
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not save attribute')),
  });
  const remove = useMutation({
    mutationFn: () => del(`/products/attributes/${attr._id}`),
    onSuccess: () => {
      toast.success(`"${attr.label}" option removed`);
      setConfirmDelete(false);
      onChanged();
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not remove attribute')),
  });
  const setOpt = (i: number, p: Partial<AttributeOption>) => setOptions((os) => os.map((o, j) => (j === i ? { ...o, ...p } : o)));
  // Inline validation (per choice row) + dirty tracking against the saved attribute.
  const values = options.map((o) => o.value.trim().toLowerCase());
  const rowError = (o: AttributeOption, i: number): string | null => {
    if (!o.value.trim()) return 'Value is required';
    if (!o.label.trim()) return 'Label is required';
    if (values.indexOf(o.value.trim().toLowerCase()) !== i) return `Duplicate value "${o.value}"`;
    if (o.pricePerUnit < 0 || o.pricePerOrder < 0) return 'Prices cannot be negative';
    if (!(o.priceMultiplier > 0)) return 'Multiplier must be greater than 0';
    return null;
  };
  const rowErrors = attr.type === 'select' ? options.map(rowError) : [];
  const formError =
    label.trim().length < 2
      ? 'Label needs at least 2 characters'
      : attr.type === 'select' && !options.length
        ? 'Add at least one choice'
        : (rowErrors.find(Boolean) ?? (attr.type === 'boolean' && (boolUnit < 0 || boolOrder < 0) ? 'Prices cannot be negative' : null));
  const dirty =
    label !== attr.label ||
    helpText !== (attr.helpText ?? '') ||
    required !== attr.required ||
    JSON.stringify(options) !== JSON.stringify(attr.options ?? []) ||
    (attr.type === 'boolean' && (boolUnit !== toRupees(attr.booleanPrice?.pricePerUnit) || boolOrder !== toRupees(attr.booleanPrice?.pricePerOrder)));
  const discard = () => {
    setLabel(attr.label);
    setHelpText(attr.helpText ?? '');
    setRequired(attr.required);
    setOptions(attr.options ?? []);
    setBoolUnit(toRupees(attr.booleanPrice?.pricePerUnit));
    setBoolOrder(toRupees(attr.booleanPrice?.pricePerOrder));
  };

  return (
    <div className={cn('rounded-lg border transition-colors', dirty && 'border-copper/50')}>
      <div className="flex flex-wrap items-center gap-2 border-b bg-paper-50 px-3 py-2.5">
        <span className="font-mono text-xs font-semibold">{attr.key}</span>
        <Badge variant="outline">{attr.type}</Badge>
        {dirty && (
          <Badge variant="copper">
            <span className="h-1.5 w-1.5 rounded-full bg-copper" aria-hidden /> Unsaved
          </Badge>
        )}
        <label className="ml-auto flex items-center gap-2 text-xs">
          <Switch checked={required} onCheckedChange={setRequired} /> Required
        </label>
        <Button variant="ghost" size="icon" className="h-8 w-8 text-red-700" onClick={() => setConfirmDelete(true)} aria-label={`Delete ${attr.label}`}>
          <Trash2 />
        </Button>
      </div>
      <div className="space-y-3 p-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`attr-${attr._id}-label`}>Label</Label>
            <Input id={`attr-${attr._id}-label`} value={label} onChange={(e) => setLabel(e.target.value)} aria-invalid={label.trim().length < 2} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`attr-${attr._id}-help`}>Help text</Label>
            <Input id={`attr-${attr._id}-help`} value={helpText} onChange={(e) => setHelpText(e.target.value)} placeholder="Shown under the option in the configurator" />
          </div>
        </div>
        {attr.type === 'select' && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="text-left font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  <th className="pb-1.5 font-medium">Value</th>
                  <th className="pb-1.5 font-medium">Label</th>
                  <th className="pb-1.5 font-medium">₹ / unit</th>
                  <th className="pb-1.5 font-medium">₹ / order</th>
                  <th className="pb-1.5 font-medium">× multiplier</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {options.map((o, i) => {
                  const err = rowErrors[i];
                  return (
                  <tr key={i} className="align-top">
                    <td className="py-1 pr-2">
                      <Input value={o.value} onChange={(e) => setOpt(i, { value: e.target.value })} className="h-8 font-mono text-xs" aria-label={`Choice ${i + 1} value`} aria-invalid={!o.value.trim() || !!err?.startsWith('Duplicate')} />
                      {err && <p className="mt-1 whitespace-nowrap text-[11px] text-destructive">{err}</p>}
                    </td>
                    <td className="py-1 pr-2">
                      <Input value={o.label} onChange={(e) => setOpt(i, { label: e.target.value })} className="h-8" aria-label={`Choice ${i + 1} label`} aria-invalid={!o.label.trim()} />
                    </td>
                    <td className="py-1 pr-2">
                      <Input type="number" inputMode="decimal" step={0.01} min={0} value={toRupees(o.pricePerUnit)} onChange={(e) => setOpt(i, { pricePerUnit: toPaise(Number(e.target.value)) })} className="h-8" aria-label={`Choice ${i + 1} price per unit`} aria-invalid={o.pricePerUnit < 0} />
                    </td>
                    <td className="py-1 pr-2">
                      <Input type="number" inputMode="decimal" step={0.01} min={0} value={toRupees(o.pricePerOrder)} onChange={(e) => setOpt(i, { pricePerOrder: toPaise(Number(e.target.value)) })} className="h-8" aria-label={`Choice ${i + 1} price per order`} aria-invalid={o.pricePerOrder < 0} />
                    </td>
                    <td className="py-1 pr-2">
                      <Input type="number" inputMode="decimal" step={0.01} min={0} value={o.priceMultiplier} onChange={(e) => setOpt(i, { priceMultiplier: Number(e.target.value) })} className="h-8" aria-label={`Choice ${i + 1} multiplier`} aria-invalid={!(o.priceMultiplier > 0)} />
                    </td>
                    <td className="py-1 text-right">
                      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setOptions((os) => os.filter((_, j) => j !== i))} aria-label="Remove choice">
                        <Trash2 />
                      </Button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
            <Button variant="outline" size="sm" className="mt-2" onClick={() => setOptions((os) => [...os, { value: `option_${os.length + 1}`, label: 'New choice', pricePerUnit: 0, pricePerOrder: 0, priceMultiplier: 1 }])}>
              <Plus /> Add choice
            </Button>
          </div>
        )}
        {attr.type === 'boolean' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>₹ per unit when selected</Label>
              <Input type="number" inputMode="decimal" step={0.01} min={0} value={boolUnit} onChange={(e) => setBoolUnit(Number(e.target.value))} aria-invalid={boolUnit < 0} />
            </div>
            <div className="space-y-1.5">
              <Label>₹ per order when selected</Label>
              <Input type="number" inputMode="decimal" step={0.01} min={0} value={boolOrder} onChange={(e) => setBoolOrder(Number(e.target.value))} aria-invalid={boolOrder < 0} />
            </div>
          </div>
        )}
        {(attr.type === 'number' || attr.type === 'text') && <p className="text-xs text-muted-foreground">Range / length limits for {attr.type} options are managed via the API seed for now.</p>}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
          <span className={cn('mr-auto text-xs', formError && dirty ? 'text-destructive' : 'text-muted-foreground')} aria-live="polite">
            {formError && dirty ? formError : dirty ? 'Unsaved changes to this option' : 'Saved'}
          </span>
          {dirty && (
            <Button size="sm" variant="ghost" onClick={discard} disabled={save.isPending}>
              Discard
            </Button>
          )}
          <Button size="sm" disabled={!dirty || !!formError} loading={save.isPending} onClick={() => save.mutate()}>
            <Save /> Save option
          </Button>
        </div>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete “${attr.label}”?`}
        description="Customers will no longer be able to choose this option. Existing orders keep their recorded configuration."
        confirmLabel="Delete option"
        destructive
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </div>
  );
}
