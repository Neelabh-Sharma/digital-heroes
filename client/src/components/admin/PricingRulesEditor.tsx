/**
 * Pricing rules editor: volume-discount tiers and tax (GET /pricing/rules, POST, PATCH /pricing/rules/:id).
 * Percentages are edited as whole numbers; tax rate is stored as a fraction (0.18) by the API.
 */
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Switch } from '@/components/ui/misc';
import { errorMessage, get, patch, post } from '@/services/api';
import { qk } from '@/components/dashboard/lib';
import { Panel } from '@/components/dashboard/ui';
import { normaliseRules, type PricingRuleDoc } from './adminTypes';

type Tier = PricingRuleDoc['tiers'][number];
const DEFAULT_TIERS: Tier[] = [
  { minQty: 1, maxQty: 49, percent: 0 },
  { minQty: 50, maxQty: 99, percent: 5 },
  { minQty: 100, maxQty: 249, percent: 10 },
  { minQty: 250, maxQty: 499, percent: 15 },
  { minQty: 500, percent: 20 },
];

function validateTiers(tiers: Tier[]): string | null {
  if (!tiers.length) return 'Add at least one tier';
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    if (!(t.minQty >= 1)) return `Tier ${i + 1}: minimum quantity must be at least 1`;
    if (t.maxQty != null && t.maxQty < t.minQty) return `Tier ${i + 1}: max must be ≥ min`;
    if (t.maxQty == null && i < tiers.length - 1) return `Tier ${i + 1}: only the last tier can be open-ended`;
    if (!(t.percent >= 0 && t.percent <= 90)) return `Tier ${i + 1}: discount must be 0-90%`;
    if (i > 0 && t.minQty <= tiers[i - 1].minQty) return `Tier ${i + 1}: minimum quantities must increase`;
    if (i > 0 && tiers[i - 1].maxQty != null && t.minQty <= (tiers[i - 1].maxQty as number)) return `Tier ${i + 1} overlaps tier ${i}`;
  }
  return null;
}

