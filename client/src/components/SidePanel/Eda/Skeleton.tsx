import { Skeleton } from '@librechat/client';

const ROWS = ['first', 'second', 'third'];

/** Stands in for a list of cards while it loads. */
export default function ListSkeleton() {
  return (
    <div className="space-y-2" aria-hidden="true">
      {ROWS.map((row) => (
        <Skeleton key={row} className="h-20 w-full rounded-lg" />
      ))}
    </div>
  );
}
