import { useState } from 'react';
import { Input, Label } from '@librechat/client';
import { getEndpointField } from 'librechat-data-provider';
import { Controller, useWatch, useFormContext } from 'react-hook-form';
import { Button, Input, Label, TextareaAutosize } from '@librechat/client';
import type { ReactNode } from 'react';
import type { InstructionsPromptStatus } from './Instructions';
import type { AgentForm, StringOption } from '~/common';
import { ResolvedProviderIcon } from '~/components/Endpoints/ResolvedProviderIcon';
import { Disclosure, Rows, Section } from '~/components/Workspace/Page/Section';
import { useWorkspace } from '~/components/Workspace/presentation';
import { FieldLabel } from '~/components/Workspace/Page/Field';
import { useLocalize, useAgentCapabilities } from '~/hooks';
import { isRemoteChoice, showsLocalTools } from './remote';
import AdvancedPanel from './Advanced/AdvancedPanel';
import { useAgentFileEntries } from './Tools/hooks';
import { useAgentPanelContext } from '~/Providers';
import { useProviderIcon } from '~/hooks/Endpoint';
import { OverflowTooltip } from '~/components/ui';
import VersionPanel from './Version/VersionPanel';
import ToolsSection from './Tools/ToolsSection';
import { cn, getModelLabel } from '~/utils';
import Instructions from './Instructions';
import RemoteSelect from './RemoteSelect';
import FileContext from './FileContext';
import AgentAvatar from './AgentAvatar';
import ModelPanel from './ModelPanel';
import AgentPrompts from './Prompts';
import Starters from './Starters';

const fieldClass = 'h-9';

interface AgentConfigProps {
  /** The models each provider may run, already narrowed to the pwc_tars whitelist. */
  modelsByProvider: Record<string, string[]>;
  /** The endpoints an agent may run on. */
  providers: StringOption[];
  instructionsPromptStatus?: InstructionsPromptStatus;
  onRetryInstructionsPrompt?: () => void;
  /** The Channels section, placed with the other parts that shape how people reach the agent. */
  channels?: ReactNode;
  /** Sits at the end of the Profile heading, the top right of the form beside the history
   *  pane, such as the control that puts that pane away. */
  profileAction?: ReactNode;
  /** Sits at the end of the Capabilities heading, where the two-column form puts that
   *  column beside the history pane. */
  capabilitiesAction?: ReactNode;
  /** The viewer's event subscriptions on the agent: what outside events start a run of it. */
  events?: ReactNode;
}

