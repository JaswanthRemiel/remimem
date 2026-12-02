'use client';

import { useEffect, useState } from 'react';

// One request per page load, shared by every counter on the page.
let visit: Promise<number | null> | undefined;
const countVisit = (): Promise<number | null> =>
  (visit ??= fetch('/api/visitors', { method: 'POST' })
    .then((res) => res.json() as Promise<{ count: number | null }>)
    .then(({ count }) => count)
    .catch(() => null));

/** "1,234 visitors", counted once per visitor a day. Renders nothing until a count arrives. */
export function VisitorCount({ className }: { className?: string }) {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    void countVisit().then((n) => live && setCount(n));
    return () => {
      live = false;
    };
  }, []);

  if (count === null) return null;
  return (
    <span className={`items-center gap-2 tabular-nums ${className ?? 'inline-flex'}`}>
      <span aria-hidden className="size-1.5 bg-current opacity-80" />
      {count.toLocaleString('en-US')} {count === 1 ? 'visitor' : 'visitors'}
    </span>
  );
}
