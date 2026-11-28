export function PageLoader({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="flex min-h-[40vh] w-full items-center justify-center" role="status" aria-live="polite">
      <div className="flex items-center gap-3 font-mono text-xs uppercase tracking-[0.2em] text-ink-400">
        <span className="relative flex h-3 w-3">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-copper opacity-60" />
          <span className="relative inline-flex h-3 w-3 rounded-full bg-copper" />
        </span>
        {label}
      </div>
    </div>
  );
}
