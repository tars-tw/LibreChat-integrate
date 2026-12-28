import {
  logger,
  BASE_CONFIG_PRINCIPAL_ID,
  isConfigRevisionConflict,
} from '@librechat/data-schemas';
import {
  PrincipalType,
  PrincipalModel,
  mergeFileConfig,
  getExtensionRule,
  normalizeExtension,
  getFileExtensionProblem,
  saveFileExtensionsSchema,
  DEFAULT_EXTENSION_PREVIEW_TOKENS,
} from 'librechat-data-provider';
import type {
  TFileExtensionList,
  TFileExtensionRule,
  TFileExtensionRules,
  FileExtensionProblem,
} from 'librechat-data-provider';
import type { AppConfig, AllMethods } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { GetAppConfigOptions } from '~/app/service';
import type { TarsActionLogEntry } from './syslogs';
import type { ServerRequest } from '~/types/http';

const EXTENSIONS_PATH = 'fileConfig.extensions';
const AUDIT_MODULE = 'file-extensions';
const AUDIT_NAME_MAX_LENGTH = 200;

export interface TarsFileExtensionDeps
  extends Pick<
    AllMethods,
    'patchConfigFields' | 'toggleConfigActive' | 'tombstoneConfigField' | 'unsetConfigFieldTracked'
  > {
  getAppConfig: (options?: GetAppConfigOptions) => Promise<AppConfig>;
  invalidateConfigCaches: (tenantId?: string) => Promise<void>;
  recordAudit: (actorTarsId: string, entry: TarsActionLogEntry) => Promise<void>;
}

type FileExtensionHandler = (req: ServerRequest, res: Response) => Promise<void>;

export interface TarsFileExtensionHandlers {
  list: FileExtensionHandler;
  save: FileExtensionHandler;
  remove: FileExtensionHandler;
}

/** A rule the caller cannot save, named so the page can point at it. */
class FileExtensionRuleError extends Error {
  constructor(
    readonly extension: string,
    readonly problem: FileExtensionProblem,
  ) {
    super(`The extension "${extension}" cannot have a rule: ${problem}`);
  }
}

const getTenantId = (req: ServerRequest): string | undefined => req.user?.tenantId;

const describeRule = (extension: string, { parse, instructions }: TFileExtensionRule): string =>
  `.${extension}（${parse ? '先嘗試讀取' : '僅供程式讀取'}${instructions ? '，有用法提示' : ''}）`;

function isSameRule(left: TFileExtensionRule, right: TFileExtensionRule): boolean {
  return (
    left.parse === right.parse &&
    (left.description ?? '') === (right.description ?? '') &&
    (left.instructions ?? '') === (right.instructions ?? '')
  );
}

/** Rules keyed by extension, each checked the way librechat.yaml's are. */
function toRules(body: unknown): TFileExtensionRules | null {
  const parsed = saveFileExtensionsSchema.safeParse(body);
  if (!parsed.success) {
    return null;
  }
  const rules: TFileExtensionRules = {};
  for (const { extension: typed, parse, description, instructions } of parsed.data.rules) {
    const extension = normalizeExtension(typed);
    const problem = getFileExtensionProblem(extension);
    if (problem) {
      throw new FileExtensionRuleError(extension, problem);
    }
    /* Written even when blank: the rule is merged over librechat.yaml's, whose text would stay. */
    rules[extension] = {
      parse,
      description: description?.trim() ?? '',
      instructions: instructions?.trim() ?? '',
    };
  }
  return rules;
}

/**
 * The admin page over `fileConfig.extensions`: what librechat.yaml defines, with the changes made
 * on the page kept in the Base config override, which every request's config already merges in.
 */
