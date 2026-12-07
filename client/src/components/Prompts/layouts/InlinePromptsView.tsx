import { Button, Spinner } from '@librechat/client';
import { useParams, useLocation, Navigate } from 'react-router-dom';
import { PermissionTypes, Permissions } from 'librechat-data-provider';
import { useHasAccess, useAuthContext, useLocalize } from '~/hooks';
import { useGetRole } from '~/data-provider';
import { isNotFoundError } from '~/utils';
import TarsPromptList from '../Tars/List';
import TarsPromptForm from '../Tars/Form';

/**
 * The TARS prompt pages (`/prompts/...`): the prompt list beside the editor. The host's
 * workspace presentation does not change it; TARS prompts always open on this page.
 */
export default function InlinePromptsView(_props: { workspace?: boolean }) {
  const { promptId, domainId, knowledgeBaseId, agentId } = useParams();
  const localize = useLocalize();
  const { user, roles } = useAuthContext();

  const hasAccess = useHasAccess({
    permissionType: PermissionTypes.PROMPTS,
    permission: Permissions.USE,
  });
  const hasCreateAccess = useHasAccess({
    permissionType: PermissionTypes.PROMPTS,
    permission: Permissions.CREATE,
  });

  // Shares the auth context's role query, which keeps no error of its own.
  const roleQuery = useGetRole(user?.role ?? '_', { enabled: user?.role != null });

  // On a fresh page load the roles arrive after the first render; redirect only once they are known.
  const rolesLoaded = user?.role != null && roles?.[user.role] != null;
  // A role that no longer exists grants nothing, so it redirects as a missing permission does.
  if (!rolesLoaded && roleQuery.isError && isNotFoundError(roleQuery.error)) {
    return <Navigate to="/c/new" replace />;
  }
  if (!rolesLoaded && roleQuery.isError) {
    return (
      <div className="bg-surface-primary-alt text-text-secondary flex h-full w-full flex-col items-center justify-center gap-2 text-sm">
        <span role="alert">{localize('com_ui_prompt_permissions_load_error')}</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={roleQuery.isFetching}
          onClick={() => void roleQuery.refetch()}
        >
          {localize('com_ui_retry')}
        </Button>
      </div>
    );
  }
  if (!rolesLoaded) {
    return (
      <div className="bg-surface-primary-alt flex h-full w-full items-center justify-center">
        <Spinner tone="secondary" aria-label={localize('com_ui_loading')} />
      </div>
    );
  }

  if (!hasAccess) {
    return <Navigate to="/c/new" replace />;
  }

  return (
    <div className="bg-surface-primary-alt flex h-full w-full overflow-hidden">
      <div className="hidden h-full md:flex">
        <TarsPromptList
          domainId={domainId}
          knowledgeBaseId={knowledgeBaseId}
          agentId={agentId}
          activePromptId={promptId}
        />
      </div>
      <div className="h-full min-w-0 flex-1 overflow-y-auto">
        <TarsPromptForm
          promptId={promptId}
          domainId={domainId}
          knowledgeBaseId={knowledgeBaseId}
          agentId={agentId}
        />
      </div>
    </div>
  );
}