export function PricingRulesEditor() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: qk.pricingRules, queryFn: () => get<unknown>('/pricing/rules'), select: normaliseRules });
  const invalidate = () => qc.invalidateQueries({ queryKey: qk.pricingRules });
  const create = useMutation({
    mutationFn: (body: Partial<PricingRuleDoc>) => post('/pricing/rules', body),
    onSuccess: () => {
      toast.success('Pricing rule created');
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not create rule')),
  });

  if (q.isLoading) return <Skeleton className="h-64" />;
  if (q.isError) return <p className="text-sm text-red-700">{errorMessage(q.error, 'Could not load pricing rules')}</p>;
  const { rules, summaryOnly } = q.data!;
  const discounts = rules.filter((r) => r.type === 'volume_discount');
  const taxes = rules.filter((r) => r.type === 'tax');

  return (
    <div className="space-y-6">
      {summaryOnly && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          The API returned only the public pricing summary (no editable rule ids). Current values: tiers {summaryOnly.discountTiers?.map((t) => `${t.minQty}${t.maxQty ? `-${t.maxQty}` : '+'}: ${t.percent}%`).join(', ') || 'none'}; tax{' '}
          {summaryOnly.tax ? `${summaryOnly.tax.label} ${Math.round(summaryOnly.tax.rate * 1000) / 10}%` : 'none'}.
        </div>
      )}
      <Panel
        title="Volume discount tiers"
        eyebrow="Pricing rules"
        action={
          <Button size="sm" variant="outline" loading={create.isPending} onClick={() => create.mutate({ name: 'Global volume discount', type: 'volume_discount', scope: 'global', tiers: summaryOnly?.discountTiers?.length ? summaryOnly.discountTiers : DEFAULT_TIERS, priority: 0, isActive: true })}>
            <Plus /> New global rule
          </Button>
        }
      >
        <p className="mb-4 text-xs text-muted-foreground">Discount applies to the per-unit portion (not setup fees). Resolution: product rule &gt; category rule &gt; global; highest priority wins within a scope.</p>
        {discounts.length ? (
          <div className="space-y-4">
            {discounts.map((r) => (
              <DiscountRuleCard key={r._id} rule={r} onSaved={invalidate} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No discount rules - quotes are priced without volume discounts.</p>
        )}
      </Panel>
      <Panel
        title="Tax"
        action={
          !taxes.length ? (
            <Button size="sm" variant="outline" loading={create.isPending} onClick={() => create.mutate({ name: 'GST', type: 'tax', scope: 'global', taxRate: 0.18, taxLabel: 'GST', priority: 0, isActive: true })}>
              <Plus /> Add tax rule
            </Button>
          ) : undefined
        }
      >
        {taxes.length ? (
          <div className="space-y-4">
            {taxes.map((r) => (
              <TaxRuleCard key={r._id} rule={r} onSaved={invalidate} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No tax rule configured.</p>
        )}
      </Panel>
    </div>
  );
}

function scopeLabel(r: PricingRuleDoc) {
  const target = r.scope === 'category' ? r.category : r.scope === 'product' ? r.product : undefined;
  const name = target && typeof target === 'object' ? target.name : undefined;
  return `${r.scope}${name ? ` · ${name}` : ''}`;
}

function DiscountRuleCard({ rule, onSaved }: { rule: PricingRuleDoc; onSaved: () => void }) {
  const [name, setName] = useState(rule.name);
  const [tiers, setTiers] = useState<Tier[]>(rule.tiers ?? []);
  const [active, setActive] = useState(rule.isActive);
  const [priority, setPriority] = useState(rule.priority ?? 0);
  useEffect(() => {
    setName(rule.name);
    setTiers(rule.tiers ?? []);
    setActive(rule.isActive);
    setPriority(rule.priority ?? 0);
  }, [rule]);
  const error = validateTiers(tiers);
  const save = useMutation({
    mutationFn: () => patch(`/pricing/rules/${rule._id}`, { name, tiers: tiers.map((t) => ({ ...t, maxQty: t.maxQty || undefined })), isActive: active, priority }),
    onSuccess: () => {
      toast.success('Discount tiers saved', { description: 'New quotes use these tiers immediately. Existing orders keep their prices.' });
      onSaved();
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not save rule')),
  });
  const setTier = (i: number, p: Partial<Tier>) => setTiers((ts) => ts.map((t, j) => (j === i ? { ...t, ...p } : t)));

  return (
    <div className="rounded-lg border">
      <div className="flex flex-wrap items-center gap-3 border-b bg-paper-50 px-3 py-2.5">
        <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8 max-w-xs" aria-label="Rule name" />
        <Badge variant="outline">{scopeLabel(rule)}</Badge>
        <label className="ml-auto flex items-center gap-2 text-xs">
          Priority
          <Input type="number" value={priority} onChange={(e) => setPriority(Number(e.target.value))} className="h-8 w-16" />
        </label>
        <label className="flex items-center gap-2 text-xs">
          <Switch checked={active} onCheckedChange={setActive} aria-label="Rule active" /> Active
        </label>
      </div>
      <div className="overflow-x-auto p-3">
        <table className="w-full min-w-[420px] text-sm">
          <thead>
            <tr className="text-left font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              <th className="pb-2 font-medium">Min qty</th>
              <th className="pb-2 font-medium">Max qty (blank = no limit)</th>
              <th className="pb-2 font-medium">Discount %</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {tiers.map((t, i) => (
              <tr key={i}>
                <td className="py-1 pr-2">
                  <Input type="number" min={1} value={t.minQty} onChange={(e) => setTier(i, { minQty: Number(e.target.value) })} className="h-8" aria-label={`Tier ${i + 1} min`} />
                </td>
                <td className="py-1 pr-2">
                  <Input type="number" min={1} value={t.maxQty ?? ''} onChange={(e) => setTier(i, { maxQty: e.target.value === '' ? undefined : Number(e.target.value) })} className="h-8" aria-label={`Tier ${i + 1} max`} />
                </td>
                <td className="py-1 pr-2">
                  <Input type="number" min={0} max={90} step={0.5} value={t.percent} onChange={(e) => setTier(i, { percent: Number(e.target.value) })} className="h-8" aria-label={`Tier ${i + 1} percent`} />
                </td>
                <td className="py-1 text-right">
                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setTiers((ts) => ts.filter((_, j) => j !== i))} aria-label={`Remove tier ${i + 1}`}>
                    <Trash2 />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setTiers((ts) => {
                const last = ts[ts.length - 1];
                const min = last ? (last.maxQty ?? last.minQty) + 1 : 1;
                return [...ts, { minQty: min, percent: last ? last.percent : 0 }];
              })
            }
          >
            <Plus /> Add tier
          </Button>
          {error && <span className="text-xs text-red-700">{error}</span>}
          <Button size="sm" className="ml-auto" disabled={!!error} loading={save.isPending} onClick={() => save.mutate()}>
            <Save /> Save tiers
          </Button>
        </div>
      </div>
    </div>
  );
}

function TaxRuleCard({ rule, onSaved }: { rule: PricingRuleDoc; onSaved: () => void }) {
  const [label, setLabel] = useState(rule.taxLabel ?? 'GST');
  const [pct, setPct] = useState(Math.round((rule.taxRate ?? 0) * 10000) / 100);
  const [active, setActive] = useState(rule.isActive);
  useEffect(() => {
    setLabel(rule.taxLabel ?? 'GST');
    setPct(Math.round((rule.taxRate ?? 0) * 10000) / 100);
    setActive(rule.isActive);
  }, [rule]);
  const valid = pct >= 0 && pct <= 100 && label.trim().length > 0;
  const save = useMutation({
    mutationFn: () => patch(`/pricing/rules/${rule._id}`, { taxLabel: label.trim(), taxRate: Math.round(pct * 100) / 10000, isActive: active }),
    onSuccess: () => {
      toast.success('Tax rule saved');
      onSaved();
    },
    onError: (e) => toast.error(errorMessage(e, 'Could not save tax rule')),
  });
  return (
    <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
      <div className="space-y-1.5">
        <Label>Label</Label>
        <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={20} />
      </div>
      <div className="space-y-1.5">
        <Label>Rate %</Label>
        <Input type="number" min={0} max={100} step={0.01} value={pct} onChange={(e) => setPct(Number(e.target.value))} />
      </div>
      <label className="flex h-10 items-center gap-2 text-sm">
        <Switch checked={active} onCheckedChange={setActive} /> Active
      </label>
      <Button disabled={!valid} loading={save.isPending} onClick={() => save.mutate()}>
        <Save /> Save
      </Button>
      <p className="text-xs text-muted-foreground sm:col-span-4">
        {scopeLabel(rule)} · prices are computed ex-tax and tax is added; storefront totals are shown tax-inclusive.
      </p>
    </div>
  );
}
