import { useLocalize } from '~/hooks';

/** Why the picker cannot say which models the user may pick, or null once it can. */
export type ModelsNotice = 'loading' | 'unavailable' | null;

/**
 * A TARS user may pick only the models pwc_tars lists for them. Until that list is read,
 * every model would look allowed, so the picker shows this instead of the endpoints.
 */
export function getModelsNotice({
  enabled,
  known,
  failed,
}: {
  enabled: boolean;
  known: boolean;
  failed: boolean;
}): ModelsNotice {
  if (!enabled || known) {
    return null;
  }
  return failed ? 'unavailable' : 'loading';
}

export default function ModelListNotice({ notice }: { notice: NonNullable<ModelsNotice> }) {
  const localize = useLocalize();
  return (
    <div role="status" className="text-text-secondary px-3 py-2 text-sm">
      {localize(
        notice === 'loading' ? 'com_ui_tars_models_loading' : 'com_ui_tars_models_unavailable',
      )}
    </div>
  );
}
