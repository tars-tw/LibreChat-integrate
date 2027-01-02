import React, { useState, useEffect } from 'react';
import { Link, CopyCheck } from 'lucide';
import { Share2Icon, Users, UserCheck, AlertCircle } from 'lucide-react';
import { AccessRoleIds, ResourceType, SystemRoles } from 'librechat-data-provider';
import {
  Alert,
  Label,
  Button,
  Spinner,
  Skeleton,
  OGDialog,
  MorphIcon,
  OGDialogHeader,
  OGDialogFooter,
  OGDialogTitle,
  OGDialogDescription,
  OGDialogContent,
  OGDialogTrigger,
  TooltipAnchor,
  useToastContext,
} from '@librechat/client';
import type { TPrincipal, TTarsMcpShareBlock } from 'librechat-data-provider';
import {
  useResourcePermissionState,
  useCopyToClipboard,
  useAuthContext,
  useShareScopes,
  useLocalize,
} from '~/hooks';
import { computeShareChanges, dedupeNewShares, principalKey } from './shareChanges';
import DirectoryPeoplePicker from './PeoplePicker/DirectoryPeoplePicker';
import UnifiedPeopleSearch from './PeoplePicker/UnifiedPeopleSearch';
import { mcpShareBlocks, permissionErrorKey } from './errors';
import PublicSharingToggle from './PublicSharingToggle';
import { SelectedPrincipalsList } from './PeoplePicker';
import { useGetStartupConfig } from '~/data-provider';
import { MenuContainerContext } from './container';
import McpShareBlocks from './McpShareBlocks';
import { cn } from '~/utils';

