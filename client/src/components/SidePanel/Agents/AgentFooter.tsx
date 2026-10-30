import { KeyRound, Store } from 'lucide-react';
import { useWatch, useFormContext } from 'react-hook-form';
import { Button, Spinner, TooltipAnchor, useMediaQuery } from '@librechat/client';
import { SystemRoles, ResourceType, PermissionBits } from 'librechat-data-provider';
import type { AgentForm, AgentPanelProps } from '~/common';
import type { SaveState } from './Page/Status';
import { useLocalize, useAuthContext, useShareScopes, useResourcePermissions } from '~/hooks';
import { WorkspaceActions, useWorkspace } from '~/components/Workspace/presentation';
import { SaveButton, SaveBar } from '~/components/Workspace/Page/Save';
import { usePublishEntry } from '~/components/Marketplace/Publish';
import { GenericGrantAccessDialog } from '~/components/Sharing';
import { useUpdateAgentMutation } from '~/data-provider';
import AdvancedButton from './Advanced/AdvancedButton';
import { FormStatus, StartLabel } from './Page/Status';
import VersionButton from './Version/VersionButton';
import { Panel, isEphemeralAgent } from '~/common';
import DuplicateAgent from './DuplicateAgent';
import DeleteButton from './DeleteButton';
import Menu from './Page/Menu';
import Served from './Served';

