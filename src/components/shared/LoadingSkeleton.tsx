import { cn } from '../../lib/cn';

export function LoadingSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="divide-y divide-[var(--line-hairline)]" role="status" aria-label="Loading tasks">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="flex items-center gap-3 py-3.5 px-2 animate-pulse"
        >
          <div className="w-[18px] h-[18px] rounded-full bg-[var(--surface-recessed)]" />
          <div className={cn('h-3.5 bg-[var(--surface-recessed)] rounded', i % 3 === 0 ? 'w-3/5' : i % 3 === 1 ? 'w-2/5' : 'w-1/2')} />
          <div className="ml-auto w-14 h-3 bg-[var(--surface-recessed)] rounded" />
        </div>
      ))}
      <span className="sr-only">Loading...</span>
    </div>
  );
}

export function CalendarSkeleton() {
  return (
    <div className="border border-[var(--line-hairline)] rounded-xl overflow-hidden animate-pulse" role="status" aria-label="Loading calendar">
      <div className="grid grid-cols-7 mb-1">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((name) => (
          <div key={name} className="text-center text-xs py-1.5">
            <div className="h-3 w-5 mx-auto bg-[var(--surface-recessed)] rounded" />
          </div>
        ))}
      </div>
      {Array.from({ length: 5 }).map((_, wi) => (
        <div key={wi} className="grid grid-cols-7 border-b border-[var(--line-hairline)] last:border-b-0">
          {Array.from({ length: 7 }).map((_, di) => (
            <div key={di} className="min-h-[84px] border-r border-[var(--line-hairline)] last:border-r-0 p-2">
              <div className="flex justify-between mb-2">
                <div className="w-5 h-5 rounded-full bg-[var(--surface-recessed)]" />
              </div>
              <div className="space-y-1.5">
                <div className="h-3 bg-[var(--surface-recessed)] rounded w-full" />
                <div className="h-3 bg-[var(--surface-recessed)] rounded w-3/4" />
              </div>
            </div>
          ))}
        </div>
      ))}
      <span className="sr-only">Loading calendar...</span>
    </div>
  );
}

export function DetailSkeleton() {
  return (
    <div className="space-y-6 animate-pulse" role="status" aria-label="Loading task details">
      <div className="flex items-start gap-3">
        <div className="w-6 h-6 rounded-full bg-[var(--surface-recessed)] mt-0.5" />
        <div className="flex-1">
          <div className="h-6 bg-[var(--surface-recessed)] rounded w-3/4" />
        </div>
      </div>
      <div className="h-px bg-[var(--line-hairline)]" />
      <div className="space-y-2.5">
        <div className="h-3 bg-[var(--surface-recessed)] rounded w-16" />
        <div className="h-24 bg-[var(--surface-recessed)]/60 rounded-lg" />
      </div>
      <span className="sr-only">Loading task details...</span>
    </div>
  );
}
