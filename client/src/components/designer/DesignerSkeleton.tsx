/** Loading state shaped like the designer (toolbar / panels / canvas) so nothing jumps when it loads. */
import { Skeleton } from '@/components/ui/card';

export function DesignerSkeleton({ label = 'Preparing designer' }: { label?: string }) {
  return (
    <div className="fixed inset-0 flex flex-col bg-background" aria-busy="true" aria-label={label}>
      <div className="flex h-14 shrink-0 items-center gap-3 border-b bg-ink px-3">
        <div className="h-9 w-9 rounded-md bg-white/10" />
        <div className="space-y-1.5">
          <div className="h-3.5 w-40 rounded bg-white/15" />
          <div className="h-2.5 w-24 rounded bg-white/10" />
        </div>
        <div className="flex-1" />
        <div className="hidden h-8 w-24 rounded-md bg-white/10 md:block" />
        <div className="h-8 w-20 rounded-md bg-copper/60" />
      </div>
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-[288px] shrink-0 flex-col gap-3 border-r bg-card p-4 lg:flex">
          <div className="flex gap-3 border-b pb-3">
            <Skeleton className="h-4 w-12" />
            <Skeleton className="h-4 w-12" />
            <Skeleton className="h-4 w-20" />
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-[72px] rounded-lg" />
            ))}
          </div>
          <Skeleton className="h-24 rounded-xl" />
        </aside>
        <main
          className="relative flex min-w-0 flex-1 items-center justify-center p-10"
          style={{ backgroundColor: '#E9E4DA', backgroundImage: 'conic-gradient(#E2DCD0 25%, transparent 0 50%, #E2DCD0 0 75%, transparent 0)', backgroundSize: '16px 16px' }}
        >
          <div className="absolute inset-x-0 top-0 h-[22px] border-b border-[#E2D9CA] bg-[#FBF9F5]" />
          <div className="absolute inset-y-0 left-0 w-[22px] border-r border-[#E2D9CA] bg-[#FBF9F5]" />
          <div className="relative aspect-[4/3] w-full max-w-[640px] animate-pulse rounded-sm bg-white shadow-card ring-1 ring-[#C9C0B1]">
            <div className="absolute inset-[6%] rounded-sm border border-dashed border-[#1F7A55]/40" />
          </div>
          <p className="absolute bottom-4 left-1/2 -translate-x-1/2 font-mono text-[10px] uppercase tracking-widest text-ink-400">{label}…</p>
        </main>
        <aside className="hidden w-[320px] shrink-0 flex-col gap-4 border-l bg-card p-4 lg:flex">
          <div className="flex gap-3 border-b pb-3">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 w-24" />
          </div>
          {[0, 1, 2].map((i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-2/3" />
            </div>
          ))}
        </aside>
      </div>
      <div className="flex h-[54px] shrink-0 items-center justify-around border-t bg-card lg:hidden">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-8 w-10" />
        ))}
      </div>
    </div>
  );
}
