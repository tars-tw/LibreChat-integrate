import React, { useMemo, useEffect, useRef, useState } from 'react';
import { Alert, ControlCombobox } from '@librechat/client';
import { useFormContext, useWatch } from 'react-hook-form';
import {
  Permissions,
  alternateName,
  PermissionTypes,
  getEndpointField,
  LocalStorageKeys,
  isTarsLocalEndpointName,
} from 'librechat-data-provider';
import type * as t from 'librechat-data-provider';
import type { AgentForm, StringOption } from '~/common';
import { useGetEndpointsQuery, useGetStartupConfig, useTarsModelsQuery } from '~/data-provider';
import { webSearchSwitchesCustomEndpoint } from '~/components/SidePanel/Parameters/routing';
import { pruneAgentModelParameters, resolveAgentParameterSettings } from './parameters';
import { useGetEndpointsQuery, useGetStartupConfig } from '~/data-provider';
import { useModelOutputLimit } from '~/hooks/Endpoint/useModelOutputLimit';
import ParametersFields from '~/components/SidePanel/Parameters/Fields';
import { useModelReasoning } from '~/hooks/Endpoint/useModelReasoning';
import ParametersModal from '~/components/SidePanel/Parameters/Modal';
import { useLocalize, useHasAccess } from '~/hooks';
import { useLiveAnnouncer } from '~/Providers';
import { ToggleSetting } from './Advanced/ui';
import { cn, getModelLabel } from '~/utils';

