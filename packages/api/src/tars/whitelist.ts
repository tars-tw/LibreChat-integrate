import type {
  TTarsProvisionInput,
  TTarsWhitelistGroup,
  TTarsWhitelistAccount,
  TTarsProvisionResponse,
  TTarsWhitelistAccountState,
  TTarsWhitelistAccountsResponse,
} from 'librechat-data-provider';
import type { TarsUserGroup } from './groups';
import type { TarsAccount } from './users';
import { fetchTarsAllUserGroups, isTarsGroupEnabled, parseTarsGroupIds } from './groups';
import { hasTarsAdminRole } from '~/auth/tars';
import { fetchTarsSsoConfigs } from './sso';
import { fetchTarsUsers } from './users';
import { tarsFetch } from './client';

/**
 * Which directory an account belongs to, in the order pwc_tars picks between accounts of
 * the same name (`_owner_rank` in its `ad_accounts.py`): this directory, no usable one,
 * another enabled one, and a local account last.
 */
enum Owner {
  thisAd,
  unclaimed,
  otherAd,
  local,
}

function ownerOf(account: TarsAccount, configId: string, otherAds: Map<string, string>): Owner {
  if (account.is_sso_user !== true) {
    return Owner.local;
  }
  if (account.sso_config_id === configId) {
    return Owner.thisAd;
  }
  return account.sso_config_id != null && otherAds.has(account.sso_config_id)
    ? Owner.otherAd
    : Owner.unclaimed;
}

const toWhitelistGroup = (group: TarsUserGroup): TTarsWhitelistGroup => ({
  id: group.id,
  name: group.name,
  synced: group.is_syncbyad === true,
  enabled: isTarsGroupEnabled(group),
  admin: hasTarsAdminRole(parseTarsGroupIds(group.role_id).map(Number)),
});

const OTHERS_ACCOUNT: Partial<Record<Owner, TTarsWhitelistAccountState>> = {
  [Owner.otherAd]: 'other_ad',
  [Owner.local]: 'local',
};

/**
 * The pwc_tars account behind each whitelisted username, with its groups, and the groups
 * those accounts can be put in by hand. Reads only
 * pwc_tars's database, so it answers even when the directory is slow or unreachable.
 * An account that belongs to someone else comes back without its name and groups:
 * they are not this whitelist entry's.
 */
export async function fetchTarsWhitelistAccounts(
  tarsId: string,
  configId: string,
  usernames: string[],
  baseUrl?: string,
): Promise<TTarsWhitelistAccountsResponse> {
  const [accounts, groups, configs] = await Promise.all([
    fetchTarsUsers(baseUrl),
    fetchTarsAllUserGroups(baseUrl),
    fetchTarsSsoConfigs(tarsId, baseUrl),
  ]);
  const otherAds = new Map(
    configs
      .filter((config) => config.id !== configId && config.status === 1)
      .map((config) => [config.id, config.ldap_name || config.ldap_server_address || config.id]),
  );
  const whitelistGroups = groups.map(toWhitelistGroup);
  const groupsById = new Map(whitelistGroups.map((group) => [group.id, group]));

  const byUsername = new Map<string, { account: TarsAccount; owner: Owner }>();
  for (const account of accounts) {
    const key = account.username.toLowerCase();
    const owner = ownerOf(account, configId, otherAds);
    const current = byUsername.get(key);
    if (!current || owner < current.owner) {
      byUsername.set(key, { account, owner });
    }
  }

  const users = usernames.map((username): TTarsWhitelistAccount => {
    const match = byUsername.get(username.trim().toLowerCase());
    if (!match) {
      return { username, state: 'none', groups: [] };
    }
    const { account, owner } = match;
    const othersState = OTHERS_ACCOUNT[owner];
    if (othersState) {
      return {
        username,
        state: othersState,
        user_id: account.id,
        groups: [],
        ...(owner === Owner.otherAd && { ad_name: otherAds.get(account.sso_config_id ?? '') }),
      };
    }
    return {
      username,
      state: account.status === 'active' ? 'active' : 'inactive',
      user_id: account.id,
      display_name: account.display_name,
      ...(account.id === tarsId && { is_self: true }),
      groups: parseTarsGroupIds(account.user_group_id)
        .map((groupId) => groupsById.get(groupId))
        .filter((group): group is TTarsWhitelistGroup => group != null),
    };
  });
  return { users, groups: whitelistGroups.filter((group) => group.enabled && !group.synced) };
}

/** A few hundred accounts take seconds, but a slow directory can hold the lookup much longer. */
const PROVISION_TIMEOUT_MS = 120000;

/**
 * Creates the missing pwc_tars accounts of whitelist entries and changes the hand-made
 * groups of all of them. pwc_tars handles each entry on its own and explains the ones it
 * skipped, so a successful call can still hold failures.
 */
export async function provisionTarsAdAccounts(
  tarsId: string,
  configId: string,
  input: Partial<TTarsProvisionInput>,
  baseUrl?: string,
): Promise<TTarsProvisionResponse> {
  const response = await tarsFetch<{ data: TTarsProvisionResponse }>(
    '/api/settings/provision_ad_accounts',
    {
      method: 'POST',
      body: {
        config_id: configId,
        usernames: input.usernames,
        add_group_ids: input.add_group_ids,
        remove_group_ids: input.remove_group_ids,
        create_missing: input.create_missing === true,
      },
      asUser: tarsId,
      timeoutMs: PROVISION_TIMEOUT_MS,
      baseUrl,
    },
  );
  return response.data;
}