export default function AgentConfig({
  modelsByProvider,
  providers,
  instructionsPromptStatus,
  onRetryInstructionsPrompt,
  channels,
  profileAction,
  capabilitiesAction,
  events,
}: AgentConfigProps) {
  const localize = useLocalize();
  const workspace = useWorkspace();
  const methods = useFormContext<AgentForm>();
  const { endpointsConfig, agentsConfig } = useAgentPanelContext();
  const { contextEnabled } = useAgentCapabilities(agentsConfig?.capabilities);

  const {
    control,
    formState: { errors, isSubmitted },
  } = methods;
  const provider = useWatch({ control, name: 'provider' });
  const model = useWatch({ control, name: 'model' });
  const agent = useWatch({ control, name: 'agent' });
  const agent_id = useWatch({ control, name: 'id' });
  const name = useWatch({ control, name: 'name' });
  const [showModelModal, setShowModelModal] = useState(false);
  const { contextFiles } = useAgentFileEntries();
  const isRemote = isRemoteChoice(remote);
  const showsTools = showsLocalTools(remote, {
    agent,
    sdk_runtime: methods.getValues('sdk_runtime'),
  });
  const showsRemote = remote.options.length > 0 || isRemote;

  /** The side panel walks a new agent through name → model → the rest. */
  const step1Completed = Boolean(name?.trim() && !errors.name);
  const step2Completed = Boolean(typeof model === 'string' && model.trim());
  const showStep2 = step1Completed;
  const showStep3 = showStep2 && step2Completed;

  const providerValue = typeof provider === 'string' ? provider : provider?.value;
  const modelLabels = getEndpointField(
    endpointsConfig,
    typeof providerValue === 'string' ? providerValue : undefined,
    'modelLabels',
  );
  const modelDisplayName = model ? (getModelLabel(modelLabels, model) ?? model) : undefined;
  const { provider: providerId, imageURL } = useProviderIcon({
    endpoint: providerValue as string,
    endpointsConfig,
  });

  const modelButton = (
    <button
      id="provider"
      type="button"
      onClick={() => setShowModelModal(true)}
      title={modelDisplayName}
      className={cn(
        'border-border-control bg-surface-secondary text-text-primary hover:bg-surface-tertiary focus-visible:ring-ring-primary relative flex h-9 w-full min-w-0 items-center overflow-hidden rounded-lg border text-sm font-medium transition-colors focus:outline-hidden focus-visible:ring-2',
        model != null && model ? 'px-1' : 'px-3',
      )}
    >
      <div className="flex w-full min-w-0 items-center gap-2">
        {providerValue !== undefined && (
          <div className="avatar-stroke bg-surface-primary text-text-primary relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full">
            <ResolvedProviderIcon
              provider={providerId}
              imageURL={imageURL}
              size={16}
              className="h-2/3 w-2/3"
            />
          </div>
        )}
        <span className="truncate">{modelDisplayName || localize('com_ui_select_model')}</span>
      </div>
    </button>
  );

  const modelPanel = (
    <ModelPanel
      open={showModelModal}
      onClose={() => setShowModelModal(false)}
      modelsByProvider={modelsByProvider}
      providers={providers}
    />
  );

  const nameField = (
    <Controller
      name="name"
      rules={{ required: localize('com_ui_agent_name_is_required') }}
      control={control}
      render={({ field }) => (
        <div className={workspace ? 'flex min-w-0 flex-col gap-1' : 'flex flex-col'}>
          {workspace && (
            <FieldLabel
              htmlFor="name"
              label={localize('com_ui_name')}
              required={true}
              error={errors.name?.message}
              errorId="agent-name-error"
            />
          )}
          <Input
            {...field}
            value={field.value ?? ''}
            maxLength={256}
            className={cn(!workspace && fieldClass)}
            id="name"
            type="text"
            placeholder={localize('com_agents_name_placeholder')}
            aria-label={localize('com_ui_agent_name')}
            aria-required={workspace ? true : undefined}
            aria-invalid={!!errors.name}
            aria-describedby={errors.name ? 'agent-name-error' : undefined}
          />
          {!workspace && errors.name && (
            <div id="agent-name-error" className="text-text-destructive mt-1 text-xs" role="alert">
              {errors.name.message}
            </div>
          )}
        </div>
      )}
    />
  );
  const descriptionField = (
    <Controller
      name="description"
      control={control}
      render={({ field }) => (
        <Input
          {...field}
          value={field.value ?? ''}
          maxLength={512}
          className={workspace ? undefined : fieldClass}
          id="description"
          type="text"
          placeholder={localize('com_agents_description_placeholder')}
          aria-label={localize('com_ui_agent_description')}
        />
      )}
    />
  );

  const identity = (
    <>
      {/* IDENTITY: flat header, always visible, avatar inline */}
      <div className="mt-1 mb-3 flex items-center gap-3">
        <div className="shrink-0">
          <AgentAvatar avatar={agent?.['avatar'] ?? null} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {nameField}
          {descriptionField}
        </div>
      </div>
    </>
  );
  const modelField = (
    <div className="mb-3 w-full">
      <div className="flex w-full min-w-0 flex-col">
        <Label
          variant="secondary"
          className="text-2xs mb-1 block font-medium tracking-wide uppercase"
          htmlFor="provider"
        >
          {localize('com_ui_model')} <span className="text-text-destructive">*</span>
        </Label>
        {modelButton}
      </div>
    </div>
  );
  const instructions = (
    <>
      {/* INSTRUCTIONS */}
      <Instructions
        promptStatus={instructionsPromptStatus}
        onRetryLoad={onRetryInstructionsPrompt}
        hideSourceToggle={agentsConfig?.hideInstructionsSource}
      />
    </>
  );
  const tools = (
    <>
      {/* TOOLS: unified built-ins / tools / actions / mcp / skills */}
      <ToolsSection agentId={agent_id} />

      {/* FILE CONTEXT: standalone section, separate from the tool library */}
      {contextEnabled && (
        <div className={workspace ? undefined : 'mb-3'}>
          <FileContext agent_id={agent_id} files={contextFiles} />
        </div>
      )}
    </>
  );
  /** The saved agent's own pwc_tars prompts, managed on the prompts page. */
  const prompts = <AgentPrompts agent_id={agent_id} />;

  if (workspace) {
    const modelMissing = isSubmitted && !model;
    /* Two columns of one build pane. The first holds what the author writes: who the agent
       is, which model runs it, how a chat opens and what it is told. The second holds what the author
       attaches, as one list. Every group opens with the same heading, so the columns and
       the preview beside them share a first line. */
    return (
      <div data-page-columns="">
        <div data-page-main="">
          <Section title={localize('com_agents_section_profile')} action={profileAction}>
            {/* The avatar spans both rows, so the description sits under the name instead of
              starting a third row of its own. */}
            <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2">
              <div className="row-span-2 shrink-0 self-center">
                <AgentAvatar avatar={agent?.['avatar'] ?? null} />
              </div>
              {nameField}
              <div className="col-start-2">{descriptionField}</div>
            </div>
          </Section>

          <Section title={localize('com_agents_section_behavior')} data-page-fill="">
            <div className="mb-4 flex flex-col gap-1">
              <FieldLabel
                id="agent-model-label"
                htmlFor="provider"
                label={localize('com_ui_model')}
                required={true}
                error={modelMissing ? localize('com_agents_editor_model_required') : undefined}
                errorId="agent-model-error"
              />
              {modelButton}
            </div>
            {/* What the agent offers to be asked comes before what it is told, and takes
              only the rows it has; the instructions keep the rest of the column. */}
            <Starters />
            {prompts}
            <div data-page-field="">{instructions}</div>
          </Section>
        </div>

        <div data-page-side="">
          {showsTools && (
            <Section
              title={localize('com_agents_section_capabilities')}
              action={capabilitiesAction}
            >
              <Rows>{tools}</Rows>
            </Section>
          )}

          {(channels != null || events != null) && (
            <Section title={localize('com_agents_editor_access')}>
              <Rows>
                {channels}
                {events}
              </Rows>
            </Section>
          )}

          <Section
            title={localize('com_ui_advanced')}
            action={
              !showsTools && channels == null && events == null ? capabilitiesAction : undefined
            }
          >
            <AdvancedPanel remote={!showsTools} />
          </Section>

          {agent_id && (
            /* Beside a wide form the page shows the history in its own pane instead. */
            <div data-agent-version-inline="">
              <Disclosure
                title={localize('com_ui_agent_version_history')}
                summary={
                  typeof agent?.version === 'number' && agent.version > 0
                    ? localize('com_agents_editor_version', { 0: agent.version })
                    : undefined
                }
              >
                <VersionPanel />
              </Disclosure>
            </div>
          )}
        </div>
        {modelPanel}
      </div>
    );
  }

  return (
    <div className="h-auto pt-1">
      {identity}

      {/* MODEL: shown once the agent has a name */}
      {showStep2 && modelField}

      {showStep2 && instructions}

      {/* CONVERSATION STARTERS */}
      {showStep2 && <Starters />}

      {/* PROMPTS: the saved agent's own pwc_tars prompts, managed on the prompts page */}
      {showStep2 && prompts}

      {/* CHANNELS: where else people can talk to the agent */}
      {showStep2 && channels}

      {/* EVENTS: what outside events start a run of the agent */}
      {showStep2 && events}

      {/* TOOLS and FILE CONTEXT: shown once a model is picked */}
      {showStep3 && tools}

      {modelPanel}
    </div>
  );
}
