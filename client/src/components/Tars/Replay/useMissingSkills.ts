import { useEffect, useMemo } from 'react';
import { useSkillsInfiniteQuery } from '~/data-provider';
import { useSkillActiveState } from '~/hooks';

const PAGE_SIZE = 100;

/** Which of these skills the reader has no access to or has switched off; none until all are read. */
export default function useMissingSkills(names: string[]): string[] {
  const wanted = names.length > 0;
  const { isActive } = useSkillActiveState();
  const { data, hasNextPage, isError, isFetchingNextPage, fetchNextPage } = useSkillsInfiniteQuery(
    { limit: PAGE_SIZE },
    { enabled: wanted },
  );

  useEffect(() => {
    if (wanted && hasNextPage && !isFetchingNextPage && !isError) {
      fetchNextPage();
    }
  }, [wanted, hasNextPage, isFetchingNextPage, isError, fetchNextPage]);

  return useMemo(() => {
    if (!wanted || !data || hasNextPage) {
      return [];
    }
    const usable = new Set(
      data.pages.flatMap(({ skills }) =>
        (skills ?? []).filter((skill) => isActive(skill)).map(({ name }) => name),
      ),
    );
    return names.filter((name) => !usable.has(name));
  }, [wanted, data, hasNextPage, isActive, names]);
}