export function createTarsFileExtensionHandlers(
  deps: TarsFileExtensionDeps,
): TarsFileExtensionHandlers {
  const readYamlRules = async (tenantId?: string): Promise<TFileExtensionRules> => {
    const config = await deps.getAppConfig({ tenantId, baseOnly: true });
    return mergeFileConfig(config.fileConfig).extensions ?? {};
  };

  async function readList(tenantId?: string): Promise<TFileExtensionList> {
    const [yamlRules, config] = await Promise.all([
      readYamlRules(tenantId),
      deps.getAppConfig({
        tenantId,
        failClosed: true,
        bypassOverrideCache: true,
        skipRuntimeAugmentation: true,
      }),
    ]);
    const { extensions = {}, extensionPreviewTokens } = mergeFileConfig(config.fileConfig);
    const entries = Object.entries(extensions).map(([extension, rule]) => {
      const yamlRule = getExtensionRule(yamlRules, extension);
      const isFromYaml = yamlRule != null && isSameRule(yamlRule, rule);
      return { ...rule, extension, source: isFromYaml ? ('config' as const) : ('admin' as const) };
    });
    return {
      extensions: entries.sort((a, b) => a.extension.localeCompare(b.extension)),
      previewTokens: extensionPreviewTokens ?? DEFAULT_EXTENSION_PREVIEW_TOKENS,
    };
  }

  /** An override that is switched off applies to nobody, so a saved change turns it on. */
  async function activate(saved: { isActive?: boolean } | null): Promise<void> {
    if (saved?.isActive === false) {
      await deps.toggleConfigActive(PrincipalType.ROLE, BASE_CONFIG_PRINCIPAL_ID, true);
    }
  }

  /** The change has committed by now: neither a cache nor an audit failure may undo the reply. */
  async function settle(req: ServerRequest, entry: TarsActionLogEntry): Promise<void> {
    try {
      await deps.invalidateConfigCaches(getTenantId(req));
    } catch (error) {
      logger.error('[tars-file-extensions] Could not drop the config cache', error);
    }
    try {
      await deps.recordAudit(req.user?.tarsId ?? '', entry);
    } catch (error) {
      logger.error('[tars-file-extensions] Could not record the change', error);
    }
  }

  function fail(res: Response, error: unknown, fallback: string): void {
    if (error instanceof FileExtensionRuleError) {
      const { message, extension, problem } = error;
      res.status(400).json({ error: message, extension, problem });
      return;
    }
    if (isConfigRevisionConflict(error)) {
      res.status(409).json({ error: 'Config was modified by another request' });
      return;
    }
    logger.error(`[tars-file-extensions] ${fallback}`, error);
    res.status(500).json({ error: fallback });
  }

  async function list(req: ServerRequest, res: Response): Promise<void> {
    try {
      res.json(await readList(getTenantId(req)));
    } catch (error) {
      fail(res, error, 'Failed to read the file extensions');
    }
  }

  async function save(req: ServerRequest, res: Response): Promise<void> {
    try {
      const rules = toRules(req.body);
      if (!rules) {
        res.status(400).json({ error: 'Invalid file extension rules' });
        return;
      }
      const tenantId = getTenantId(req);
      const current = await readList(tenantId);
      const known = new Set(current.extensions.map(({ extension }) => extension));
      const extensions = Object.keys(rules);
      const saved = await deps.patchConfigFields(
        PrincipalType.ROLE,
        BASE_CONFIG_PRINCIPAL_ID,
        PrincipalModel.ROLE,
        Object.fromEntries(
          extensions.map((extension) => [`${EXTENSIONS_PATH}.${extension}`, rules[extension]]),
        ),
      );
      await activate(saved);
      await settle(req, {
        action_type: extensions.every((extension) => known.has(extension)) ? 'UPDATE' : 'CREATE',
        module: AUDIT_MODULE,
        target_type: 'file_extension',
        target_name: extensions.join(', ').slice(0, AUDIT_NAME_MAX_LENGTH),
        description: `設定上傳副檔名：${extensions
          .map((extension) => describeRule(extension, rules[extension]))
          .join('、')}`,
      });
      res.json(await readList(tenantId));
    } catch (error) {
      fail(res, error, 'Failed to save the file extensions');
    }
  }

  /** A librechat.yaml rule is hidden by a tombstone; the file itself is never touched. */
  async function remove(req: ServerRequest, res: Response): Promise<void> {
    try {
      const extension = normalizeExtension((req.params as { extension?: string }).extension ?? '');
      const problem = getFileExtensionProblem(extension);
      if (problem) {
        throw new FileExtensionRuleError(extension, problem);
      }
      const tenantId = getTenantId(req);
      const [{ extensions }, yamlRules] = await Promise.all([
        readList(tenantId),
        readYamlRules(tenantId),
      ]);
      if (!extensions.some((entry) => entry.extension === extension)) {
        res.status(404).json({ error: 'No such file extension' });
        return;
      }
      const path = `${EXTENSIONS_PATH}.${extension}`;
      if (getExtensionRule(yamlRules, extension)) {
        const hidden = await deps.tombstoneConfigField(
          PrincipalType.ROLE,
          BASE_CONFIG_PRINCIPAL_ID,
          PrincipalModel.ROLE,
          path,
        );
        await activate(hidden);
      } else {
        await deps.unsetConfigFieldTracked(PrincipalType.ROLE, BASE_CONFIG_PRINCIPAL_ID, path);
      }
      await settle(req, {
        action_type: 'DELETE',
        module: AUDIT_MODULE,
        target_type: 'file_extension',
        target_name: extension,
        description: `刪除上傳副檔名：.${extension}`,
      });
      res.json(await readList(tenantId));
    } catch (error) {
      fail(res, error, 'Failed to delete the file extension');
    }
  }

  return { list, save, remove };
}