export default function AgentFooter({
  activePanel,
  createMutation,
  updateMutation,
  setActivePanel,
  setCurrentAgentId,
  isAvatarUploading = false,
  remote = false,
  formId,
  save = 'saved',
  version,
  onStartChat,
}: Pick<
  AgentPanelProps,
  'setCurrentAgentId' | 'createMutation' | 'activePanel' | 'setActivePanel'
> & {
  updateMutation: ReturnType<typeof useUpdateAgentMutation>;
  isAvatarUploading?: boolean;
  /** The agent is bound to a runtime, also one that is not available here, and may have no model. */
  remote?: boolean;
  /** The form this footer saves, so its Save still submits from the page header. */
  formId?: string;
  /** Where the form stands against what is stored, shown beside Save on a page. */
  save?: SaveState;
  /** The stored version, named beside the saved state. */
  version?: number;
  /** Opens a chat with the stored agent, saving first when there are unsaved edits.
   *  Absent while there is nothing stored to run. */
  onStartChat?: () => void;
}) {
  const localize = useLocalize();
  const workspace = useWorkspace();
  /** A phone's header has room for the back link and Save; the rest stays on the page. */
  const compact = useMediaQuery('(max-width: 639px)');
  const { user } = useAuthContext();

  const methods = useFormContext<AgentForm>();

  const { control, formState } = methods;
  const agent = useWatch({ control, name: 'agent' });
  const agent_id = useWatch({ control, name: 'id' });
  const name = useWatch({ control, name: 'name' });
  const model = useWatch({ control, name: 'model' });
  /** The two things the server cannot create an agent without; Save waits for both
   *  instead of failing on submit. */
  const ready = (name ?? '').trim() !== '' && (remote || (model ?? '') !== '');
  const hasAccessToShareAgents = useShareScopes(ResourceType.AGENT).canShare;
  const hasAccessToShareRemoteAgents = useShareScopes(ResourceType.REMOTE_AGENT).canShare;
  const { hasPermission, isLoading: permissionsLoading } = useResourcePermissions(
    ResourceType.AGENT,
    agent?._id || '',
  );
  const { hasPermission: hasRemoteAgentPermission, isLoading: remotePermissionsLoading } =
    useResourcePermissions(ResourceType.REMOTE_AGENT, agent?._id || '');

  const publish = usePublishEntry({
    kind: 'agent',
    sourceId: agent_id && !isEphemeralAgent(agent_id) ? agent?._id : undefined,
    name: agent?.name ?? '',
    summary: agent?.description ?? undefined,
  });
  /** A listing is published from the stored agent, so unsaved edits are not in it. */
  const publishLabel = formState.isDirty
    ? localize('com_marketplace_publish_saved')
    : localize('com_marketplace_publish');

  const canShareThisAgent = hasPermission(PermissionBits.SHARE);
  const canEditThisAgent = hasPermission(PermissionBits.EDIT);
  const canDeleteThisAgent = hasPermission(PermissionBits.DELETE);
  const canShareRemoteAgent = hasRemoteAgentPermission(PermissionBits.SHARE);
  const isAdmin = user?.role === SystemRoles.ADMIN;
  const isSaving = createMutation.isLoading || updateMutation.isLoading || isAvatarUploading;
  const saveLabel = agent_id ? localize('com_ui_save') : localize('com_ui_create');
  const renderSaveButton = () => (
    <span className="t-icon-swap" data-state={isSaving ? 'b' : 'a'} aria-hidden={false}>
      <span className="t-icon" data-icon="a">
        {saveLabel}
      </span>
      <span className="t-icon" data-icon="b">
        <Spinner className="icon-md" aria-hidden="true" />
      </span>
    </span>
  );

  const showButtons = activePanel === Panel.builder;

  return (
    <div className="mb-1 flex w-full flex-col gap-2">
      {showButtons && (
        <div className={`grid gap-2 ${agent_id ? 'grid-cols-2' : 'grid-cols-1'}`}>
          <AdvancedButton setActivePanel={setActivePanel} />
          {!!agent_id && <VersionButton setActivePanel={setActivePanel} />}
        </div>
      )}
      <div className="flex items-center gap-2">
        {/* Secondary actions share one group so they read as a set beside the primary Save. */}
        <div
          role="group"
          aria-label={localize('com_ui_agent_actions')}
          className="flex shrink-0 items-center gap-1.5"
        >
          {(agent?.author === user?.id || user?.role === SystemRoles.ADMIN || canDeleteThisAgent) &&
            !permissionsLoading && (
              <DeleteButton
                agent_id={agent_id}
                setCurrentAgentId={setCurrentAgentId}
                createMutation={createMutation}
              />
            )}
          {(agent?.author === user?.id || isAdmin || canShareThisAgent) &&
            (hasAccessToShareAgents || isAdmin) &&
            !permissionsLoading && (
              <GenericGrantAccessDialog
                compact
                resourceDbId={agent?._id}
                resourceId={agent_id}
                resourceName={agent?.name ?? ''}
                resourceType={ResourceType.AGENT}
                hidePublicSharing
              />
            )}
          {(agent?.author === user?.id ||
            user?.role === SystemRoles.ADMIN ||
            canShareRemoteAgent) &&
            hasAccessToShareRemoteAgents &&
            !remotePermissionsLoading &&
            agent?._id && (
              <GenericGrantAccessDialog
                resourceDbId={agent?._id}
                resourceId={agent_id}
                resourceName={agent?.name ?? ''}
                resourceType={ResourceType.REMOTE_AGENT}
                hidePublicSharing
              >
                <TooltipAnchor
                  description={localize('com_ui_remote_access')}
                  render={
                    <Button
                      variant="outline"
                      size="dense"
                      type="button"
                      aria-label={localize('com_ui_remote_access')}
                      className="h-9 w-auto"
                    >
                      <Globe className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  }
                />
              </GenericGrantAccessDialog>
            )}
          {(agent?.author === user?.id || user?.role === SystemRoles.ADMIN || canEditThisAgent) &&
            !permissionsLoading && <DuplicateAgent agent_id={agent_id} />}
        </div>
        {/* Submit Button */}
        <Button
          /* Rests as an outline until it can create, like the page's Save: a dimmed green
             reads as a muddy label on a dark panel. */
          variant={ready || isSaving ? 'submit' : 'outline'}
          size="sm"
          /* Fills what the row leaves, the whole width when there is nothing beside it
             or when it wraps below the others. */
          className="min-w-20 flex-auto"
          type="submit"
          disabled={isSaving || !ready}
          aria-busy={isSaving}
          aria-label={saveLabel}
        >
          {renderSaveButton()}
        </Button>
      </div>
    </div>
  );
}
