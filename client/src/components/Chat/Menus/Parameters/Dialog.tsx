import { useMemo, useState, useEffect, useCallback } from 'react';
import keyBy from 'lodash/keyBy';
import { Alert } from '@librechat/client';
import {
  excludedKeys,
  paramSettings,
  getSettingsKeys,
  getEndpointField,
  SettingDefinition,
  normalizeEndpointName,
  resolveDropParamsUIKeys,
  applyModelAwareDefaults,
  applyModelOutputLimit,
} from 'librechat-data-provider';
import type { TConversation, TSetOption } from 'librechat-data-provider';
import { webSearchSwitchesCustomEndpoint } from '~/components/SidePanel/Parameters/routing';
import { useGetEndpointsQuery, useGetStartupConfig } from '~/data-provider';
import { useModelOutputLimit } from '~/hooks/Endpoint/useModelOutputLimit';
import ParametersFields from '~/components/SidePanel/Parameters/Fields';
import ParametersModal from '~/components/SidePanel/Parameters/Modal';
import { useChatContext, useLiveAnnouncer } from '~/Providers';
import { useLocalize } from '~/hooks';
import { logger } from '~/utils';

type ParameterValues = Partial<TConversation>;

/**
 * Per-conversation 模型參數, staged rather than live-applied: edits land in local state
 * and only reach the conversation on 確認, so 關閉 discards them.
 */
export default function ParametersDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const { conversation, setConversation } = useChatContext();
  const { announcePolite } = useLiveAnnouncer();
  const { data: endpointsConfig = {} } = useGetEndpointsQuery();
  const { data: startupConfig } = useGetStartupConfig();

  const [values, setValues] = useState<ParameterValues>({});

  const provider = conversation?.endpoint ?? '';
  const model = conversation?.model ?? '';
  /** The staged switch, so turning native search on or off reshapes the settings it routes. */
  const webSearch = (values.web_search ?? conversation?.web_search) as boolean | null | undefined;

  const maxOutput = useModelOutputLimit(endpointsConfig, provider, model);

  const bedrockRegions = useMemo(
    () => endpointsConfig?.[provider]?.availableRegions ?? [],
    [endpointsConfig, provider],
  );

  const endpointType = useMemo(
    () => getEndpointField(endpointsConfig, provider, 'type'),
    [endpointsConfig, provider],
  );

  const { parameters, visibleParameters } = useMemo(() => {
    const customParams = endpointsConfig[provider]?.customParams ?? {};
    const [combinedKey, endpointKey] = getSettingsKeys(endpointType ?? provider, model);
    const overriddenEndpointKey = customParams.defaultParamsEndpoint ?? endpointKey;
    const dropParamsMap = startupConfig?.endpointsDropParamsMap;
    const dropParamsEntry =
      dropParamsMap?.[provider] ?? dropParamsMap?.[normalizeEndpointName(provider)];
    const resolvedDropParams = Array.isArray(dropParamsEntry)
      ? dropParamsEntry
      : dropParamsEntry?.[model];
    const dropParamsSet = resolveDropParamsUIKeys(
      Array.isArray(resolvedDropParams) ? resolvedDropParams : undefined,
      overriddenEndpointKey,
    );
    const defaultParams = paramSettings[combinedKey] ?? paramSettings[overriddenEndpointKey] ?? [];
    const overriddenParams = endpointsConfig[provider]?.customParams?.paramDefinitions ?? [];
    const overriddenParamsMap = keyBy(overriddenParams, 'key');
    /** Model visibility must not determine which stored settings survive pruning.
     * Explicit administrator drops still remove a key from both sets. */
    const parameters = defaultParams.filter(
      (param) => param != null && !dropParamsSet.has(param.key),
    );
    const visibleParameters = applyModelOutputLimit(
      applyModelAwareDefaults(
        parameters,
        overriddenEndpointKey,
        model,
        endpointsConfig?.[provider ?? '']?.responsesApiRouting,
        undefined,
        webSearch,
      ).map((param) => (overriddenParamsMap[param.key] as SettingDefinition) ?? param),
      maxOutput,
    );
    return { parameters, visibleParameters };
  }, [endpointType, endpointsConfig, maxOutput, model, provider, startupConfig, webSearch]);

  const paramKeys = useMemo(
    () => new Set(parameters.filter((setting) => setting != null).map((setting) => setting.key)),
    [parameters],
  );

  /** Seed once per opening so a re-render mid-edit cannot clobber staged values. */
  useEffect(() => {
    if (!open) {
      return;
    }

    const staged: ParameterValues = {};
    paramKeys.forEach((key) => {
      if (conversation?.[key] != null) {
        staged[key] = conversation[key];
      }
    });
    setValues(staged);
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [open]);

  const setOption = useCallback<TSetOption>(
    (optionKey) => (newValue) => {
      setValues((prev) => ({ ...prev, [optionKey]: newValue }));
    },
    [],
  );

  const handleReset = useCallback(() => {
    setValues({});
    announcePolite({ message: localize('com_ui_model_parameters_reset'), isStatus: true });
  }, [announcePolite, localize]);

  const handleConfirm = useCallback(() => {
    setConversation((prev) => {
      if (!prev) {
        return prev;
      }

      const updatedConversation = { ...prev };
      const updatedKeys: string[] = [];

      /** Drop params the current endpoint/model no longer defines, then write the staged
       *  ones — an absent staged value means the user reset it back to the default. */
      Object.keys(updatedConversation).forEach((key) => {
        if (paramKeys.has(key) || excludedKeys.has(key)) {
          return;
        }

        if (prev[key] != null) {
          updatedKeys.push(key);
          delete updatedConversation[key];
        }
      });

      paramKeys.forEach((key) => {
        const value = values[key];
        if (value === undefined) {
          if (updatedConversation[key] !== undefined) {
            updatedKeys.push(key);
            delete updatedConversation[key];
          }
          return;
        }

        if (updatedConversation[key] !== value) {
          updatedKeys.push(key);
          updatedConversation[key] = value;
        }
      });

      if (updatedKeys.length === 0) {
        return prev;
      }

      logger.log('parameters', 'parameters applied, updated keys:', updatedKeys);
      return updatedConversation;
    });

    onClose();
  }, [onClose, paramKeys, setConversation, values]);

  const webSearchNotice = webSearchSwitchesCustomEndpoint({
    provider,
    endpointType,
    model,
    endpointsConfig,
    startupConfig,
    values,
    webSearchVisible: visibleParameters.some((setting) => setting.key === 'web_search'),
  }) ? (
    <Alert variant="info" role="status">
      {localize('com_ui_web_search_uses_responses_api')}
    </Alert>
  ) : undefined;

  return (
    <ParametersModal
      open={open}
      title={localize('com_ui_model_parameters')}
      titleId="chat-model-parameters-title"
      onClose={onClose}
      onConfirm={handleConfirm}
    >
      <ParametersFields
        parameters={visibleParameters}
        values={values}
        setOption={setOption}
        onReset={handleReset}
        bedrockRegions={bedrockRegions}
        webSearchNotice={webSearchNotice}
      />
    </ParametersModal>
  );
}