export default function ModelPanel({
  open,
  onClose,
  providers,
  modelsByProvider,
}: {
  open: boolean;
  onClose: () => void;
  providers: StringOption[];
  modelsByProvider: Record<string, string[]>;
}) {
  const localize = useLocalize();
  const { announcePolite } = useLiveAnnouncer();

  const { control, setValue } = useFormContext<AgentForm>();

  const currentProvider = useWatch({ control, name: 'provider' });
  const currentModel = useWatch({ control, name: 'model' });
  const currentModelParameters = useWatch({
    control,
    name: 'model_parameters',
  });
  const currentTextOnly = useWatch({ control, name: 'text_only' });

  const [tempProvider, setTempProvider] = useState<string>('');
  const [tempModel, setTempModel] = useState<string>('');
  const [tempModelParameters, setTempModelParameters] = useState<t.AgentModelParameters>(
    {} as t.AgentModelParameters,
  );
  const [tempTextOnly, setTempTextOnly] = useState(false);

  const initializedRef = useRef(false);

  useEffect(() => {
    if (open && !initializedRef.current) {
      const providerValue =
        typeof currentProvider === 'string'
          ? currentProvider
          : ((currentProvider as StringOption | undefined)?.value ?? '');

      setTempProvider(providerValue);
      setTempModel(currentModel ?? '');
      setTempModelParameters(currentModelParameters ?? ({} as t.AgentModelParameters));
      setTempTextOnly(currentTextOnly === true);

      initializedRef.current = true;
    }

    if (!open) {
      initializedRef.current = false;
    }
  }, [open, currentProvider, currentModel, currentModelParameters, currentTextOnly]);

  const models = useMemo(
    () => modelsByProvider[tempProvider] ?? [],
    [modelsByProvider, tempProvider],
  );
  const defaultModel = useTarsModelsQuery().data?.defaultModel?.toLowerCase();

  useEffect(() => {
    if (!tempProvider) {
      return;
    }

    if (!tempModel || !models.includes(tempModel)) {
      /** A provider picked here starts on the default model when it serves it. */
      const preferred = tempModel
        ? undefined
        : models.find((name) => name.toLowerCase() === defaultModel);
      setTempModel(preferred ?? models[0] ?? '');
    }
  }, [tempProvider, models, tempModel, defaultModel]);
  const { data: endpointsConfig = {} } = useGetEndpointsQuery();
  const { data: startupConfig } = useGetStartupConfig();
  const { modelReasoning } = useModelReasoning(endpointsConfig, tempProvider, tempModel);
  const maxOutput = useModelOutputLimit(endpointsConfig, tempProvider, tempModel);

  /** Display-only labels; the form still stores the model id. */
  const modelLabels = useMemo(
    () => getEndpointField(endpointsConfig, tempProvider, 'modelLabels'),
    [endpointsConfig, tempProvider],
  );

  const bedrockRegions = useMemo(() => {
    return endpointsConfig?.[tempProvider]?.availableRegions ?? [];
  }, [endpointsConfig, tempProvider]);

  const webSearchAllowed = useHasAccess({
    permissionType: PermissionTypes.WEB_SEARCH,
    permission: Permissions.USE,
  });

  const parameterSettings = useMemo(
    () =>
      resolveAgentParameterSettings({
        endpointsConfig,
        model: tempModel,
        provider: tempProvider,
        startupConfig,
        webSearchAllowed,
        webSearch: tempModelParameters?.web_search,
        modelReasoning,
        maxOutput,
      }),
    [
      endpointsConfig,
      tempModel,
      modelReasoning,
      maxOutput,
      tempProvider,
      startupConfig,
      webSearchAllowed,
      tempModelParameters?.web_search,
    ],
  );
  /** The rendered set omits role-gated controls; `parameterSettings.parameters`
   *  stays complete so the pruning effect below still recognises them. */
  const { visibleParameters: parameters } = parameterSettings;
  const showParameters = !isTarsLocalEndpointName(tempProvider);
  const webSearchBlocked = !webSearchAllowed && parameterSettings.nativeWebSearchRequested;
  const webSearchUsesResponsesApi = webSearchSwitchesCustomEndpoint({
    provider: tempProvider,
    model: tempModel,
    endpointsConfig,
    startupConfig,
    values: tempModelParameters,
    webSearchVisible:
      webSearchAllowed && (parameters ?? []).some((parameter) => parameter.key === 'web_search'),
  });
  const webSearchNotice = webSearchUsesResponsesApi ? (
    <Alert variant="info" role="status">
      {localize('com_ui_web_search_uses_responses_api')}
    </Alert>
  ) : undefined;

  /**
   * Prunes `model_parameters` entries that no longer have a visible control (e.g. a
   * parameter newly added to the endpoint's `dropParams`), mirroring the conversation
   * panel's pruning effect. Otherwise the stale value stays saved and silently reactivates
   * if the endpoint config later stops dropping it, with no control to inspect or clear it.
   */
  useEffect(() => {
    setTempModelParameters((current) => pruneAgentModelParameters(current, parameterSettings));
  }, [parameterSettings]);

  const setOption = (optionKey: keyof t.AgentModelParameters) => (value: t.AgentParameterValue) => {
    setTempModelParameters((prev) => ({
      ...prev,
      [optionKey]: value,
    }));
  };

  const handleProviderChange = (value: string | StringOption) => {
    const providerValue = typeof value === 'string' ? value : (value.value ?? '');

    setTempProvider(providerValue);
    setTempModel('');
    setTempModelParameters({} as t.AgentModelParameters);
  };

  const handleResetParameters = () => {
    setTempModelParameters({} as t.AgentModelParameters);

    announcePolite({
      message: localize('com_ui_model_parameters_reset'),
      isStatus: true,
    });
  };

  const handleCancel = () => {
    initializedRef.current = false;
    onClose();
  };

  const handleConfirm = () => {
    if (!tempProvider || !tempModel) {
      return;
    }

    setValue('provider', tempProvider, {
      shouldDirty: true,
      shouldValidate: true,
    });

    setValue('model', tempModel, {
      shouldDirty: true,
      shouldValidate: true,
    });

    setValue('model_parameters', tempModelParameters, {
      shouldDirty: true,
      shouldValidate: true,
    });

    if (tempTextOnly !== (currentTextOnly === true)) {
      setValue('text_only', tempTextOnly, { shouldDirty: true });
    }

    localStorage.setItem(LocalStorageKeys.LAST_AGENT_MODEL, tempModel);
    localStorage.setItem(LocalStorageKeys.LAST_AGENT_PROVIDER, tempProvider);

    initializedRef.current = false;
    onClose();
  };

  if (!open) {
    return null;
  }

  return (
    <ParametersModal
      open={open}
      title={localize('com_ui_model_parameters')}
      titleId="agent-model-modal-title"
      onClose={handleCancel}
      onConfirm={handleConfirm}
      confirmDisabled={!tempProvider || !tempModel}
    >
      <div className="grid grid-cols-2 gap-3">
        <div className="mb-1">
          <label
            id="provider-label"
            className="text-text-secondary text-2xs mb-1 block font-medium tracking-wide uppercase"
            htmlFor="provider"
          >
            {localize('com_ui_provider')} <span className="text-text-destructive">*</span>
          </label>

          <ControlCombobox
            selectedValue={tempProvider}
            displayValue={alternateName[tempProvider] ?? tempProvider}
            selectPlaceholder={localize('com_ui_select_provider')}
            searchPlaceholder={localize('com_ui_select_search_provider')}
            setValue={handleProviderChange}
            items={providers.map((provider) => ({
              label: typeof provider === 'string' ? provider : provider.label,
              value: typeof provider === 'string' ? provider : provider.value,
            }))}
            ariaLabel={localize('com_ui_provider')}
            isCollapsed={false}
            showCarat={true}
          />
        </div>

        <div className="mb-1">
          <label
            id="model-label"
            className={cn(
              'text-text-secondary text-2xs mb-1 block font-medium tracking-wide uppercase',
              !tempProvider && 'opacity-60',
            )}
            htmlFor="model"
          >
            {localize('com_ui_model')} <span className="text-text-destructive">*</span>
          </label>

          <ControlCombobox
            selectedValue={tempModel}
            displayValue={getModelLabel(modelLabels, tempModel) ?? tempModel}
            selectPlaceholder={localize('com_ui_select_model')}
            searchPlaceholder={localize('com_ui_select_model')}
            setValue={setTempModel}
            items={models.map((modelItem) => ({
              label: getModelLabel(modelLabels, modelItem) ?? modelItem,
              value: modelItem,
            }))}
            ariaLabel={localize('com_ui_model')}
            isCollapsed={false}
            showCarat={true}
          />
        </div>
      </div>

      <ToggleSetting
        id="agent-text-only"
        label={localize('com_ui_agent_text_only')}
        checked={tempTextOnly}
        onCheckedChange={setTempTextOnly}
        info={<p>{localize('com_ui_agent_text_only_info')}</p>}
      />

      {showParameters && webSearchBlocked && (
        <Alert variant="warning" role="status">
          {localize('com_ui_native_web_search_denied')}
        </Alert>
      )}
      {showParameters && (
        <ParametersFields
          parameters={parameters}
          values={tempModelParameters as Partial<t.TConversation>}
          setOption={setOption as t.TSetOption}
          onReset={handleResetParameters}
          bedrockRegions={bedrockRegions}
          webSearchNotice={webSearchNotice}
        />
      )}
    </ParametersModal>
  );
}
