import { ProviderIcon } from '@librechat/client';
import { resolveProviderIcon } from '~/hooks/Endpoint/useProviderIcon';
import { useGetEndpointsQuery } from '~/data-provider';
import { providerLabel } from './provider';
import { Mono, Note } from './Parts';

/** The provider's icon, as the chat's model menu draws it. Decorative: its name is always beside it. */
export function ProviderMark({ provider }: { provider: string }) {
  const { data: endpointsConfig } = useGetEndpointsQuery();
  const icon = resolveProviderIcon({ endpoint: provider, endpointsConfig });
  return (
    <span className="inline-flex size-3.5 shrink-0 items-center justify-center" aria-hidden="true">
      {icon.imageURL != null ? (
        <img src={icon.imageURL} alt="" className="size-3 object-contain" />
      ) : (
        <ProviderIcon provider={icon.provider} size={12} />
      )}
    </span>
  );
}

/**
 * A model and, when known, the provider that served it: OpenAI and Azure OpenAI serve the same
 * model names. In the summary `strip` the field's
 * label carries the provider's icon and the name keeps the strip's own font.
 */
export default function ModelPath({
  provider,
  model,
  strip = false,
}: {
  provider?: string | null;
  model?: string | null;
  strip?: boolean;
}) {
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5">
      {!strip && provider && <ProviderMark provider={provider} />}
      {model && !strip ? <Mono>{model}</Mono> : <span>{model || '—'}</span>}
      {provider && <Note>{providerLabel(provider)}</Note>}
    </span>
  );
}
