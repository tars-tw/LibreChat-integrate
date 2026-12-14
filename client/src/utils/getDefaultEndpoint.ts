import { isAgentsEndpoint, isAssistantsEndpoint } from 'librechat-data-provider';
import type {
  TPreset,
  TConversation,
  EModelEndpoint,
  TEndpointsConfig,
} from 'librechat-data-provider';
import { getLocalStorageItems } from './localStorage';
import { mapEndpoints } from './endpoints';

type TConvoSetup = Partial<TPreset> | Partial<TConversation>;

type TDefaultEndpoint = {
  convoSetup: TConvoSetup;
  endpointsConfig: TEndpointsConfig;
  /**
   * A TARS new chat starts on the general brain (see `withoutSavedAgent`), which chats with a
   * model: it neither returns to the last saved agent nor falls back to an agents or assistants
   * endpoint, where `useTarget` would fill the empty slot with the first listed agent or assistant.
   */
  forgetSavedAgent?: boolean;
};

const getEndpointFromSetup = (
  convoSetup: TConvoSetup | null,
  endpointsConfig: TEndpointsConfig,
): EModelEndpoint | null => {
  let { endpoint: targetEndpoint = '' } = convoSetup || {};
  targetEndpoint = targetEndpoint ?? '';
  if (isRetiredEndpoint(targetEndpoint) || isRetiredEndpoint(convoSetup?.endpointType)) {
    return null;
  }
  if (targetEndpoint && endpointsConfig?.[targetEndpoint]) {
    return targetEndpoint as EModelEndpoint;
  } else if (targetEndpoint) {
    console.warn(`Illegal target endpoint ${targetEndpoint}`, endpointsConfig);
  }
  return null;
};

const getEndpointFromLocalStorage = (
  endpointsConfig: TEndpointsConfig,
  forgetSavedAgent: boolean,
) => {
  try {
    const { lastConversationSetup } = getLocalStorageItems({ forgetSavedAgent });
    const { endpoint } = lastConversationSetup ?? { endpoint: null };
    if (isRetiredEndpoint(endpoint) || isRetiredEndpoint(lastConversationSetup?.endpointType)) {
      return null;
    }
    const isDefaultConfig = Object.values(endpointsConfig ?? {}).every((value) => !value);

    return endpoint && (isDefaultConfig || endpointsConfig?.[endpoint] != null)
      ? (endpoint as EModelEndpoint)
      : null;
  } catch (error) {
    console.error(error);
    return null;
  }
};

const isEntityEndpoint = (endpoint: string) =>
  isAgentsEndpoint(endpoint) || isAssistantsEndpoint(endpoint);

const getDefinedEndpoint = (endpointsConfig: TEndpointsConfig, modelOnly: boolean) => {
  const endpoints = mapEndpoints(endpointsConfig).filter((e) =>
    Object.hasOwn(endpointsConfig ?? {}, e),
  );
  return (modelOnly && endpoints.find((e) => !isEntityEndpoint(e))) || endpoints[0];
};

const getDefaultEndpoint = ({
  convoSetup,
  endpointsConfig,
  forgetSavedAgent = false,
}: TDefaultEndpoint): EModelEndpoint | undefined => {
  return (
    getEndpointFromSetup(convoSetup, endpointsConfig) ||
    getEndpointFromLocalStorage(endpointsConfig, forgetSavedAgent) ||
    getDefinedEndpoint(endpointsConfig, forgetSavedAgent)
  );
};

export default getDefaultEndpoint;
