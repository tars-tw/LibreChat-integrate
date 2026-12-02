import { useMemo } from 'react';
import useLocalize from '~/hooks/useLocalize';

export interface TarsDropdownSearch {
  searchable: true;
  searchPlaceholder: string;
  searchEmptyText: string;
}

/**
 * The search box every admin `Dropdown` carries, however short its list, worded like the
 * multi-select `Picker`'s so both kinds of list read the same.
 */
export default function useTarsDropdownSearch(): TarsDropdownSearch {
  const localize = useLocalize();
  return useMemo(
    () => ({
      searchable: true,
      searchPlaceholder: localize('com_ui_tars_audit_search_placeholder'),
      searchEmptyText: localize('com_ui_no_results_found'),
    }),
    [localize],
  );
}
