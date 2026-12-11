import { useState } from 'react';

/** A list's page, back to the first whenever `key` (the filters it was paged under) changes. */
export default function usePage(key: string): [number, (page: number) => void] {
  const [state, setState] = useState({ key, page: 1 });
  const page = state.key === key ? state.page : 1;
  return [page, (next: number) => setState({ key, page: next })];
}