export default function GenericGrantAccessDialog({
  resourceName,
  resourceDbId,
  resourceId,
  resourceType,
  scopeType,
  onGrantAccess,
  disabled = false,
  hidePublicSharing = false,
  buttonClassName,
  compact = false,
  canSharePublic: sharePublic,
  children,
  notice,
  extra,
  open,
  onOpenChange,
  triggerRef,
  sharedWith,
}: {
  resourceDbId?: string | null;
  resourceId?: string | null;
  resourceName?: string;
  resourceType: ResourceType;
  /** Listings use the sharing scopes of their underlying kind. */
  scopeType?: ResourceType;
  onGrantAccess?: (shares: TPrincipal[], isPublic: boolean, publicRole?: AccessRoleIds) => void;
  disabled?: boolean;
  /** Offers no public sharing; a resource that is already public keeps the toggle to turn it off. */
  hidePublicSharing?: boolean;
  buttonClassName?: string;
  /** Draws the trigger as one of a bar's quiet icon actions, keeping its count. */
  compact?: boolean;
  /**
   * Lets the caller share with everyone where no role permission says so: a resource whose
   * sharing is held by a system capability (an event connection, by `manage:events`).
   */
  canSharePublic?: boolean;
  children?: React.ReactNode;
  /** A note the dialog shows above the people it is shared with. */
  notice?: React.ReactNode;
  /** A section of the resource's own below the people, which saves by itself. */
  extra?: React.ReactNode;
  /** Opens the dialog from elsewhere, such as a menu item, instead of its own trigger. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Where focus returns when a controlled dialog closes. */
  triggerRef?: React.RefObject<HTMLElement | null>;
  /** How many it is shared with besides its owner, where the caller knows. The list of them is then
   *  loaded when the dialog opens, and not for the button. */
  sharedWith?: number;
}) {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const { showToast } = useToastContext();
  const [isCopying, setIsCopying] = useState(false);
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const controlled = open !== undefined;
  const isModalOpen = controlled ? open : uncontrolledOpen;
  const [menuContainer, setMenuContainer] = useState<HTMLElement | null>(null);
  const ownerErrorId = React.useId();
  const peopleSectionId = React.useId();
  const scopes = useShareScopes(scopeType ?? resourceType);
  const canSharePublic = scopes.everyone || sharePublic === true;
  const canEditAgentInsights =
    resourceType === ResourceType.AGENT && user?.role === SystemRoles.ADMIN;
  const { data: startupConfig } = useGetStartupConfig();
  /** With pwc_tars, everyone and every group is listed to every user like an address
   *  book, so the sharing scopes and the directory lookups behind them do not gate it. */
  const useDirectory = startupConfig?.tarsAuth === true;
  /** Agent admins keep every principal type whatever their role's sharing scopes say. */
  const grantsAnyone = useDirectory || canEditAgentInsights;
  const canGrant = grantsAnyone ? undefined : scopes.canGrant;
  const typeFilter = grantsAnyone ? null : scopes.filter;
  const canManagePrincipals = grantsAnyone || scopes.types.length > 0;

  const {
    config,
    permissionsData,
    isLoadingPermissions,
    isFetchingPermissions,
    permissionsError,
    refetchPermissions,
    updatePermissionsMutation,
    currentShares,
    currentIsPublic,
    currentPublicRole,
    isPublic,
    setIsPublic,
    publicRole,
    setPublicRole,
  } = useResourcePermissionState(
    resourceType,
    resourceDbId,
    isModalOpen,
    sharedWith == null || isModalOpen,
  );
  /** Until the list is there, the count stands in for it. */
  const knownShares = permissionsData == null ? sharedWith : undefined;

  /** An owner can take a project back from everybody even when their role may not share it now. */
  const hasRevocable =
    resourceType === ResourceType.PROJECT &&
    (currentIsPublic ||
      (knownShares ?? 0) > 0 ||
      currentShares.some((share) => share.accessRoleId !== config?.defaultOwnerRoleId));
  /** Nothing to grant or to take back keeps the dialog closed: it would have nothing to do. */
  const canUseShareDialog = canManagePrincipals || canSharePublic || hasRevocable;

  /** State for unified list of all shares (existing + newly added) */
  const [allShares, setAllShares] = useState<TPrincipal[]>([]);
  const [hasChanges, setHasChanges] = useState(false);
  /** Directory picks checked but not added with the picker's Add yet; Save includes them. */
  const [pendingShares, setPendingShares] = useState<TPrincipal[]>([]);
  const [shareBlocks, setShareBlocks] = useState<TTarsMcpShareBlock[]>([]);
  const [defaultPermissionId, setDefaultPermissionId] = useState<AccessRoleIds | undefined>(
    config?.defaultViewerRoleId,
  );

  // Sync all shares with current shares when modal opens, marking existing vs new
  useEffect(() => {
    if (permissionsData && isModalOpen) {
      const shares = permissionsData.principals || [];
      setAllShares(shares.map((share) => ({ ...share, isExisting: true })));
      setHasChanges(false);
    }
  }, [permissionsData, isModalOpen]);

  const resourceUrl = config?.getResourceUrl ? config?.getResourceUrl(resourceId || '') : '';
  const copyResourceUrl = useCopyToClipboard({ text: resourceUrl });

  if (!resourceDbId) {
    return null;
  }

  // Don't render if user has no useful sharing permissions
  if (!canUseShareDialog) {
    return null;
  }

  if (!config) {
    console.error(`Unsupported resource type: ${resourceType}`);
    return null;
  }

  /** Picks not already in the list, with the default role (and insights off). */
  const withShareDefaults = (newShares: TPrincipal[]): TPrincipal[] =>
    dedupeNewShares(allShares, newShares).map((share) => ({
      ...share,
      accessRoleId: defaultPermissionId || config?.defaultViewerRoleId,
      ...(canEditAgentInsights ? { viewInsights: false } : {}),
      isExisting: false, // Mark as newly added
    }));

  // Handler for adding users from search (immediate add to unified list)
  const handleAddFromSearch = (newShares: TPrincipal[]) => {
    const sharesWithDefaults = withShareDefaults(newShares);
    if (!sharesWithDefaults.length) {
      return;
    }

    setAllShares((prev) => [...prev, ...sharesWithDefaults]);
    setHasChanges(true);
  };

  /** What Save writes: the list plus any picks still waiting in the directory picker,
   *  which join exactly as if its Add had been pressed. */
  const pendingToAdd = withShareDefaults(pendingShares);
  const hasPendingShares = pendingToAdd.length > 0;
  const sharesToSave = hasPendingShares ? [...allShares, ...pendingToAdd] : allShares;
  const hasDraft = hasChanges || hasPendingShares;

  // Handler for removing individual shares
  const handleRemoveShare = (shareKey: string) => {
    setAllShares(allShares.filter((share) => principalKey(share) !== shareKey));
    setHasChanges(true);
  };

  // Handler for changing individual share permissions
  const handleRoleChange = (shareKey: string, newRole: string) => {
    setAllShares(
      allShares.map((share) =>
        principalKey(share) === shareKey
          ? { ...share, accessRoleId: newRole as AccessRoleIds }
          : share,
      ),
    );
    setHasChanges(true);
  };

  const handleInsightsChange = (shareKey: string, viewInsights: boolean) => {
    setAllShares(
      allShares.map((share) =>
        principalKey(share) === shareKey ? { ...share, viewInsights } : share,
      ),
    );
    setHasChanges(true);
  };

  // Handler for public access toggle
  const handlePublicToggle = (isPublicValue: boolean) => {
    setIsPublic(isPublicValue);
    setHasChanges(true);
    if (!isPublicValue) {
      setPublicRole(config?.defaultViewerRoleId);
    }
  };

  // Handler for public role change
  const handlePublicRoleChange = (role: string) => {
    setPublicRole(role as AccessRoleIds);
    setHasChanges(true);
  };

  // Save all changes (unified save handler)
  const handleSave = async () => {
    if (!sharesToSave.length && !isPublic && !hasDraft) {
      return;
    }

    setShareBlocks([]);
    try {
      // Diff persisted shares against the working list. Keyed by stable `id`
      // (falling back to idOnTheSource) so the same principal is never simultaneously
      // granted and revoked — see computeShareChanges.
      const { updated, removed } = computeShareChanges(currentShares, sharesToSave);

      const publicChanged = isPublic !== currentIsPublic;
      const publicRoleChanged = isPublic && publicRole !== currentPublicRole;
      const sendPublicUpdate = publicChanged || publicRoleChanged;

      await updatePermissionsMutation.mutateAsync({
        resourceType,
        resourceId: resourceDbId,
        data: {
          updated,
          removed,
          ...(sendPublicUpdate ? { public: isPublic } : {}),
          ...(sendPublicUpdate && isPublic ? { publicAccessRoleId: publicRole } : {}),
        },
      });

      if (onGrantAccess) {
        onGrantAccess(sharesToSave, isPublic, publicRole);
      }

      showToast({
        message: localize('com_ui_permissions_updated_success'),
        status: 'success',
      });

      /** Saved picks leave the picker: once listed, it no longer offers them. */
      setAllShares(sharesToSave);
      setHasChanges(false);
    } catch (error) {
      console.error('Error updating permissions:', error);
      const blocks = mcpShareBlocks(error);
      setShareBlocks(blocks);
      if (blocks.length > 0) {
        /** Picks still in the picker join the list, where the refused ones can be taken off. */
        setAllShares((prev) => [...prev, ...dedupeNewShares(prev, pendingToAdd)]);
        setHasChanges(true);
      }
      showToast({
        message: localize(permissionErrorKey(error)),
        status: 'error',
      });
    }
  };

  const resetDraft = () => {
    const shares = permissionsData?.principals || [];
    setAllShares(shares.map((share) => ({ ...share, isExisting: true })));
    setDefaultPermissionId(config?.defaultViewerRoleId);
    setIsPublic(currentIsPublic);
    setPublicRole(currentPublicRole || config?.defaultViewerRoleId || '');
    setHasChanges(false);
    setPendingShares([]);
    setShareBlocks([]);
  };

  const handleModalOpenChange = (next: boolean) => {
    if (!next) {
      resetDraft();
    }
    if (controlled) {
      onOpenChange?.(next);
      return;
    }
    setUncontrolledOpen(next);
  };

  // Validation and calculated values
  const totalCurrentShares =
    knownShares != null ? knownShares + 1 : currentShares.length + (currentIsPublic ? 1 : 0);

  // Check if there's at least one owner (user, group, or public with owner role)
  const hasAtLeastOneOwner =
    sharesToSave.some((share) => share.accessRoleId === config?.defaultOwnerRoleId) ||
    (isPublic && publicRole === config?.defaultOwnerRoleId);

  // Check if there are any changes to save
  const hasPublicChanges = isPublic !== currentIsPublic || publicRole !== currentPublicRole;
  const submitButtonActive = hasDraft || hasPublicChanges;
  const offersPublicSharing = canSharePublic && !hidePublicSharing;
  const canEndPublicSharing = currentIsPublic && (canSharePublic || hasRevocable);
  const showPublicSharing = !isLoadingPermissions && (offersPublicSharing || canEndPublicSharing);
  /** Without anyone to add, the people are still listed while there is someone to take off. */
  const showPrincipals =
    canManagePrincipals || allShares.length > 0 || (hasDraft && !hasAtLeastOneOwner);
  /** Taking someone off the list settles their part of the refusal. */
  const visibleShareBlocks = shareBlocks.filter((block) =>
    sharesToSave.some((share) => share.idOnTheSource === block.idOnTheSource),
  );

  /** Drops the refused people who were being added; one already shared with keeps their saved access. */
  const handleRemoveBlocked = () => {
    const blocked = new Set(
      visibleShareBlocks.map((block) => `${block.principal_type}:${block.idOnTheSource}`),
    );
    const savedShares = new Map(currentShares.map((share) => [principalKey(share), share]));
    setAllShares((prev) =>
      prev.flatMap((share) => {
        if (!blocked.has(`${share.type}:${share.idOnTheSource}`)) {
          return [share];
        }
        const saved = savedShares.get(principalKey(share));
        return saved ? [{ ...saved, isExisting: true }] : [];
      }),
    );
    setShareBlocks([]);
  };

  // On permissions load failure, keep a compact trigger-sized button so the layout holds,
  // surfacing the error (and a retry on click) through a tooltip.
  if (permissionsError) {
    return (
      <TooltipAnchor
        description={localize('com_ui_permissions_failed_load')}
        render={
          <Button
            size="sm"
            variant="outline"
            type="button"
            disabled={disabled}
            onClick={() => refetchPermissions()}
            aria-label={localize('com_ui_permissions_failed_load')}
            className={cn('h-9', buttonClassName)}
          >
            <div className="text-text-destructive flex min-w-[2rem] items-center justify-center">
              <span className="flex h-6 w-6 items-center justify-center">
                {isFetchingPermissions ? (
                  <Spinner className="h-4 w-4" />
                ) : (
                  <AlertCircle className="icon-md h-4 w-4" aria-hidden="true" />
                )}
              </span>
            </div>
          </Button>
        }
      />
    );
  }

  const compactTrigger = (
    <Button
      size="sm"
      variant="ghost"
      aria-label={localize('com_ui_share_var', {
        0: config?.getShareMessage(resourceName, localize),
      })}
      type="button"
      disabled={disabled}
    >
      <Share2Icon className="size-4" aria-hidden="true" />
      {totalCurrentShares > 0 && <span className="tabular-nums">{totalCurrentShares}</span>}
    </Button>
  );

  const defaultTrigger = (
    <Button
      size="sm"
      variant="outline"
      aria-label={localize('com_ui_share_var', {
        0: config?.getShareMessage(resourceName, localize),
      })}
      type="button"
      disabled={disabled}
      className={cn('h-9', buttonClassName)}
    >
      <div className="text-status-info flex min-w-[2rem] items-center justify-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center">
          <Share2Icon className="icon-md h-4 w-4" />
        </span>
        {totalCurrentShares > 0 && (
          <Label variant="secondary" className="cursor-pointer text-sm font-medium">
            {totalCurrentShares}
          </Label>
        )}
      </div>
    </Button>
  );
  let TriggerComponent: React.ReactNode = defaultTrigger;
  if (children) {
    TriggerComponent = children;
  } else if (compact) {
    TriggerComponent = compactTrigger;
  }

  const shareTitle = localize('com_ui_share_var', {
    0: config?.getShareMessage(resourceName, localize),
  });

  const dialog = (
    <OGDialog open={isModalOpen} onOpenChange={handleModalOpenChange} triggerRef={triggerRef} modal>
      {!controlled && <OGDialogTrigger asChild>{TriggerComponent}</OGDialogTrigger>}
      <OGDialogContent
        ref={setMenuContainer}
        className="flex max-h-[90dvh] w-11/12 max-w-5xl flex-col gap-0 overflow-visible p-0"
        onOpenAutoFocus={(event) => {
          /** Without the search, start on the switch rather than the first focusable control. */
          const toggle = canManagePrincipals
            ? null
            : document.getElementById('share-everyone-toggle');
          if (toggle) {
            event.preventDefault();
            toggle.focus();
          }
        }}
      >
        <OGDialogHeader className="shrink-0 py-5 ps-5 pe-14 text-start sm:ps-6">
          <div className="flex items-start gap-3">
            <div className="border-border-light bg-surface-secondary text-text-secondary flex size-10 shrink-0 items-center justify-center rounded-xl border">
              <Users className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <TooltipAnchor
                description={shareTitle}
                side="bottom"
                focusable={false}
                render={
                  <OGDialogTitle
                    dir="auto"
                    className="cursor-default truncate text-xl leading-7 ltr:text-left rtl:text-right"
                  >
                    {shareTitle}
                  </OGDialogTitle>
                }
              />
              <OGDialogDescription className="sr-only">
                {localize('com_ui_share_access_description')}
              </OGDialogDescription>
            </div>
          </div>
        </OGDialogHeader>

        <div
          className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-3 sm:px-6 sm:py-4"
          aria-busy={isLoadingPermissions}
        >
          {notice}
          {showPrincipals && (
            <section aria-labelledby={peopleSectionId} className="w-full min-w-0">
              <div className="flex items-center justify-between gap-3 px-1 pb-3">
                <h3
                  id={peopleSectionId}
                  className="text-text-primary flex min-w-0 items-center gap-2 text-sm font-semibold tracking-wide uppercase"
                >
                  <UserCheck className="text-text-secondary size-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{localize('com_ui_user_group_permissions')}</span>
                </h3>
                <span className="bg-surface-tertiary text-text-secondary flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium">
                  {allShares.length}
                </span>
              </div>

              <div className="w-full space-y-3">
                {isLoadingPermissions ? (
                  <div className="space-y-2" aria-live="polite">
                    <span className="sr-only">{localize('com_ui_loading')}</span>
                    <Skeleton className="h-10 w-full rounded-lg" />
                    <Skeleton className="h-[3.875rem] w-full rounded-xl" />
                    <Skeleton className="h-[3.875rem] w-full rounded-xl" />
                  </div>
                ) : (
                  <>
                    {useDirectory && (
                      <DirectoryPeoplePicker
                        onAddPeople={handleAddFromSearch}
                        onPendingChange={setPendingShares}
                        allowSelectAllUsers={resourceType === ResourceType.AGENT}
                        excludeIds={allShares.map((s) => s.idOnTheSource)}
                      />
                    )}
                    {!useDirectory && canManagePrincipals && (
                      <UnifiedPeopleSearch
                        onAddPeople={handleAddFromSearch}
                        label={localize('com_ui_search_people_placeholder')}
                        placeholder={localize('com_ui_search_people_placeholder')}
                        typeFilter={typeFilter}
                        excludeIds={allShares.map((s) => s.idOnTheSource)}
                      />
                    )}

                    {!hasAtLeastOneOwner && hasDraft && (
                      <Alert id={ownerErrorId} variant="error">
                        {localize('com_ui_at_least_one_owner_required')}
                      </Alert>
                    )}

                    {visibleShareBlocks.length > 0 && (
                      <McpShareBlocks blocks={visibleShareBlocks} onRemove={handleRemoveBlocked} />
                    )}

                    {allShares.length === 0 ? (
                      canManagePrincipals && (
                        <div className="border-border-light rounded-xl border border-dashed px-5 py-8 text-center">
                          <div className="bg-surface-tertiary text-text-secondary mx-auto flex size-10 items-center justify-center rounded-full">
                            <Users className="size-5" aria-hidden="true" />
                          </div>
                          <p className="text-text-primary mt-3 text-sm font-medium">
                            {localize('com_ui_no_individual_resource_access')}
                          </p>
                          <p className="text-text-secondary mt-1 text-xs">
                            {localize('com_ui_search_above_to_add_people')}
                          </p>
                        </div>
                      )
                    ) : (
                      <SelectedPrincipalsList
                        principles={allShares}
                        onRemoveHandler={handleRemoveShare}
                        resourceType={resourceType}
                        onRoleChange={(id, newRole) => handleRoleChange(id, newRole)}
                        canGrant={canGrant}
                        showInsightsAccess={canEditAgentInsights}
                        onInsightsAccessChange={handleInsightsChange}
                      />
                    )}
                  </>
                )}
              </div>

              {showPublicSharing && (
                <div className="mt-4">
                  <PublicSharingToggle
                    isPublic={isPublic}
                    publicRole={publicRole}
                    onPublicToggle={handlePublicToggle}
                    onPublicRoleChange={handlePublicRoleChange}
                    resourceType={resourceType}
                  />
                </div>
              )}
            </section>
          )}

          {showPublicSharing && !showPrincipals && (
            <section className="w-full">
              <PublicSharingToggle
                isPublic={isPublic}
                publicRole={publicRole}
                onPublicToggle={handlePublicToggle}
                onPublicRoleChange={handlePublicRoleChange}
                resourceType={resourceType}
              />
            </section>
          )}
          {extra}
        </div>

        <div className="border-border-light bg-surface-dialog shrink-0 rounded-b-2xl border-t">
          <OGDialogFooter className="items-center justify-between gap-3 px-4 py-4 sm:px-6">
            <div className="flex flex-wrap gap-2">
              {resourceId && resourceUrl && (
                <TooltipAnchor
                  description={
                    isCopying
                      ? config?.getCopyUrlMessage(localize)
                      : localize('com_ui_copy_url_to_clipboard')
                  }
                  render={
                    <Button
                      variant="outline"
                      onClick={() => {
                        if (isCopying) return;
                        if (!copyResourceUrl(setIsCopying)) return;
                        showToast({
                          message: localize('com_ui_agent_url_copied'),
                          status: 'success',
                        });
                      }}
                      disabled={isCopying}
                      className={cn('shrink-0', isCopying ? 'cursor-default' : '')}
                      aria-label={localize('com_ui_copy_url_to_clipboard')}
                    >
                      <MorphIcon
                        icon={isCopying ? CopyCheck : Link}
                        size="var(--theme-icon-size, 1rem)"
                      />
                      {isCopying
                        ? config?.getCopyUrlMessage(localize)
                        : localize('com_ui_copy_url_to_clipboard')}
                    </Button>
                  }
                />
              )}
            </div>
            <Button
              variant="submit"
              onClick={handleSave}
              disabled={
                isLoadingPermissions ||
                updatePermissionsMutation.isLoading ||
                !submitButtonActive ||
                (hasDraft && !hasAtLeastOneOwner)
              }
              aria-label={localize('com_ui_save')}
              aria-describedby={hasDraft && !hasAtLeastOneOwner ? ownerErrorId : undefined}
            >
              {updatePermissionsMutation.isLoading ? (
                <div className="flex items-center gap-2">
                  <Spinner className="size-4" />
                  {localize('com_ui_saving')}
                </div>
              ) : (
                localize('com_ui_save')
              )}
            </Button>
          </OGDialogFooter>
        </div>
      </OGDialogContent>
    </OGDialog>
  );

  return (
    <MenuContainerContext.Provider value={menuContainer}>{dialog}</MenuContainerContext.Provider>
  );
}
