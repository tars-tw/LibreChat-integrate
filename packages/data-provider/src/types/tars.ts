import type {
  TTarsToolSwitch,
  TTarsDatabaseType,
  TTarsFileProtocol,
  TTarsMcpFileFieldMode,
  TTarsPluginFunctionState,
} from '../tars';
import type { SkillsScope, TReasoningOverride } from '../schemas';
import type { TTarsDesignerCard } from '../designer';
import type { TEphemeralAgent } from '../types';
import type { TFile } from './files';

/**
 * A pwc_tars specialized brain ("專用腦") as surfaced to the LibreChat client.
 * Mirrors the backend `TarsDomain` (pwc_tars `SysDomain.to_dict()`):
 * `role_ids` / `knowledge_base_ids` are comma-separated id strings and
 * `domain_functions` is a JSON string of capability toggles.
 */
export type TTarsDomain = {
  id: number;
  name: string;
  description: string | null;
  role_ids: string | null;
  knowledge_base_ids: string | null;
  domain_functions: string | null;
  prompt_instruction: string | null;
  iframe_url: string | null;
  status: boolean;
  created_by?: string | null;
  updated_by?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  url?: string;
};

export type TTarsDomainsResponse = {
  domains: TTarsDomain[];
};

/** A pwc_tars role, for the domain editor's role multi-select. */
export type TTarsRole = {
  id: number;
  name: string;
  domain_ids?: string | null;
};

/** A pwc_tars knowledge base. `*_count` stats are present on the admin listing. */
export type TTarsKnowledgeBase = {
  id: string;
  name: string;
  description: string | null;
  data_source_type?: string | null;
  embedding_model?: string | null;
  rerank_model?: string | null;
  llm_model?: string | null;
  max_retrieve_count?: number | null;
  status?: boolean;
  created_by?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  document_count?: number;
  website_count?: number;
  api_count?: number;
  fs_count?: number;
  total_chunk_count?: number;
  total_token_count?: number;
  has_sql_database?: boolean;
  /**
   * The management list: who sees the KB in 知識庫清單 and manages its files. With both
   * empty only admins do. Using it in chat is a separate list (`km_permission`).
   */
  allowed_user_ids?: string[];
  allowed_user_group_ids?: string[];
  /** Size of the chat list (`km_permission`), disabled principals included. */
  chat_user_count?: number;
  chat_user_group_count?: number;
  /**
   * The knowledge base's own download setting (`km_download_setting`); `inherit` when it has
   * none. Its list size counts disabled principals too.
   */
  download_mode?: TTarsDownloadMode;
  download_user_count?: number;
  download_user_group_count?: number;
};

/** A person the knowledge-base access picker offers. */
export type TTarsKnowledgeBaseUser = {
  id: string;
  username: string | null;
  display_name: string | null;
};

/** A group the knowledge-base access picker offers. */
export type TTarsKnowledgeBaseGroup = {
  id: string;
  name: string;
};

export type TTarsDomainPrepareData = {
  sys_domains: TTarsDomain[];
  knowledge_bases: TTarsKnowledgeBase[];
  roles: TTarsRole[];
};

/**
 * A pwc_tars plugin tool (`tars_tool_sdk`) found in the plugin folders, as
 * `GET /api/domain_settings/plugin_tools` reports it. `ok: false` entries failed
 * the conformance check and carry the reasons in `problems`.
 */
export type TTarsPluginTool = {
  name: string;
  function_key: string;
  display_name: string;
  description: string;
  version: string;
  requires: string[];
  source: string;
  ok: boolean;
  problems: string[];
};

export type TTarsPluginToolsResponse = {
  plugin_tools: TTarsPluginTool[];
  plugin_dirs: string[];
  errors: string[];
};

/** Create/update payload for a specialized brain. */
export type TTarsDomainInput = {
  name: string;
  description?: string;
  role_ids?: string;
  knowledge_base_ids?: string;
  domain_functions?: string;
  /**
   * Plugin switches keyed by plugin name. Merged server-side into the stored
   * `domain_functions` block so the built-in feature keys pwc_tars manages are
   * preserved; ignored when `domain_functions` is sent explicitly.
   */
  plugin_functions?: Record<string, TTarsPluginFunctionState>;
  prompt_instruction?: string;
  iframe_url?: string;
  status?: number | boolean;
};

export type TTarsKnowledgeBasesResponse = {
  knowledgeBases: TTarsKnowledgeBase[];
  users: TTarsKnowledgeBaseUser[];
  userGroups: TTarsKnowledgeBaseGroup[];
};

/** One selectable model on the knowledge-base binding form. */
export type TTarsBindableModel = {
  id: string;
  name: string;
  note?: string;
};

/**
 * The models a knowledge base may bind to, with what it currently uses.
 * Narrower than the raw model lists: pwc_tars drops LLMs whose API key is
 * invalid or that its health checker cannot reach.
 */
export type TTarsKnowledgeBaseModelBindings = {
  embedding: { selected_id: string | null; options: TTarsBindableModel[] };
  rerank: { selected_id: string | null; options: TTarsBindableModel[] };
  llm: { selected_id: string | null; options: TTarsBindableModel[] };
};

/** Only rerank and LLM are rebindable — the stored vectors fix the embedding. */
export type TTarsKnowledgeBaseModelUpdate = {
  rerankModelId?: string;
  llmModelId?: string;
};

export type TTarsModelOption = {
  id: string;
  name: string;
};

export type TTarsModelOptions = {
  llm: TTarsModelOption[];
  embedding: TTarsModelOption[];
  rerank: TTarsModelOption[];
};

/** pwc_tars model_profile whitelist; `models: null` means no restriction. */
export type TTarsModelsResponse = {
  models: string[] | null;
  /** Model name → the display name an admin gave it; a model without one is left out. */
  labels?: Record<string, string>;
  /** The model new chats and agents start on; absent while none is set or it cannot be used. */
  defaultModel?: string;
};

/** Tells an open page that the gateway's models changed, without sending them. */
export type TTarsModelsVersionResponse = {
  /** Null while the gateway cannot be read, which says nothing about a change. */
  version: string | null;
  /** When to ask again; `0` never. */
  refreshMs: number;
};

/** A pwc_tars `model_profile` row on the model admin page (模型管理). */
export type TTarsModelProfile = {
  id: string;
  name: string;
  /** Shown in place of `name` on screen only; absent on a pwc_tars without the column. */
  display_name?: string | null;
  version: string | null;
  type: string | null;
  /** Plain text, or a JSON object keyed by locale (`{"zh-TW": …, "en-US": …}`). */
  description: string | null;
  /** 1 = enabled, 0 = disabled. */
  status: number;
  /** The model a new chat or agent starts on, at most one; absent on a pwc_tars without the column. */
  is_default?: boolean;
  /** JSON object text; null or '' means "no settings". */
  config: string | null;
  endpoint: string | null;
  api_version: string | null;
  created_by?: string | null;
  created_at?: string | null;
  updated_by?: string | null;
  updated_at?: string | null;
};

export type TTarsModelProfilesResponse = {
  profiles: TTarsModelProfile[];
};

/** A LiteLLM model pwc_tars does not list, and why. */
export type TTarsLiteLLMMirrorIssue = {
  model: string;
  id: string | null;
  reason: string;
};

/** One copy of LiteLLM's model list into pwc_tars's model rows, or a preview of the next one. */
export type TTarsLiteLLMMirrorResult = {
  /** Models LiteLLM listed. */
  models: number;
  created: string[];
  updated: string[];
  removed: string[];
  issues: TTarsLiteLLMMirrorIssue[];
  errors: string[];
};

/**
 * While `managed`, models are added, changed and removed in LiteLLM's Admin UI
 * (`adminUrl`, from librechat.yaml `tars.litellm.adminUrl`), and 模型管理 only
 * assigns who may use them.
 */
export type TTarsLiteLLMMirror = {
  managed: boolean;
  applied: boolean;
  result: TTarsLiteLLMMirrorResult | null;
  adminUrl: string | null;
};

/** Who a pwc_tars permission grant (`sys_mcp_permission`, `sys_model_permission`) is assigned to. */
export type TTarsPrincipalType = 'user' | 'group';

/** A user or group as the permission admin lists it. */
export type TTarsPrincipalInfo = {
  principal_type: TTarsPrincipalType;
  principal_id: string;
  name: string;
  email?: string | null;
  /** A disabled user/group keeps its rows but they grant nothing; it can only be removed. */
  is_active: boolean;
};

/**
 * Who one model is open to: everyone, or the listed users and groups (disabled ones
 * included). A model missing from the overview is open to nobody but administrators.
 */
export type TTarsModelPermission = {
  model_profile_id: string;
  everyone: boolean;
  principals: TTarsPrincipalInfo[];
};

export type TTarsModelPermissionsResponse = { permissions: TTarsModelPermission[] };

export type TTarsModelAssigneesResponse = { everyone: boolean; principals: TTarsPrincipalInfo[] };

/**
 * Full overwrite of one model's assignees; other models are untouched. A disabled
 * principal can only stay or be left out, and an empty list opens the model to everyone.
 */
export type TTarsModelPermissionSavePayload = {
  principals: Array<Pick<TTarsPrincipalInfo, 'principal_type' | 'principal_id'>>;
};

/**
 * Full overwrite of who one model is open to. With `everyone` the listed principals are
 * kept but change nothing; without it an empty list closes the model to everyone.
 */
export type TTarsModelAccessSavePayload = TTarsModelPermissionSavePayload & { everyone: boolean };

export type TTarsModelPermissionSaveResult = {
  model_profile_id: string;
  everyone?: boolean;
  user_count: number;
  group_count: number;
};

/** A knowledge base the user may use in chat, as the agent builder's pickers offer it. */
export type TTarsChatKnowledgeBase = {
  id: string;
  name: string;
  description?: string | null;
  /** Only these are offered to 資料庫查詢 / 產生圖表 / 產生檔案. */
  has_sql_database?: boolean;
};

export type TTarsChatKnowledgeBasesResponse = { knowledgeBases: TTarsChatKnowledgeBase[] };

/**
 * The composer's 知識庫檢索 chip on a saved agent's chat (`ephemeralAgent.tars_rag_selection`):
 * the agent's 知識庫檢索 picks the user kept on for this chat. Absent, the agent searches
 * every pick. It only narrows, never turns the search off, and only for the agent it names.
 */
export type TTarsRagSelection = {
  agent_id: string;
  knowledge_base_ids: string[];
};

/**
 * Who may use one knowledge base in chat (`km_permission`), disabled principals included.
 * An empty list means nobody yet, admins included.
 */
export type TTarsKnowledgeBaseChatAssigneesResponse = TTarsModelAssigneesResponse;

/** Full overwrite of one knowledge base's chat list; other knowledge bases are untouched. */
export type TTarsKnowledgeBaseChatSavePayload = TTarsModelPermissionSavePayload;

export type TTarsKnowledgeBaseChatSaveResult = {
  knowledge_base_id: string;
  user_count: number;
  group_count: number;
};

/**
 * Where a download setting sits (`km_download_setting.target_type`). A cited file follows the
 * first one that has a setting: its own, then its document group's, then its knowledge base's,
 * then the agent's 參考資料下載 switch (no agent: no download).
 */
export type TTarsDownloadTargetType = 'knowledge_base' | 'file_system_association' | 'document';

/**
 * - `inherit`: no setting, the level above decides
 * - `all`: everyone who may use the knowledge base in chat (通用腦: every active user for the
 *   general knowledge base)
 * - `specific`: only the listed users and members of the listed enabled groups
 * - `deny`: nobody
 */
export type TTarsDownloadMode = 'inherit' | 'all' | 'specific' | 'deny';

/** One stored download setting; anything not listed follows the level above. */
export type TTarsDownloadSetting = {
  target_type: TTarsDownloadTargetType;
  target_id: string;
  mode: Exclude<TTarsDownloadMode, 'inherit'>;
  /** Only for `specific`; disabled principals included, which can only be removed. */
  principals: TTarsPrincipalInfo[];
  updated_at: string;
  updated_by: string | null;
};

export type TTarsDownloadSettingsResponse = { settings: TTarsDownloadSetting[] };

/**
 * Sets one or several targets of the same type at once. The knowledge-base level needs no
 * ids; `specific` needs at least one principal, and a disabled one can only stay.
 */
export type TTarsDownloadSavePayload = {
  targetType: TTarsDownloadTargetType;
  targetIds?: string[];
  mode: TTarsDownloadMode;
  principals?: Array<Pick<TTarsPrincipalInfo, 'principal_type' | 'principal_id'>>;
};

/** `POST /api/tars/kb-files/access`: which of an answer's cited-file links the user may download now. */
export type TTarsSourceAccessResponse = {
  allowed: string[];
};

export type TTarsDownloadSaveResult = {
  knowledge_base_id: string;
  target_type: TTarsDownloadTargetType;
  target_ids: string[];
  mode: TTarsDownloadMode;
  user_count: number;
  group_count: number;
};

/** A data classification label; a lower `order` ranks higher and reads everything below it. */
export type TTarsDataSecurityLevel = {
  id: string;
  name: string;
  description: string | null;
  order: number;
};

/**
 * One label's assignees in a knowledge base, disabled ones included. Every label is
 * always listed, so this also feeds the level dropdowns.
 */
export type TTarsDataSecurityAssignment = TTarsDataSecurityLevel & {
  principals: TTarsPrincipalInfo[];
};

export type TTarsDataSecurityAssignmentsResponse = {
  assignments: TTarsDataSecurityAssignment[];
};

/** Full overwrite of one label's assignees; other labels and knowledge bases are untouched. */
export type TTarsDataSecurityAssignmentSavePayload = TTarsModelPermissionSavePayload;

export type TTarsDataSecurityAssignmentSaveResult = {
  knowledge_base_id: string;
  data_security_level_id: string;
  user_count: number;
  group_count: number;
};

/**
 * Sets the level of any mix of a knowledge base's datasets; `null` clears it. A
 * document group's level overwrites every file in the group.
 */
export type TTarsDatasetLevelInput = {
  dataSecurityLevelId: string | null;
  documentIds?: string[];
  websiteIds?: string[];
  fileSystemAssociationIds?: string[];
};

export type TTarsDatasetLevelResult = {
  knowledge_base_id: string;
  data_security_level_id: string | null;
  document_count: number;
  website_count: number;
  file_system_count: number;
  inherited_document_count: number;
};

export type TTarsKnowledgeBaseInput = {
  name: string;
  description?: string;
  data_source_type?: string;
  embedding_model?: string;
  collection_binding_name?: string;
};

export type TTarsKnowledgeBaseUpdate = {
  name?: string;
  description?: string;
  domain_ids?: string;
  new_max_retrieve_count?: number;
  /**
   * pwc_tars only touches these when the key is present, so omitting a list
   * leaves the stored permissions alone rather than clearing them.
   */
  allowed_user_ids?: string[];
  allowed_user_group_ids?: string[];
};

/** A website dataset bound to a knowledge base. */
export type TTarsDatasetWebsite = {
  id: string;
  name: string | null;
  description: string | null;
  url: string | null;
  status: number | null;
  size: number | null;
  word_count: number | null;
  tokens: number | null;
  /** Characters per chunk; `null` on a site stored without a setting. */
  chunk_size: number | null;
  /** Characters shared by neighbouring chunks; `null` on sites imported before
   *  pwc_tars stored it, which were all split without overlap. */
  chunk_overlap?: number | null;
  tags: string | null;
  website_metatype: string | null;
  llm_model?: string | null;
  /** `null` leaves the website open to everyone who can reach the knowledge base. */
  data_security_level_id?: string | null;
  created_by: string | null;
  created_at: string | null;
  updated_by: string | null;
  updated_at: string | null;
};

/**
 * A data-source list (應用資料庫, 文檔群組, 外部網站) as a viewer who is not an admin
 * receives it: the rows granted to a knowledge base they manage or created by them,
 * each row's grants narrowed to the knowledge bases they manage. `hidden_km_count`
 * counts the grants withheld; such a row cannot be deleted by them, and an edit keeps
 * those grants. Absent for an admin.
 */
export type TTarsScopedSource = {
  hidden_km_count?: number;
};

/**
 * A database connection. Every credential is stripped server-side — pwc_tars
 * serialises the whole row, password included, and none of it reaches here.
 */
export type TTarsDatasetDatabase = TTarsScopedSource & {
  id: string;
  name: string;
  description: string | null;
  db_type: string | null;
  host: string | null;
  port: number | null;
  database_name: string | null;
  schema: string | null;
  service_name: string | null;
  sid: string | null;
  status: number | null;
  allowed_km_ids: string[];
  llm_model?: string | null;
  created_by?: string | null;
  created_at: string | null;
  updated_at: string | null;
};

/**
 * How an Oracle connection names its database: a Service Name (current Oracle
 * releases) or a SID (older servers such as 11g). pwc_tars stores the chosen
 * one in `service_name` or `sid` and connects by it.
 */
export type TTarsOracleConnectionType = 'service_name' | 'sid';

/** Payload the application-database form submits. */
export type TTarsDatabaseInput = {
  name: string;
  description?: string;
  dbType: TTarsDatabaseType;
  host?: string;
  port?: number;
  /** For Oracle this is the Service Name or SID; pwc_tars also keeps it in `database_name`. */
  databaseName?: string;
  /** Oracle only: which of the two `databaseName` is. Defaults to a Service Name. */
  oracleConnectionType?: TTarsOracleConnectionType;
  username?: string;
  /** Blank on edit means "keep the stored password" — the browser never has it. */
  password?: string;
  enabled?: boolean;
  allowedKmIds?: string[];
};

export type TTarsDatabasesResponse = {
  databases: TTarsDatasetDatabase[];
  /** The knowledge bases the viewer may grant; absent for an admin, who may grant any. */
  knowledgeBaseScope?: string[];
};

/** What a connection test found on the far side. */
export type TTarsDatabaseConnectionTest = {
  tables: string[];
  views: string[];
};

/**
 * The update dates a document group takes new files from: `YYYY-MM-DD` in Taiwan
 * time, both days included. A blank side is open-ended.
 */
export type TTarsFileModifiedRange = {
  modifiedFrom?: string;
  modifiedTo?: string;
};

/** Which of a document group's files to list: one folder's, inside some update dates. */
export type TTarsFileListingFilter = TTarsFileModifiedRange & { folder?: string };

/** A document-group link between a knowledge base and a file server. */
export type TTarsDatasetFileSystemLink = {
  id: string;
  knowledge_base_id: string;
  dataset_file_system_id: string;
  name: string | null;
  status: number | null;
  llm_model: string | null;
  schedule_id: string | null;
  is_sync_all: boolean | null;
  is_upload_only: boolean | null;
  /** An import is still bringing files in from the source. Older pwc_tars versions leave it out. */
  is_importing?: boolean;
  /**
   * The directory this knowledge base bound when it imported the group, which
   * scheduled syncs stay inside. `null` binds the file server's whole path.
   */
  directory_path: string | null;
  /** Chunking chosen at import, which syncs apply to files they find new. `null` predates the setting. */
  chunk_size: number | null;
  overlap_size: number | null;
  /** The update dates (`YYYY-MM-DD`) new files must fall in; files already there stay whatever it says. */
  file_modified_from?: string | null;
  file_modified_to?: string | null;
  /** Files new to the group inherit it; files already there keep their own. */
  data_security_level_id?: string | null;
  created_by: string | null;
  created_at: string | null;
  updated_at: string | null;
};

/** A file server a document group can be imported from, without its password. */
export type TTarsFileSystemSource = TTarsScopedSource & {
  id: string;
  name: string;
  description: string | null;
  mount_type: string | null;
  host: string | null;
  port: number | null;
  path: string | null;
  host_name: string | null;
  status: number | null;
  allowed_km_ids: string[];
  /**
   * Only filled when listed for one knowledge base: the directory that base
   * bound, or `null` when it binds the whole path or has not imported the group.
   */
  directory_path?: string | null;
  created_by: string | null;
  created_at: string | null;
  updated_at: string | null;
};

export type TTarsFileSystemInput = {
  name: string;
  description?: string;
  protocol: TTarsFileProtocol;
  host: string;
  port?: number;
  /** For SMB the first segment is the share name, e.g. `public/reports`. */
  path?: string;
  /** NetBIOS name, SMB only. */
  hostName?: string;
  account?: string;
  /** Blank on edit means "keep the stored password" — the browser never has it. */
  password?: string;
  allowedKmIds?: string[];
};

/** A row of the 外部網站 master list, with the knowledge base it was imported into. */
/** The name behind a pwc_tars account id, for records that keep only the id. */
export type TTarsAccountName = Pick<TTarsUser, 'username' | 'display_name'>;

/** The account behind a website's `created_by` / `updated_by` id. */
export type TTarsWebsiteAuthor = TTarsAccountName;

export type TTarsWebsiteSource = TTarsDatasetWebsite &
  TTarsScopedSource & {
    knowledge_base_ids: string[];
    knowledge_base_names: string[];
    /** `null` when the id names no account (a system writer, a deleted account) or
     *  pwc_tars' account list could not be read. */
    created_by_user?: TTarsWebsiteAuthor | null;
    updated_by_user?: TTarsWebsiteAuthor | null;
  };

export type TTarsWebsitesResponse = {
  websites: TTarsWebsiteSource[];
  /** The enabled knowledge bases a website may be imported into, narrowed to the ones a viewer who is not an admin manages. */
  knowledgeBases: { id: string; name: string }[];
};

export type TTarsWebsiteSourceInput = {
  knowledgeBaseId?: string;
  name: string;
  url: string;
  description?: string;
  enabled?: boolean;
  /** Left out, pwc_tars uses the site's stored setting, then its default. */
  chunkSize?: number;
  chunkOverlap?: number;
};

export type TTarsWebsiteSourceUpdate = {
  name: string;
  description?: string;
  /** The complete bound set; pwc_tars unbinds every base left out. */
  knowledgeBaseIds: string[];
};

export type TTarsFileSystemsResponse = {
  fileSystems: TTarsFileSystemSource[];
  /** The knowledge bases the viewer may grant; absent for an admin, who may grant any. */
  knowledgeBaseScope?: string[];
};

export type TTarsFileSystemTestInput = TTarsFileSystemInput & {
  /** An edit form's group, whose stored credentials fill in blank ones. */
  fileSystemId?: string;
  /** NFS only: list the server's exports instead of walking `path`. */
  listExports?: boolean;
  /**
   * Read only the tested folder — its subfolders and the files directly in
   * it — instead of every level beneath, so a share holding tens of thousands
   * of files still answers in seconds.
   */
  oneLevel?: boolean;
};

/** A subdirectory the walk skipped, with pwc_tars' one-line reason. */
export type TTarsUnreadableDir = {
  path: string;
  reason: string;
};

/**
 * What a connection test found. `files` is relative to the tested path except
 * on SFTP, which prefixes it, and on SMB at `/`, which answers with share names.
 */
export type TTarsFileSystemConnectionTest = {
  files: string[];
  /** NFS only; absent when the server would not list its exports. */
  exports?: string[];
  unreadableDirs: TTarsUnreadableDir[];
  /**
   * Set when pwc_tars stopped listing at this many files and the folder holds
   * more: the test only proves the share can be reached, a sync reads them all.
   */
  fileLimit?: number;
  /**
   * One-level tests only: the folder's subfolders (on SMB at `/`, its disk
   * shares) and how many subfolders and importable files it holds in all,
   * since each list stops at `fileLimit`. `files` then holds names only.
   */
  folders?: string[];
  folderCount?: number;
  fileCount?: number;
};

/** System-wide ceilings the upload forms must respect. */
export type TTarsDatasetLimits = {
  max_upload_counts: number;
  max_chunk_size: number;
  max_overlap: number;
};

export type TTarsDatasetStats = {
  document_count: number;
  total_word_count: number;
  total_token_count: number;
  /** API datasets have no tab, so the count is what keeps them visible. */
  api_count: number;
};

/** Everything the knowledge-base detail page reads, in one response. */
export type TTarsKnowledgeBaseDatasets = {
  knowledge_base: TTarsKnowledgeBase | null;
  documents: TTarsDocument[];
  websites: TTarsDatasetWebsite[];
  databases: TTarsDatasetDatabase[];
  file_systems: TTarsDatasetFileSystemLink[];
  available_databases: TTarsDatasetDatabase[];
  limits: TTarsDatasetLimits;
  stats: TTarsDatasetStats;
};

/** One crawled slice of a website dataset. */
export type TTarsWebsiteChunk = {
  id: string;
  website_id: string;
  url: string | null;
  position: number;
  content: string;
  word_count: number | null;
  tokens: number | null;
  keywords: string | null;
  hit_count: number | null;
  enabled: boolean | null;
  status: string | null;
  created_at: string | null;
  updated_at: string | null;
};

export type TTarsWebsiteChunkPage = {
  website: TTarsDatasetWebsite | null;
  chunks: TTarsWebsiteChunk[];
  totalChunks: number;
};

export type TTarsWebsiteImportInput = {
  name: string;
  url: string;
  description?: string;
  enabled?: boolean;
  chunkSize?: number;
  chunkOverlap?: number;
};

/** `bound` are the tables already attached to this knowledge base. */
export type TTarsDatabaseTables = {
  tables: string[];
  views: string[];
  bound: string[];
};

export type TTarsDatabasePrompt = {
  id: string;
  dataset_sql_id: string;
  knowledge_base_id: string;
  tables: string | null;
  llm_table_info: string | null;
  llm_model: string | null;
};

/** One file to import from a document group, by the path its file listing reported. */
export type TTarsFileSystemImportFile = {
  path: string;
  chunkSize?: number;
  overlap?: number;
};

/** The update dates are recorded on the group; editing without them keeps the group's own. */
export type TTarsFileSystemImportInput = TTarsFileModifiedRange & {
  name: string;
  syncAll?: boolean;
  uploadOnly?: boolean;
  /**
   * A list rather than a path-keyed map: the server's request sanitizer drops
   * every object key containing `.`, which is every file name.
   */
  files?: TTarsFileSystemImportFile[];
  /** The group's chunking, recorded on the binding for files later syncs find new. */
  chunkSize?: number;
  overlap?: number;
  /** A folder as the file listing reported it; binds the group to it. Blank binds the whole path. */
  selectedFolder?: string;
  tags?: string;
  existingAssociationId?: string;
  /** The new group's level; ignored in edit mode, where the group keeps its own. */
  dataSecurityLevelId?: string;
};

/** Why a document group's file listing stopped before the end of its folder. */
export type TTarsFileListingStop = 'limit' | 'time';

/**
 * The files of one folder of a document group, for the knowledge-base import.
 * `folder` and every path are written the way pwc_tars writes import paths, so
 * a folder goes back as `selectedFolder` unchanged; `rootFolder` is the group's
 * own path written the same way.
 */
export type TTarsFileSystemFileListing = {
  files: string[];
  /** When each of `files` was last updated (ISO, Taiwan time); `null` where the file server gave none. */
  modifiedTimes: (string | null)[];
  /**
   * The folder holds more than `limit` files, so `files` are only those inside the
   * dates asked for, and dates reaching further need another listing.
   */
  dateFiltered: boolean;
  /** Files left out by the dates asked for, and those with no update time to check. */
  skippedByDate: number;
  skippedUnknownTime: number;
  folder: string;
  rootFolder: string;
  /** The listing stopped early (more than `limit` files, or out of time); `files` is then empty. */
  tooMany: boolean;
  stoppedBy: TTarsFileListingStop | null;
  /** Files counted, past `limit` when there were too many; only those inside the dates asked for. */
  found: number;
  limit: number;
  elapsedSeconds: number;
};

/** One folder of a document group read one level deep, written like `TTarsFileSystemFileListing`. */
export type TTarsFileSystemFolder = {
  folder: string;
  rootFolder: string;
  folders: string[];
  folderCount: number;
  files: string[];
  fileCount: number;
};

/** An import pwc_tars started; with `background` it imports everything after answering. */
export type TTarsFileSystemImportResult = {
  success: boolean;
  background: boolean;
};

/** A manual sync of one document group; without update dates the group keeps its own. */
export type TTarsFileSystemSyncInput = TTarsFileModifiedRange & {
  associationId?: string;
  /** Chunking for the files this sync finds new; files already imported keep their own. */
  chunkSize?: number;
  overlap?: number;
  /**
   * Turns a selected-files group into one that syncs everything: this sync
   * imports every source file, and once it succeeds the group stays that way.
   */
  syncAll?: boolean;
};

/** A file the sync could not bring in, with pwc_tars's reason. */
export type TTarsFileSystemSyncFailure = {
  file: string;
  reason: string;
};

/** What a finished sync did (`refresh_file_server_files`). */
export type TTarsFileSystemSyncResult = {
  /** Files downloaded and handed to processing, new and changed alike. */
  total_updated: number;
  total_failed: number;
  failed_files: TTarsFileSystemSyncFailure[];
  /** Documents removed because their source file is gone. */
  deleted_count: number;
  /** pwc_tars's own sentences about deletions it deferred or could not finish. */
  deletion_notices: string[];
  /** Files this sync added or updated that the knowledge base also holds as an upload. */
  same_name_files: string[];
  /** The group's mode after the sync; `null` from a pwc_tars that predates the switch. */
  is_sync_all: boolean | null;
  /** The group's update dates after the sync; `null` is open-ended. */
  file_modified_from: string | null;
  file_modified_to: string | null;
  /** New files left out by those dates, and those with no update time to check. */
  skipped_by_date: number;
  skipped_unknown_time: number;
  /** `warning` when something was deferred, failed, or the switch could not be saved. */
  status: 'success' | 'warning';
};

export type TTarsDatasetBatchDelete = {
  documentIds?: string[];
  websiteIds?: string[];
  databaseIds?: string[];
  /** Document groups to unlink, by `dataset_file_system_id`; their documents go with them. */
  fileSystemAssociationIds?: string[];
};

/** The dataset kinds pwc_tars can schedule. */
export type TTarsScheduleDatasetType = 'website' | 'file_system' | 'api';

/**
 * One recurring dataset refresh.
 *
 * `last_status` is the one to read — `status` is an unused integer flag, and
 * pwc_tars rewrites `last_status` to `stopped` in the response once `end_time`
 * has passed, so it does not always match what is stored.
 */
export type TTarsSchedule = {
  id: string;
  dataset_id: string;
  dataset_type: string;
  dataset_name: string;
  knowledge_base_id: string;
  knowledge_base_name: string;
  frequency: number;
  frequency_unit: string;
  start_time: string | null;
  end_time: string | null;
  last_execute_time: string | null;
  next_execute_time: string | null;
  execution_duration: number | null;
  execution_type: string | null;
  execution_count: number;
  retry_count: number;
  max_retry_count: number;
  last_status: string | null;
  /** The last run's outcome as stored, before an expired end time rewrites `last_status` to `stopped`. */
  result_status?: string | null;
  description: string | null;
  message: string | null;
  /** Only meaningful for `file_system` schedules; it lives on the group link. */
  is_sync_all: boolean;
  dataset_file_system_to_knowledge_base_id?: string | null;
  association_id?: string | null;
  directory_path?: string | null;
  created_by: string | null;
  /** `null` once the creator's account was deleted; absent from an older pwc_tars. */
  created_by_name?: string | null;
  created_at: string | null;
  updated_at: string | null;
};

export type TTarsScheduleLimitParams = {
  knowledgeBaseId: string;
  datasetType: string;
  datasetId: string;
  associationId?: string | null;
};

export type TTarsScheduleLimit = { file_count: number; min_minutes: number };

export type TTarsScheduleInput = {
  datasetId: string;
  datasetType: TTarsScheduleDatasetType;
  associationId?: string;
  knowledgeBaseId: string;
  frequency: number;
  frequencyUnit: string;
  /** `YYYY-MM-DDTHH:MM`, as a `datetime-local` input produces. */
  startTime: string;
  endTime?: string;
};

export type TTarsScheduleUpdate = {
  frequency: number;
  frequencyUnit: string;
  startTime: string;
  endTime?: string;
};

/**
 * Why pwc_tars gave up on a document that raised no parse error of its own:
 * it ran past sys_config `DOCUMENT_PROCESSING_TIMEOUT_MINUTES`, or the process
 * handling it ended part way through.
 */
export type TTarsDocumentFailureReason = 'processing_timeout' | 'processing_interrupted';

/** The parts of a document's `file_metadata` the admin pages read. */
export type TTarsDocumentMetadata = {
  /** A `TTarsDocumentFailureReason`, or another value an older pwc_tars wrote. */
  failure_reason?: string | null;
  failure_detail?: { timeout_minutes?: number | null; stalled_since?: string | null } | null;
};

/** A document inside a knowledge base (pwc_tars `Document.to_dict()`). */
export type TTarsDocument = {
  id: string;
  filename: string;
  knowledge_base_ids?: string | null;
  /** Set when the document came in through a document group. */
  dataset_file_system_id?: string | null;
  dataset_file_system_to_knowledge_base_id?: string | null;
  size?: number | null;
  extension?: string | null;
  mime_type?: string | null;
  status: number;
  hash?: string | null;
  word_count?: number | null;
  tokens?: number | null;
  tags?: string | null;
  file_path?: string | null;
  /** Parser output plus, on a failed document, why it stopped (`failure_reason`). */
  file_metadata?: TTarsDocumentMetadata | null;
  chunk_size?: number | null;
  overlap_size?: number | null;
  file_source?: string | null;
  llm_model?: string | null;
  /** `null` leaves the document open to everyone who can reach the knowledge base. */
  data_security_level_id?: string | null;
  created_by?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type TTarsDocumentsResponse = {
  documents: TTarsDocument[];
};

/** A chunk of a document (pwc_tars `ChunkFile.to_dict()`). */
export type TTarsChunk = {
  id: string;
  document_id: string;
  filename?: string | null;
  position: number;
  content: string;
  word_count?: number | null;
  tokens?: number | null;
  hit_count?: number | null;
  enabled?: boolean;
  status?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type TTarsChunksResponse = {
  chunks: TTarsChunk[];
};

/** Per-file chunk override keyed by filename, matching pwc_tars `file_settings`. */
export type TTarsFileSetting = {
  chunkSize?: number;
  overlap?: number;
};

export type TTarsDocumentReprocess = {
  chunkSize?: number;
  overlap?: number;
};

/** One document `retry_stuck_documents` looked at, and what it did with it. */
export type TTarsStuckDocumentResult = {
  document_id: string;
  filename: string;
  status: 'processing' | 'already_processing' | 'failed';
  error?: string;
};

export type TTarsRetryStuckDocumentsResult = {
  message: string;
  results: TTarsStuckDocumentResult[];
};

/** Which pwc_tars table a "我的提示" lives in — its visibility tier. */
export type TTarsPromptScope = 'personal' | 'domain' | 'knowledge_base' | 'agent';

/**
 * A pwc_tars "我的提示" as surfaced to the client. Mirrors the backend
 * `TarsPrompt` (pwc_tars `Prompt.to_dict()`). `knowledge_base_name` is present
 * only on knowledge-base prompts; `scope` is tagged by the chat aggregator.
 */
export type TTarsPrompt = {
  id: string;
  name: string;
  description: string | null;
  category: string | null;
  content: string;
  /** Quick `/command`; absent from a pwc_tars that predates the column */
  command?: string | null;
  status: number;
  created_by: string;
  created_at: string;
  updated_by?: string | null;
  updated_at?: string | null;
  knowledge_base_name?: string | null;
  /** Set on a saved agent's own prompts (`prompt_to_agent`); the chat list adds its name. */
  agent_id?: string | null;
  agent_name?: string | null;
  scope?: TTarsPromptScope;
};

/** A specialized brain's knowledge base, for the create form's scope picker. */
export type TTarsPromptKnowledgeBase = {
  id: string;
  name: string;
};

export type TTarsPromptsResponse = {
  prompts: TTarsPrompt[];
  knowledgeBases: TTarsPromptKnowledgeBase[];
};

/**
 * Create/update payload for a "我的提示". An empty `command` clears it; leaving
 * it out keeps the stored one.
 */
export type TTarsPromptInput = {
  name: string;
  content: string;
  category: string;
  description?: string;
  command?: string;
  status?: number;
  domain_id?: string | number;
  knowledge_base_id?: string;
  /** A saved agent's prompt; sent to that agent's routes, which check the caller may edit it. */
  agent_id?: string;
};

/**
 * Moves one tier's prompts from `old_category` to `new_category`: a rename, or
 * (into an existing category) how a category is deleted. The scope ids pick the
 * tier as on create; neither means the user's personal prompts.
 */
export type TTarsPromptCategoryRenameInput = {
  old_category: string;
  new_category: string;
  domain_id?: string | number;
  knowledge_base_id?: string;
  agent_id?: string;
};

export type TTarsPromptCategoryRenameResponse = {
  updated_count: number;
};

/** A pwc_tars system parameter (系統參數設定). Mirrors `SysConfig.to_dict()`. */
export type TTarsSysConfig = {
  id: number;
  category: string | null;
  key: string;
  value: string | null;
  type: string;
  description: string | null;
  status: string;
  is_displayed: boolean;
  created_by: string;
  created_name: string;
  updated_by: string | null;
  updated_name: string | null;
  created_at: string;
  updated_at: string | null;
};

export type TTarsSysConfigsResponse = {
  sysConfigs: TTarsSysConfig[];
};

/** Update payload; key/category are immutable in the UI. */
export type TTarsSysConfigUpdate = {
  key: string;
  value?: string;
  description?: string;
  status?: 'active' | 'inactive';
};

/** A pwc_tars MCP tool row (`McpTool.to_dict()`); `input_schema` is JSON Schema. */
export type TTarsMcpTool = {
  id: string;
  mcp_server_id?: string;
  name: string;
  description?: string | null;
  input_schema?: Record<string, unknown> | null;
  is_enabled?: boolean;
  /** The text fields of an `external` server's tool, for an admin to say which take a file. */
  file_fields?: TTarsMcpFileField[];
};

/**
 * Why an OIDC server's tool list reads as it does: `not_connected` the connection lists nothing
 * (not signed in, or it cannot be reached), `none_opened` an admin has opened none of them,
 * `timeout` the server did not answer in time, `error` the list could not be read.
 */
export type TTarsMcpDirectToolsStatus =
  | 'ok'
  | 'not_connected'
  | 'none_opened'
  | 'timeout'
  | 'error';

/** A string field of an external server's tool, and whether a call may put an attachment in it. */
export type TTarsMcpFileField = {
  /** Nested names joined with dots; lists are skipped (`attachments.content`). */
  path: string;
  description?: string;
  /** What the admin set; `auto` goes by the tool's own definition. */
  mode: TTarsMcpFileFieldMode | 'auto';
  /** Whether the field takes a file as things stand. */
  takes_file: boolean;
};

/**
 * Changes to one tool's file fields; those left out keep what they have. A list rather than an
 * object keyed by path, because the server drops request keys that hold a dot.
 */
export type TTarsMcpFileFieldsUpdate = {
  tool_name: string;
  fields: Pick<TTarsMcpFileField, 'path' | 'mode'>[];
};

/** One tool of an OIDC server, read off the admin's own connection and opened for everyone. */
export type TTarsMcpDirectTool = {
  name: string;
  description?: string | null;
  is_enabled: boolean;
  file_fields?: TTarsMcpFileField[];
};

export type TTarsMcpDirectToolsResponse = {
  tools: TTarsMcpDirectTool[];
  tools_status: TTarsMcpDirectToolsStatus;
};

/** Admin view of a pwc_tars MCP server (`McpServer.to_dict()` + injected fields). */
export type TTarsMcpServer = {
  id: string;
  name: string;
  code?: string | null;
  description?: string | null;
  type: 'openapi' | 'custom_api' | 'external' | 'builtin';
  is_enabled: boolean;
  priority?: number | null;
  tags?: string[] | null;
  connection_config?: Record<string, unknown> | null;
  tool_config?: Record<string, unknown> | null;
  created_at?: string | null;
  updated_at?: string | null;
  tool_count?: number;
  requires_user_credentials?: boolean;
  tools?: TTarsMcpTool[];
};

export type TTarsMcpServersResponse = { servers: TTarsMcpServer[] };

/** Create/update payload for a pwc_tars MCP server managed from LibreChat. */
export type TTarsMcpServerInput = {
  name: string;
  code?: string;
  description?: string;
  type: 'openapi' | 'custom_api' | 'external';
  is_enabled?: boolean;
  priority?: number;
  tags?: string[];
  connection_config: Record<string, unknown>;
  tool_config?: Record<string, unknown>;
  env_vars?: Record<string, string>;
};

/** Per-tool update payload (admin enable/disable or description/schema override). */
export type TTarsMcpToolUpdate = {
  is_enabled?: boolean;
  description?: string;
  input_schema?: Record<string, unknown>;
};

/** Who a `sys_mcp_permission` grant is assigned to. */
export type TTarsMcpPrincipalType = TTarsPrincipalType;

/** A user or group as the MCP permission admin lists it. */
export type TTarsMcpPrincipalInfo = TTarsPrincipalInfo;

/** One user or group holding MCP grants (admin overview — disabled ones included). */
export type TTarsMcpPermissionPrincipal = TTarsMcpPrincipalInfo & {
  mcp_server_ids: string[];
  server_count: number;
};

/** One user or group assigned a server, with its tool scope (server-centric admin view). */
export type TTarsMcpServerPermission = TTarsMcpPrincipalInfo & {
  /** `[]` = the whole server. */
  mcp_tool_ids: string[];
  is_enabled: boolean;
};

export type TTarsMcpServerPermissionsResponse = { permissions: TTarsMcpServerPermission[] };

/**
 * Full overwrite of one server's assignees: listed principals are upserted, every other
 * principal loses this server, and their other servers are untouched. A disabled
 * principal can only stay as it is (its tool scope is ignored) or be left out.
 */
export type TTarsMcpServerPermissionSavePayload = {
  mcp_server_id: string;
  principals: Array<{
    principal_type: TTarsMcpPrincipalType;
    principal_id: string;
    mcp_tool_ids: string[];
  }>;
};

export type TTarsMcpServerPermissionSaveResult = {
  mcp_server_id: string;
  user_count: number;
  group_count: number;
};

/** One `sys_mcp_permission` row: one user or one group × one server. */
export type TTarsMcpPermission = {
  id: string;
  user_id?: string | null;
  user_group_id?: string | null;
  mcp_server_id: string;
  /** `[]` = the whole server. */
  mcp_tool_ids: string[];
  is_enabled: boolean;
  config?: Record<string, unknown> | null;
  created_at?: string | null;
  updated_at?: string | null;
  created_by?: string | null;
  updated_by?: string | null;
};

export type TTarsMcpPermissionPrincipalsResponse = { principals: TTarsMcpPermissionPrincipal[] };

export type TTarsMcpPermissionsResponse = { permissions: TTarsMcpPermission[] };

/**
 * Full overwrite for every listed user and group: listed servers are upserted
 * (`mcp_tool_ids: []` = whole server), any other server they held is removed.
 */
export type TTarsMcpPermissionSavePayload = {
  user_ids: string[];
  user_group_ids: string[];
  servers: Array<{ mcp_server_id: string; mcp_tool_ids: string[] }>;
};

export type TTarsMcpPermissionSaveResult = {
  user_ids: string[];
  user_group_ids: string[];
  server_count: number;
};

/** One `mcp_logs` audit row. */
export type TTarsMcpLog = {
  id: string;
  sys_user_id: string;
  sys_domain_id?: number | null;
  conversation_id?: string | null;
  message_id?: string | null;
  trace_id?: string | null;
  mcp_server_id: string;
  tool_name: string;
  input_params?: Record<string, unknown> | null;
  output_result?: unknown;
  error_message?: string | null;
  status: string;
  start_time?: string | null;
  end_time?: string | null;
  duration_ms?: number | null;
  tokens_used?: number | null;
  created_at?: string | null;
  /** The account behind `sys_user_id`; `null` when it names none (`anonymous`, a deleted
   *  account) or pwc_tars' account list could not be read. */
  user?: TTarsAccountName | null;
};

export type TTarsMcpLogsResponse = { logs: TTarsMcpLog[] };

/** An OpenAPI tool pwc_tars withheld on sync because a fixed value names a field the spec no longer has. */
export type TTarsMcpBlockedTool = {
  name: string;
  missing_fields: string[];
};

/** pwc_tars `POST /api/mcp/servers/<id>/sync` data; the `_count` keys are what it sends. */
export type TTarsMcpSyncResult = {
  synced_count?: number;
  created_count?: number;
  updated_count?: number;
  deleted_count?: number;
  blocked_tools?: TTarsMcpBlockedTool[];
  synced?: number;
  created?: number;
  updated?: number;
  deleted?: number;
};

/**
 * A `{{TARS_*}}` variable a tool field's fixed value may bind (pwc_tars
 * `GET /api/mcp/system-variables`), with what it resolves to for the caller —
 * null when that account has no such value (e.g. no email).
 */
export type TTarsMcpSystemVariable = {
  name: string;
  value: string | null;
};

export type TTarsMcpSystemVariablesResponse = { variables: TTarsMcpSystemVariable[] };

/** Result of a batch server delete — some ids may be skipped or not found. */
export type TTarsMcpBatchDeleteResult = {
  deleted: { id: string; name: string }[];
  skipped: { id: string; name: string; reason: string }[];
  not_found: string[];
  deleted_count: number;
  skipped_count: number;
  failed_count: number;
};

/**
 * One field of a parsed OpenAPI tool and where the request carries it
 * (`path` / `query` / `header` / `cookie`, or `body` for a request-body property).
 */
export type TTarsMcpOpenapiField = {
  in: string;
  name: string;
  type?: string;
  required?: boolean;
  description?: string;
};

export type TTarsMcpParsedTool = {
  name?: string;
  description?: string;
  method?: string;
  path?: string;
  fields?: TTarsMcpOpenapiField[];
};

/** What the OpenAPI parser is given (pwc_tars `POST /parse-openapi`). */
export type TTarsMcpParseOpenapiInput = {
  openapi_url?: string;
  base_url?: string;
  timeout?: number;
  /** Naming options (prefix, snake_case …) so previewed tool names match what sync stores. */
  tool_config?: Record<string, unknown>;
};

/** Preview of a parsed OpenAPI/Swagger spec (pwc_tars `POST /parse-openapi`). */
export type TTarsMcpParsedSpec = {
  api_info?: Record<string, unknown>;
  base_url?: string;
  tools?: TTarsMcpParsedTool[];
  tool_count?: number;
  login_hint?: Record<string, unknown> | null;
};

/**
 * A fixed value for one field of an OpenAPI tool, stored in
 * `tool_config.bound_values` under the tool's `"METHOD /path"` key. pwc_tars
 * fills it (resolving `{{TARS_*}}` variables) and hides the field from the AI.
 */
export type TTarsMcpBoundValue = {
  in: string;
  name: string;
  value: string;
};

/** One tool in the user panel, with the user's own enable state. */
export type TTarsMcpUserTool = {
  id: string;
  name: string;
  description?: string | null;
  input_schema?: Record<string, unknown> | null;
  user_enabled: boolean;
};

/** One server in the user panel (domain-visible; includes credential status). */
export type TTarsMcpUserServer = {
  id: string;
  name: string;
  code?: string | null;
  description?: string | null;
  type: string;
  is_enabled: boolean;
  user_enabled: boolean;
  requires_user_credentials: boolean;
  has_credentials: boolean;
  auth_type: string;
  login_fields: string[];
  tools: TTarsMcpUserTool[];
  /** Set on an enabled OIDC server, whose tools come from the user's connection. */
  tools_status?: TTarsMcpDirectToolsStatus;
  /**
   * Injected `mcpConfig` entry name (`tars_<code>`, plus a collision suffix when
   * one was needed). Absent when the server has no chat entry at all.
   */
  gateway_name?: string;
};

export type TTarsMcpUserSettingsResponse = { servers: TTarsMcpUserServer[] };

/** The user's own account link to a server pwc_tars runs on the user's OAuth sign-in. */
export type TTarsMcpOAuthStatus = {
  id?: string;
  name?: string;
  code?: string | null;
  connected: boolean;
  account?: string | null;
  scope?: string | null;
  expires_at?: string | null;
  has_refresh_token?: boolean;
};

export type TTarsMcpUserOAuthResponse = { servers: TTarsMcpOAuthStatus[] };

export type TTarsMcpOAuthStartResponse = {
  result?: { authorization_url: string; expires_in?: number };
};

export type TTarsMcpUserServerUpdate = {
  is_enabled?: boolean;
  tool_config?: Record<string, boolean>;
};

/**
 * One assigned tool the user may use in chat, with the chat-facing LibreChat tool key.
 * (Named for the former brain scoping; grants now come from `sys_mcp_permission`.)
 */
export type TTarsMcpDomainTool = {
  name: string;
  description?: string | null;
  /** Full LibreChat tool key (`<tool>_mcp_tars_<code>`) as loaded into agents. */
  tool_key: string;
};

/** One gateway server assigned to the user (or an active group of theirs), with its usable tools. */
export type TTarsMcpDomainServer = {
  id: string;
  name: string;
  code?: string | null;
  type: string;
  /** Injected `mcpConfig` entry name (`tars_<code>`) matching the chat dropdown. */
  gateway_name: string;
  /**
   * Whether the user opted this server in. pwc_tars defaults servers to OFF, so
   * `false` means it is assigned but not usable yet — the chat menu offers the
   * opt-in rather than hiding it.
   */
  user_enabled: boolean;
  /** Tools the assignment grants; only populated once `user_enabled` is true. */
  tools: TTarsMcpDomainTool[];
  /** Tool count the assignment grants, known even while opted out. */
  tool_count?: number;
};

export type TTarsMcpDomainToolsResponse = { servers: TTarsMcpDomainServer[] };

/** What a share target lacks on one gateway server. */
export type TTarsMcpShareGap = {
  mcp_server_id: string;
  server_name: string;
  /** Not assigned the server at all, rather than missing some of its tools. */
  no_access: boolean;
  tool_names: string[];
};

/** A knowledge base the agent picked that a share target may not use in chat (`km_permission`). */
export type TTarsKnowledgeBaseShareGap = {
  id: string;
  /** The id itself when the knowledge base no longer exists in pwc_tars. */
  name: string;
};

/** Someone else's Workflow project whose flows the agent binds, which a share target may not use. */
export type TTarsWorkflowShareGap = {
  /** The Langflow project id (lower case). */
  project_id: string;
  name: string;
  /**
   * `not_shared`: the project is not shared with them (a group: with the group itself);
   * `no_workflow`: it is, but they have no Workflow permission.
   */
  reason: 'not_shared' | 'no_workflow';
};

/** A share target refused because it lacks MCP tools, knowledge bases or Workflow projects the
 *  agent uses. */
export type TTarsMcpShareBlock = {
  principal_type: 'user' | 'group';
  idOnTheSource: string;
  name: string;
  servers: TTarsMcpShareGap[];
  knowledge_bases?: TTarsKnowledgeBaseShareGap[];
  workflow_projects?: TTarsWorkflowShareGap[];
};

/**
 * A pwc_tars account as surfaced to the LibreChat client. Mirrors the backend
 * `TarsUser` (pwc_tars `SysUser.to_dict()`) plus the two fields the listing
 * computes: `is_online` and `roles_names` (the union of the account's own role
 * and every role its groups grant, comma separated).
 */
export type TTarsUser = {
  id: string;
  username: string;
  email: string | null;
  role_id: number | null;
  user_group_id: string | null;
  display_name: string | null;
  avatar?: string | null;
  interface_language?: string | null;
  interface_theme?: string | null;
  timezone?: string | null;
  last_login_at?: string | null;
  last_login_ip?: string | null;
  status: string;
  initialized_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  last_active_at?: string | null;
  is_sso_user?: boolean;
  is_syncbyad?: boolean;
  sso_config_id?: string | null;
  is_online?: boolean;
  roles_names?: string | null;
  /** Marks the signed-in admin's own row on the user admin listing. */
  is_self?: boolean;
  /** Wrong passwords in a row since the last sign-in (local accounts only). */
  login_fail_count?: number;
  /** pwc_tars refuses sign-ins until the lock runs out or an admin lifts it. */
  is_login_locked?: boolean;
  /** Seconds left on the lock when the listing was read. */
  login_lock_seconds?: number;
};

export type TTarsUsersResponse = {
  users: TTarsUser[];
};

/** A pwc_tars user group (`SysUserGroup.to_dict()`). */
export type TTarsUserGroup = {
  id: string;
  name: string;
  description?: string | null;
  role_id?: string | null;
  status?: number | boolean | null;
  is_syncbyad?: boolean;
  sso_config_id?: string | null;
};

/** Roles, groups and SSO status the user admin page needs before rendering. */
export type TTarsUserPrepareData = {
  roles: TTarsRole[];
  userGroups: TTarsUserGroup[];
  sso: { enabled: boolean; type: string | null };
};

/** Create payload of a local account; AD-backed ones go through `TTarsProvisionInput`. */
export type TTarsUserInput = {
  username: string;
  email?: string;
  password?: string;
  display_name?: string;
  role_id?: string | number | null;
  user_group_id?: string | null;
  status?: string;
};

/** Partial update — pwc_tars only touches the keys that are present. */
export type TTarsUserUpdate = {
  email?: string;
  display_name?: string;
  role_id?: string | number | null;
  user_group_id?: string | null;
  status?: string;
};

/** The subset of fields the bulk editor may apply to many accounts at once. */
export type TTarsBulkUserUpdate = {
  role_id?: string | number | null;
  user_group_id?: string | null;
  status?: string;
};

export type TTarsBulkUserUpdatePayload = {
  ids: string[];
  updates: TTarsBulkUserUpdate;
};

/** pwc_tars import result: a summary `message`, or per-row `details` on failure. */
export type TTarsUserImportResult = {
  message?: string;
  error?: string;
  details?: string[];
};

/** A member row of the `user_list` pwc_tars attaches to each group. */
export type TTarsGroupMember = {
  id: string;
  username: string;
  email: string | null;
  status: string;
};

/**
 * A pwc_tars user group as the group admin page sees it: the group row plus the
 * `user_count` / `user_list` that `user_group_prepare_data` computes.
 * `role_id` is a comma-separated id string — a group may grant several roles.
 */
export type TTarsUserGroupWithMembers = TTarsUserGroup & {
  user_count?: number;
  user_list?: TTarsGroupMember[];
  description?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type TTarsGroupPrepareData = {
  roles: TTarsRole[];
  groups: TTarsUserGroupWithMembers[];
};

/** Create/update payload. `status` is pwc_tars' numeric 1/0 for groups. */
export type TTarsUserGroupInput = {
  name: string;
  description?: string;
  roleIds?: string;
  status?: number;
};

/**
 * A pwc_tars role as the permission admin page sees it. `domain_ids` / `menu_ids`
 * are comma-separated id strings and `status` is numeric 1/0 like the group
 * table. `librechat_menu_keys` holds the LibreChat menu permission set — comma
 * separated stable keys; pwc_tars's login grants nothing for `null` or `''`.
 */
export type TTarsRoleDetail = TTarsRole & {
  description: string | null;
  domain_ids: string | null;
  menu_ids: string | null;
  librechat_menu_keys: string | null;
  status: number;
  is_default_role: boolean;
  created_by?: string | null;
  updated_by?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  /** One of `TARS_ADMIN_ROLE_IDS`, which the permission page may not delete. */
  is_admin_role?: boolean;
};

export type TTarsRolePrepareData = {
  roles: TTarsRoleDetail[];
  domains: TTarsDomain[];
};

export type TTarsRoleInput = {
  name: string;
  description?: string;
  domainIds?: string;
  librechatMenuKeys?: string;
  isEnabled?: boolean;
  isDefaultRole?: boolean;
};

/** pwc_tars licence state, surfaced on the system settings page. */
export type TTarsSystemSettings = {
  licenseStatus: string;
  licenseStartDate: string;
  licenseEndDate: string;
};

/**
 * A pwc_tars SSO configuration row. One table holds every provider, so the LDAP
 * field group is optional and only populated when `sso_type_id` is '1'.
 */
export type TTarsSsoConfig = {
  id: string;
  sso_type_id: string;
  sso_type_name: string;
  status: number;
  ldap_name?: string | null;
  ldap_server_address?: string | null;
  ldap_server_port?: string | null;
  ldap_base_dn?: string | null;
  ldap_search_attribute?: string | null;
  ldap_admin_dn?: string | null;
  ldap_admin_password?: string | null;
  ldap_whitelist_users?: string | null;
  ldap_whitelist_groups?: string | null;
  ldap_enable_whitelist?: boolean;
  /** AD user attribute whose values become pwc_tars user groups; null keeps AD group membership. */
  ldap_group_attribute?: string | null;
  frequency?: number | null;
  frequency_unit?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  last_execute_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type TTarsSsoConfigsResponse = {
  configs: TTarsSsoConfig[];
};

/** Create/update payload for an LDAP configuration. */
export type TTarsLdapConfigInput = {
  ldap_name?: string;
  ldap_server_address?: string;
  ldap_server_port?: string;
  ldap_base_dn?: string;
  ldap_search_attribute?: string;
  ldap_admin_dn?: string;
  ldap_admin_password?: string;
  ldap_whitelist_users?: string;
  ldap_enable_whitelist?: boolean;
  /** Group source attribute; an empty string clears it back to AD group membership. */
  ldap_group_attribute?: string;
  status?: number;
  /**
   * Whitelist tree only: also nest every user under the OU it actually sits
   * in (not just OUs reached via a group), so checking an OU covers everyone
   * under it. The AD import preview tree omits this and keeps pwc_tars's
   * group-membership-only grouping.
   */
  include_ou_users?: boolean;
  /** Label for the synthetic node holding users pwc_tars couldn't place under any OU. */
  no_ou_label?: string;
  /** Import preview only: label for the synthetic node holding users without a group source value. */
  no_group_label?: string;
};

/**
 * A node of the pwc_tars LDAP directory tree. pwc_tars nests the node kind
 * under `data.type` ('user' | 'group' | 'ou') rather than on the node itself.
 */
export type TTarsLdapTreeNode = {
  key: string;
  label: string;
  data?: {
    type?: string | null;
    member_count?: number | null;
    /** User nodes only. The actual login account — `label` is `"account - displayName"`. */
    sAMAccountName?: string | null;
  } | null;
  children?: TTarsLdapTreeNode[];
};

/** Counts pwc_tars computes alongside the tree, so an import preview can be reviewed before running. */
export type TTarsLdapTreeSummary = {
  total_users: number;
  total_groups: number;
  total_ous: number;
  ungrouped_users: number;
  group_member_error_count: number;
  primary_group_augmented_count: number;
  /** The group source attribute the preview grouped by; null when grouped by AD groups. Absent from older pwc_tars. */
  group_attribute?: string | null;
  query_seconds: number;
};

export type TTarsLdapTreeResponse = {
  nodes: TTarsLdapTreeNode[];
  summary?: TTarsLdapTreeSummary;
};

/** A whitelist entry resolved against the directory. */
export type TTarsWhitelistUser = {
  username: string;
  ou?: string | null;
  display_name?: string | null;
  email?: string | null;
  /** False when the directory has no such account (typo, deleted). Absent from older pwc_tars. */
  found?: boolean;
};

export type TTarsWhitelistResponse = {
  users: TTarsWhitelistUser[];
};

/**
 * What pwc_tars's user table holds under a whitelisted username: no account yet, this
 * directory's account (enabled or not), or one that belongs to someone else — a local
 * account or another directory's — which creating accounts leaves untouched.
 */
export type TTarsWhitelistAccountState = 'none' | 'active' | 'inactive' | 'local' | 'other_ad';

export type TTarsWhitelistGroup = {
  id: string;
  name: string;
  /** Imported from AD, so its members follow the directory rather than this page. */
  synced: boolean;
  enabled: boolean;
  /** Carries an admin role. */
  admin: boolean;
};

export type TTarsWhitelistAccount = {
  username: string;
  state: TTarsWhitelistAccountState;
  user_id?: string;
  display_name?: string | null;
  /** Name of the directory the account belongs to, for `other_ad`. */
  ad_name?: string;
  /** The signed-in admin's own account, which cannot be disabled here. */
  is_self?: boolean;
  groups: TTarsWhitelistGroup[];
};

export type TTarsWhitelistAccountsResponse = {
  users: TTarsWhitelistAccount[];
  /** Enabled hand-made groups, the only ones whose members can be changed by hand. */
  groups: TTarsWhitelistGroup[];
};

export type TTarsProvisionInput = {
  usernames: string[];
  add_group_ids: string[];
  remove_group_ids: string[];
  /** Create a TARS account for those without one; otherwise they are skipped. */
  create_missing: boolean;
};

export type TTarsProvisionStatus = 'created' | 'updated' | 'unchanged' | 'skipped' | 'failed';

/** What happened to one whitelist entry. The account fields are absent when it has none. */
export type TTarsProvisionResult = {
  username: string;
  status: TTarsProvisionStatus;
  reason: string | null;
  /** pwc_tars's explanation of `reason`, shown as is; empty when there is nothing to explain. */
  message: string;
  user_id?: string;
  display_name?: string | null;
  /** `active` / `inactive`: groups can be changed on a disabled account, which stays disabled. */
  account_status?: string;
};

export type TTarsProvisionResponse = {
  results: TTarsProvisionResult[];
  summary: Record<TTarsProvisionStatus, number>;
};

/** What a configuration has already imported, read before its group source changes. */
export type TTarsAdSyncSummary = {
  synced_user_count: number;
  synced_group_count: number;
  /** Users this configuration did not sync who sit in its groups; a group source change drops them from those groups. */
  external_member_count: number;
};

export type TTarsSyncSchedule = {
  frequency: number;
  frequency_unit: string;
  start_time: string | null;
  end_time: string | null;
  last_execute_at?: string | null;
};

export type TTarsSyncScheduleResponse = {
  schedule: TTarsSyncSchedule | null;
};

export type TTarsSyncScheduleInput = {
  frequency: number;
  frequency_unit: string;
  start_time?: string;
  end_time?: string;
};

/** A local attachment copy pwc_tars keeps alongside the remote ticket. */
export type TTarsTicketAttachment = {
  id?: string;
  filename?: string;
  original_name?: string;
  size?: number | null;
  uploader?: string | null;
};

/** One comment on the Issue Tracker ticket, as pwc_tars relays it. */
export type TTarsTicketComment = {
  id: string;
  body: string;
  author?: string | null;
  author_email?: string | null;
  side?: string | null;
  created_at?: string | null;
  edited_at?: string | null;
};

/** A pwc_tars support ticket (`SysSupportTicket.to_dict()`). */
export type TTarsTicket = {
  id: string;
  title: string;
  description?: string | null;
  category?: string | null;
  priority?: string | null;
  attachments?: TTarsTicketAttachment[] | null;
  user_id?: string | null;
  user_name?: string | null;
  user_email?: string | null;
  jira_ticket_key?: string | null;
  jira_sync_at?: string | null;
  status?: string | null;
  error_message?: string | null;
  source?: string | null;
  is_resolved?: boolean | null;
  created_at?: string | null;
  updated_at?: string | null;
  /** Live Issue Tracker status; null when the remote lookup failed. */
  remote_status?: string | null;
  attach_warning?: string | null;
};

/**
 * A ticket enriched with everything pwc_tars reads back from the Issue Tracker.
 * Each remote lookup fails independently, so `*_error` degrades one section.
 */
export type TTarsTicketDetail = TTarsTicket & {
  editable: boolean;
  remote_error?: string | null;
  comments: TTarsTicketComment[];
  comments_error?: string | null;
  remote_attachments?: TTarsTicketAttachment[] | null;
  attachments_error?: string | null;
  remote_fields?: {
    title?: string | null;
    description?: string | null;
    type?: string | null;
    priority?: string | null;
    severity?: string | null;
    component_id?: string | number | null;
  } | null;
};

export type TTarsTicketsResponse = {
  tickets: TTarsTicket[];
};

export type TTarsTicketResponse = {
  ticket: TTarsTicketDetail;
};

/** An Issue Tracker component the ticket can be filed against. */
export type TTarsTicketComponent = {
  id: string;
  name: string;
};

/** Field domains plus components, fetched together for the report form. */
export type TTarsTicketOptionsResponse = {
  types: string[];
  priorities: string[];
  severities: string[];
  components: TTarsTicketComponent[];
  /** Set when pwc_tars fell back to its built-in domains; the form still works. */
  warning?: string | null;
};

/** Editable ticket fields. pwc_tars requires `title`, `description` and `component_id`. */
export type TTarsTicketInput = {
  title: string;
  description: string;
  type?: string;
  priority?: string;
  severity?: string;
  component_id?: string;
};

/** One message audit row (`POST /api/tars/audit/messages`). */
export type TTarsAuditMessage = {
  message_id: string;
  user_id: string | null;
  username: string | null;
  /** The saved agent the turn ran; null for an ephemeral chat or a pwc_tars-native one. */
  agent_id: string | null;
  /** That agent's current name; null when there is no agent or it has since been deleted. */
  agent_name: string | null;
  user_query: string | null;
  model_response: string | null;
  conversation_id: string | null;
  conversation_name: string | null;
  /**
   * The knowledge bases 知識庫檢索 reached on this turn: the saved agent's picks for it,
   * 通用知識庫 for a chat run without one, none when the switch was off or the agent has
   * since been deleted (whose knowledge bases cannot be known). Read off the agent as it
   * is now, not as it was on the turn.
   */
  knowledge_base_ids: string[];
  /** Their names, joined with `, `; null when there are none. */
  knowledge_base_name: string | null;
  /**
   * Whether 知識庫檢索 was on for the turn: as the mirrored trace recorded it, or for a
   * saved agent, also whenever the agent carries the tool now.
   */
  uses_knowledge_search: boolean;
  model_name: string | null;
  created_at: string | null;
  upload_files: string | null;
  memory_document: string | null;
  memory_website: string | null;
  is_web_search: boolean | null;
  is_sql_agent: boolean | null;
  ip_address: string | null;
  like_counts: number;
  dislike_counts: number;
  comments: string | null;
  /** The message's own status. */
  is_deleted: boolean;
  /** Whether the conversation was deleted (pwc_tars `conversation.is_deleted`). */
  conversation_is_deleted: boolean;
};

/** A raw feedback record, kept so a rating outside the message's own window still counts. */
export type TTarsAuditFeedback = {
  id?: string;
  message_id: string;
  like_count?: number;
  dislike_count?: number;
  feedback?: string | null;
  created_at?: string | null;
  created_by?: string | null;
};

/** Per-agent rollup for the statistics tab; `agent_id` null groups the chats run without one. */
export type TTarsAuditAgentStat = {
  agent_id: string | null;
  agent_name: string | null;
  conversation_count: number;
  message_count: number;
};

export type TTarsAuditSummary = {
  /** Distinct saved agents the period's messages ran. */
  total_agents: number;
  total_conversations: number;
  total_messages: number;
  date_range: { start_date: string; end_date: string };
};

/** pwc_tars pages nothing: the whole period arrives at once, response text included. */
export type TTarsAuditReport = {
  total_count: number;
  data: TTarsAuditMessage[];
  feedback_data: TTarsAuditFeedback[];
  summary: TTarsAuditSummary | null;
  details: TTarsAuditAgentStat[];
};

/** Filters the operator submits. Dates are `YYYY-MM-DD`, interpreted in Asia/Taipei. */
export type TTarsAuditQuery = {
  start_date: string;
  end_date: string;
  filter_user_ids?: string[];
  knowledge_base_ids?: string[];
  /** Saved agent ids; `TARS_AUDIT_NO_AGENT` selects the chats run without one. */
  agent_ids?: string[];
  /** Matches the query, the response and the conversation name. */
  query_filter?: string;
};

/** The three pickers that drive the audit filter bar. */
export type TTarsAuditOptionsResponse = {
  users: { id: string; username: string }[];
  agents: { id: string; name: string }[];
  knowledge_bases: { id: string; name: string }[];
};

/**
 * A value from one of pwc_tars' `db.JSON` columns. SQLAlchemy hands these back
 * already parsed, so they arrive as objects rather than text — but rows written
 * before the column was JSON still hold a raw string.
 */
export type TTarsJsonField =
  | string
  | number
  | boolean
  | null
  | TTarsJsonField[]
  | { [key: string]: TTarsJsonField };

/**
 * The client's own chat request body, as `request_raw` stores it. Only the
 * switches the audit timeline reads are named; the rest pass through untyped.
 */
export type TTarsTraceRequestBody = {
  reasoning_effort?: string | null;
  upload_filename?: string | null;
  /** LibreChat traces: this message's attachments with the ids the audit report downloads them by. */
  upload_files?: { file_id?: string | null; filename?: string | null }[] | null;
  is_database_bound?: boolean | null;
  is_enable_web_search?: boolean | null;
  is_file_generate_active?: boolean | null;
  file_generate_type?: string | null;
  file_generate_extra_prompt?: string | null;
  file_generate_footer_text?: string | null;
  /** Sent either as an object or as its JSON text. */
  file_generate_style_spec?: TTarsJsonField;
  is_enable_suggested_questions?: boolean | null;
  is_mcp_enabled?: boolean | null;
  is_enable_langflow?: boolean | null;
  is_regenerate?: boolean | null;
  /** LibreChat traces: the audited message this turn's conversation replays. */
  replay_of?: string | null;
  /** LibreChat traces: the chat's own switches, as the composer sent them. */
  ephemeral_agent?: TEphemeralAgent | null;
};

/**
 * `message_execution_trace.payload`. Every event type writes its own subset
 * (pwc_tars `agent_core/events.py` `to_trace`), so every field is optional and
 * a row only ever carries the ones its `event_type` defines.
 */
export type TTarsMatchedSop = {
  id: string;
  name?: string | null;
  description?: string | null;
  triggers?: string[];
  tools?: string[];
  workflow_steps?: string[];
};

export type TTarsTracePayload = {
  type?: string;
  /**
   * `request`: `'librechat'` when LibreChat built this trace for a chat it mirrored.
   * `usage`: what a side call was for (`tool`, `subagent`, `summarization`); absent on the chat model's own.
   */
  source?: string;
  /** `'inferred'` when the span was placed by content order rather than measured. */
  timing?: string;
  text?: string | null;
  /** `tool_call`: pwc_tars puts an MCP tool's server before its name, `<server>: <tool>`. */
  title?: string | null;
  input?: TTarsJsonField;
  output?: string | null;
  summary?: string | null;
  sources?: string[];
  /** The turn a row ran in, where pwc_tars keeps it in the payload rather than the column. */
  turn?: number | null;
  turn_index?: number | null;
  model_output_limit?: number | null;
  truncated?: boolean;
  output_len_chars?: number | null;
  /** `regenerate_not_applied`. */
  aborted?: boolean;
  status?: number | null;
  error_message?: string | null;
  /** `usage`. */
  input_tokens?: number | null;
  output_tokens?: number | null;
  /** LibreChat traces: the part of `output_tokens` spent thinking, when the provider said. */
  reasoning_tokens?: number | null;
  /** `usage` rows: when the call was sent; absent on messages from before it was measured. */
  requested_at?: string | null;
  /** LibreChat's own count, used because the provider reported none. */
  estimated?: boolean;
  /** `request_raw`: the body, or null with `payload_truncated` when it was too large to keep. */
  payload?: TTarsTraceRequestBody | null;
  payload_truncated?: boolean;
  payload_original_chars?: number | null;
  /** `request`. */
  query?: string | null;
  domain_name?: string | null;
  /** LibreChat traces: the endpoint the turn ran on. */
  endpoint?: string | null;
  /** LibreChat traces: the agent the turn ran; an ephemeral id or none means 通用腦. */
  agent_id?: string | null;
  /** LibreChat traces: that agent's name when the turn ran; absent on older ones. */
  agent_name?: string | null;
  /** LibreChat traces: a digest of that agent's settings at the time, to find its version by. */
  agent_fingerprint?: string | null;
  database_names?: string[];
  knowledge_base_names?: string[];
  /** What 知識庫檢索 could search, as LibreChat listed it when it mirrored the turn. */
  knowledge_base_ids?: string[];
  langflow_names?: string[];
  system_version?: string | null;
  sql_schema_injected?: string | null;
  /** `provenance`. */
  model_name?: string | null;
  /** LibreChat traces: the endpoint that served the model (`azureOpenAI`); absent on older ones. */
  provider?: string | null;
  temperature?: number | null;
  model_kwargs?: Record<string, TTarsJsonField>;
  model_endpoint?: string | null;
  available_tools?: string[];
  native_tool_calling?: boolean | null;
  data_files?: string[];
  image_input_count?: number | null;
  /** `name` is the server's config key; `title`, as it read when the turn ran, is LibreChat's alone. */
  mcp_servers?: { name?: string | null; title?: string | null }[];
  /**
   * LibreChat's alone: the skills whose instructions were put in the turn without a tool
   * call. `trigger` is `manual` (the user picked it) or `always_apply`.
   */
  applied_skills?: { name?: string | null; trigger?: string | null }[];
  degradation_notes?: string[];
  embedding_profiles?: {
    kb_id?: string | null;
    kb_name?: string | null;
    embedding_model_name?: string | null;
    embedding_dims?: number | null;
  }[];
  milvus_url?: string | null;
  milvus_port?: string | number | null;
  rerank_backend?: string | null;
  rerank_model_name?: string | null;
  retrieval_params?: {
    rerank_floor_ratio?: number | null;
    score_threshold?: number | null;
    default_limit?: number | null;
  } | null;
  /** `memory_context`. */
  retrieval_ms?: number | null;
  context_available?: boolean;
  records?: {
    memory_type?: string | null;
    score?: number | string | null;
    content?: string | null;
    created_at?: string | null;
  }[];
  /** `long_term_memory`. */
  documents?: {
    /** A pwc_tars memory-area document; pwc_tars clears it on traces LibreChat built. */
    id?: string | null;
    /** A LibreChat attachment, on traces LibreChat built for the chats it mirrors. */
    file_id?: string | null;
    filename?: string | null;
    injected_as?: string | null;
    milvus_pk?: string | number | null;
  }[];
  websites?: { name?: string | null }[];
  /** `tool_context_replay`. */
  entry_count?: number | null;
  /** `rag_retrieval`. */
  total_documents?: number | null;
  rerank_by_kb?: { candidates_in?: number | null; backend?: string | null }[];
  floor_filter?: { threshold?: number | string | null } | null;
  channel_hits?: { milvus_pk?: string | number | null }[];
  channel_weights?: Record<string, number | string>;
  /** `clarification`. */
  question?: string | null;
  options?: { label?: string | null }[];
  /** `plan`. */
  items?: { status?: string | null; content?: string | null }[];
  /** `message_stop`. */
  finish_reason?: string | null;
  /** `error` / `status`. */
  error_code?: string | null;
  message?: string | null;
  kind?: string | null;
  /** `suggested_questions`. */
  count?: number | null;
  wait_ms?: number | null;
  invoke_ms?: number | null;
  total_ms?: number | null;
  join_ms?: number | null;
  /** `tool_memory`. */
  mode?: 'light' | 'filtered' | 'disabled' | 'skipped' | string | null;
  shadow_mode?: boolean;
  skipped_reason?: string | null;
  embedding_profile?: string | null;
  total_tools?: number | null;
  bound_tools?: number | null;
  deferred_tools?: number | null;
  baseline_schema_tokens?: number | null;
  bound_schema_tokens?: number | null;
  injected_context_tokens_est?: number | null;
  saved_schema_tokens_est?: number | null;
  matched_sop_ids?: string[];
  matched_sops?: TTarsMatchedSop[];
  track_a_tools?: string[];
  track_b_tools?: string[];
  intersection_tools?: string[];
  sop_only_tools?: string[];
  search_only_tools?: string[];
  core_tools?: string[];
  recommended_tools?: string[];
  tool_search_calls?: number | null;
  load_all_triggered?: boolean;
  discovered_tools?: string[];
};

/** One `message_execution_trace` row, as pwc_tars serves it (`system_prompt` never included). */
export type TTarsTraceRow = {
  id: string;
  seq: number;
  message_id: string;
  event_type: string;
  turn: number | null;
  tool_name: string | null;
  tool_use_id: string | null;
  parent_id: string | null;
  attempt: number;
  retry_of: string | null;
  /** Millisecond-precision UTC ISO timestamps. */
  started_at: string | null;
  ended_at: string | null;
  duration_ms: number | null;
  ok: boolean | null;
  payload: TTarsTracePayload | null;
  created_at?: string | null;
  user_id?: string | null;
  conversation_id?: string | null;
  domain_id?: string | null;
};

/** The saved agent's settings when the turn ran, read from its version history. */
export type TTarsTraceAgent = {
  /** False when no version is known to be what ran and these are today's settings. */
  at_run: boolean;
  /** The agent was edited after the turn, so it now reads differently. */
  changed_since: boolean;
  /** Its number in the agent's version history; null unless it is known for certain. */
  version: number | null;
  updated_at: string | null;
  description: string | null;
  provider: string | null;
  model: string | null;
  recursion_limit: number | null;
  skills_scope: SkillsScope;
  /** The picked skills, by name; only for the `selected` scope. */
  skills: string[];
  /** The tool keys as the agent stores them, one per MCP tool. */
  tools: string[];
  knowledge_bases: { switch: TTarsToolSwitch; names: string[] }[];
  handoffs: string[];
  subagents: string[];
};

/** What LibreChat calls the agent and MCP servers a mirrored trace holds by id. */
export type TTarsTraceNames = {
  /** Null when the saved agent is gone and its name was never recorded; absent when there is none
   *  or it could not be looked up. */
  agent?: string | null;
  /** MCP server config key → title, for the servers that have one. */
  servers: Record<string, string>;
};

/** One message's execution trace (`GET /api/tars/audit/messages/:messageId/trace`). */
export type TTarsMessageTrace = {
  message: {
    id: string;
    conversation_id: string | null;
    model_name: string | null;
    created_at: string | null;
    ip_addr: string | null;
    query: string | null;
    response: string | null;
    /** pwc_tars `SysConst`: 1 success, 2 failed, 3 interrupted. */
    status: number | null;
    error_message: string | null;
    /** Seconds. */
    response_latency: number | null;
  };
  /** Null when the user row is gone; the message and its trace stay readable. */
  user: {
    id: string;
    username: string | null;
    email: string | null;
    user_groups: { id: string; name: string }[];
  } | null;
  /** The newest batch that produced the stored answer, ordered by `seq`. */
  trace: TTarsTraceRow[];
  /** What LibreChat calls the agent and MCP servers the trace holds by id; absent on pwc_tars's own. */
  names?: TTarsTraceNames;
  /** Absent without a saved agent, and once it is deleted. */
  agent?: TTarsTraceAgent;
  unapplied_regenerate_count: number;
  conversation_history: { role: string; content: TTarsJsonField }[];
};

/** One message of the conversation an audited turn followed. */
export type TTarsReplayMessage = { role: 'user' | 'assistant'; text: string };

/** The chat settings a replayed conversation opens with. */
export type TTarsReplaySettings = {
  endpoint: string;
  model?: string;
  agent_id?: string;
  reasoning_effort?: string;
  /** Anthropic's reasoning level. */
  effort?: string;
  thinkingLevel?: string;
};

export type TTarsReplayInput = {
  title: string;
  /** The audited message being replayed. */
  replayOf: string;
  settings: TTarsReplaySettings;
  messages: TTarsReplayMessage[];
  /** Bring the earlier turns' tool calls and their results along, from LibreChat's own copy. */
  tools: boolean;
  /** Copy the turn's attachments to the caller: the question's, and the earlier messages' own. */
  files: boolean;
};

/** The caller's copy of an attachment, as a message or the composer refers to it. */
export type TTarsReplayFile = Pick<
  TFile,
  'file_id' | 'filename' | 'filepath' | 'type' | 'bytes' | 'width' | 'height' | 'source'
> & { llmDeliveryPath?: TFile['llmDeliveryPath'] };

export type TTarsReplayConversation = {
  /** Null when no earlier message was asked for, so only files were copied. */
  conversationId: string | null;
  messages: number;
  toolCalls: number;
  /** The question's attachments, to send with it. */
  files: TTarsReplayFile[];
  /** Every attachment copied, the earlier messages' included. */
  fileCount: number;
  /** The names of those that could not be copied after all. */
  missingFiles: string[];
};

/** The attachments a replay can copy, each counted once, and the names of those it cannot. */
export type TTarsReplayFileSource = {
  question: number;
  earlier: number;
  missing: { question: string[]; earlier: string[] };
};

/** What the audited question was sent with beside its text, as the composer holds it. */
export type TTarsReplayPicks = {
  /** Excerpts of earlier messages quoted with the question. */
  quotes: string[];
  /** Skills picked for this one question, by name. */
  manualSkills: string[];
  /** The reasoning level picked in the composer, then or on an earlier turn it carried over from. */
  reasoning: TReasoningOverride | null;
};

/** What is left of the conversation an audited turn followed. */
export type TTarsReplaySource = {
  /** Whether LibreChat still holds it; the trace's text is there either way. */
  available: boolean;
  messages: number;
  /** How many of them are left when their tool calls stay behind. */
  textMessages: number;
  toolCalls: number;
  files: TTarsReplayFileSource;
  /** Null once LibreChat no longer holds the question. */
  picks: TTarsReplayPicks | null;
};

/** One memory the audited turn was given. */
export type TTarsReplayMemory = { memory_type: string | null; content: string };

/** A file the composer could not upload, told to the model with the user's next message. */
export type TTarsFailedUpload = {
  name: string;
  bytes?: number;
  /** Why, in the words the user was shown. */
  reason: string;
};

/**
 * Why reading a message's trace or downloading one of its files failed, as the
 * audit routes classify it, so the panel can say what went wrong and what to do.
 * - `secret_missing`: `TARS_JWT_SECRET` is unset, so no admin call can be signed
 * - `credentials_rejected`: pwc_tars refused the signed bearer (secret mismatch or clock skew)
 * - `not_tars_admin`: pwc_tars no longer treats this account as an admin
 * - `not_configured`: `TARS_AUTH_URL` is unset
 * - `tars_unreachable` / `tars_timeout` / `tars_failed`: pwc_tars was down, slow or erred
 * - `bad_response`: pwc_tars answered in a shape this LibreChat cannot read
 * - `message_not_found` / `document_not_found`: the message or file no longer exists
 * - `document_unavailable`: the file's storage cannot serve downloads
 * - `storage_failed`: LibreChat's file storage could not be read
 * - `request_rejected`: pwc_tars refused the request itself (another 4xx)
 * - `internal`: anything else
 */
export type TTarsAuditErrorCode =
  | 'secret_missing'
  | 'credentials_rejected'
  | 'not_tars_admin'
  | 'not_configured'
  | 'tars_unreachable'
  | 'tars_timeout'
  | 'tars_failed'
  | 'bad_response'
  | 'message_not_found'
  | 'document_not_found'
  | 'document_unavailable'
  | 'storage_failed'
  | 'request_rejected'
  | 'internal';

/** The body of a failed trace or file request; `detail` is pwc_tars's own reason, when it gave one. */
export type TTarsAuditErrorBody = {
  error: string;
  code: TTarsAuditErrorCode;
  detail?: string;
};

/** One recorded operation in the pwc_tars system audit trail. */
export type TTarsActionLog = {
  id: string;
  sys_domain_id: string | null;
  user_id: string | null;
  username: string | null;
  user_email: string | null;
  role_id: string | null;
  action_type: string | null;
  module: string | null;
  target_type: string | null;
  target_id: string | null;
  target_name: string | null;
  description: string | null;
  page_url: string | null;
  menu_id: string | null;
  http_method: string | null;
  api_endpoint: string | null;
  before_data: TTarsJsonField;
  after_data: TTarsJsonField;
  extra: TTarsJsonField;
  status: string | null;
  error_message: string | null;
  ip_address: string | null;
  user_agent: string | null;
  trace_id: string | null;
  created_at: string | null;
};

/** Counts per action verb across the whole filtered set, not just the page. */
export type TTarsActionLogSummary = {
  total: number;
  create: number;
  update: number;
  delete: number;
  read: number;
  export: number;
  download: number;
  login: number;
  logout: number;
  other: number;
};

/** One page of the trail; pwc_tars pages this server-side. */
export type TTarsActionLogPage = {
  logs: TTarsActionLog[];
  total: number;
  page: number;
  page_size: number;
  summary: TTarsActionLogSummary;
};

/** A module the trail can be filtered by, resolved from `sys_menu`. */
export type TTarsActionLogModule = {
  value: string;
  title: string;
  lang_key: string | null;
};

export type TTarsActionLogOptionsResponse = {
  users: { user_id: string; username: string | null; user_email: string | null }[];
  action_types: string[];
  modules: TTarsActionLogModule[];
};

/** Filters the operator submits. Dates are `YYYY-MM-DDTHH:mm` from a local picker. */
export type TTarsActionLogQuery = {
  start_date?: string;
  end_date?: string;
  user_ids?: string[];
  action_types?: string[];
  modules?: string[];
  keyword?: string;
  page?: number;
  page_size?: number;
};

/** The two providers whose spend pwc_tars can bill from an admin API key. */
export type TTarsUsageProvider = 'openai' | 'anthropic';

export type TTarsUsageModelStat = {
  input_tokens: number;
  output_tokens: number;
  requests: number;
};

export type TTarsUsageCompletions = {
  total_input_tokens: number;
  total_output_tokens: number;
  total_requests: number;
  by_model: Record<string, TTarsUsageModelStat>;
};

export type TTarsUsageCosts = {
  total: number;
  currency: string;
  by_line_item: Record<string, number>;
};

export type TTarsUsageDailyCost = {
  date: string;
  cost: number;
};

export type TTarsUsageBilling = {
  budget: number | null;
  usage_this_month: {
    total_cost: number;
    currency: string;
    period: { start: string; end: string };
  } | null;
  remaining_balance: number | null;
};

/** One month of provider spend; both providers answer this same shape. */
export type TTarsProviderUsage = {
  period: { start_date: string; end_date: string };
  completions: TTarsUsageCompletions;
  costs: TTarsUsageCosts;
  daily_costs: TTarsUsageDailyCost[];
  billing: TTarsUsageBilling;
};

/** `month` is `YYYY-MM`; a budget only drives the remaining-balance card. */
export type TTarsUsageQuery = {
  provider: TTarsUsageProvider;
  month: string;
  budget?: number;
};

/** A group-level quota rule (`TokenConfig.to_dict()`) plus pwc_tars' joined names. */
export type TTarsTokenConfig = {
  id: string;
  domain_id: string | null;
  user_group_id: string | null;
  provider: string | null;
  system_total_limit: number | null;
  default_user_limit: number | null;
  reset_type: string | null;
  reset_day: number | null;
  last_reset_at: string | null;
  warning_threshold: number | null;
  is_active: boolean;
  created_at: string | null;
  created_by: string | null;
  updated_at: string | null;
  updated_by: string | null;
  domain_name?: string;
  group_name?: string;
};

/** A per-person override (`TokenUserQuota.to_dict()`) plus the joined names. */
export type TTarsTokenUserQuota = {
  id: string;
  domain_id: string | null;
  user_group_id: string | null;
  user_id: string | null;
  provider: string | null;
  custom_limit: number | null;
  used_amount: number | null;
  total_used_amount: number | null;
  reset_type: string | null;
  reset_day: number | null;
  last_reset_at: string | null;
  warning_threshold: number | null;
  status: string | null;
  created_at: string | null;
  created_by: string | null;
  updated_at: string | null;
  updated_by: string | null;
  domain_name?: string;
  group_name?: string;
  username?: string;
  display_name?: string;
  email?: string;
  effective_limit?: number | null;
  effective_used?: number;
  effective_source?: 'personal' | 'default' | 'none';
};

/** A user group with the specialized brains its roles grant. */
export type TTarsTokenGroup = {
  id: string;
  name: string;
  allowed_domains: string[];
};

export type TTarsTokenPrepareData = {
  groups: TTarsTokenGroup[];
  domains: { id: string; name: string }[];
};

/** A hit from the personal-quota user picker; pwc_tars caps the list at 20. */
export type TTarsTokenUser = {
  id: string;
  username: string | null;
  display_name: string | null;
  email: string | null;
  allowed_domains: string[];
  group_id: string | null;
};

export type TTarsTokenConfigsResponse = { configs: TTarsTokenConfig[] };
export type TTarsTokenQuotasResponse = { quotas: TTarsTokenUserQuota[] };
export type TTarsTokenDefaultsResponse = { defaults: TTarsTokenConfig[] };
export type TTarsTokenUsersResponse = { users: TTarsTokenUser[] };

export type TTarsTokenConfigFilters = {
  domain_id?: string;
  user_group_id?: string;
  provider?: string;
  is_active?: boolean;
};

export type TTarsTokenQuotaFilters = {
  domain_id?: string;
  user_group_id?: string;
  user_id?: string;
  provider?: string;
  status?: string;
};

export type TTarsTokenConfigInput = {
  domain_id?: string | null;
  user_group_id?: string | null;
  provider?: string;
  system_total_limit?: number | null;
  default_user_limit?: number | null;
  reset_type?: string;
  reset_day?: number;
  warning_threshold?: number;
  is_active?: boolean;
};

export type TTarsTokenQuotaInput = {
  user_id?: string;
  provider?: string;
  domain_id?: string | null;
  user_group_id?: string | null;
  custom_limit?: number | null;
  reset_type?: string;
  reset_day?: number;
  warning_threshold?: number;
  status?: string;
};

export type TTarsTokenQuotaBatchInput = {
  principals: { type: 'user' | 'group'; id: string }[];
  providers: string[];
  custom_limit: number;
  reset_type?: string;
  reset_day?: number;
  warning_threshold?: number;
  status?: string;
  allow_lower?: boolean;
};

export type TTarsTokenQuotaBatchDeleteInput = { ids: string[] };

export type TTarsTokenQuotaBatchDeleteResult = {
  success?: boolean;
  message?: string;
  deleted: number;
  requested: number;
};

export type TTarsTokenQuotaBatchResult = {
  success?: boolean;
  message?: string;
  created: number;
  updated: number;
  user_count: number;
  kept?: number;
  missing_user_ids: string[];
  missing_group_ids: string[];
};

export type TTarsMyTokenQuota = {
  provider: string;
  limit: number | null;
  used: number;
  quota_exceeded: boolean;
  quota_warning: boolean;
  unlimited: boolean;
};

export type TTarsMyTokenQuotasResponse = { quotas: TTarsMyTokenQuota[] };

/** The per-provider fallback rule — a config row with neither brain nor group. */
export type TTarsTokenSystemDefaultInput = {
  provider: string;
  system_total_limit?: number | null;
  default_user_limit?: number | null;
  reset_type?: string;
  reset_day?: number;
  warning_threshold?: number;
};

/** One day of a token report series; pwc_tars pre-fills every date in the range. */
export type TTarsTokenDailyUsage = {
  date: string;
  log_count: number;
  total_tokens: number;
  prompt_tokens?: number;
  completion_tokens?: number;
};

/** A user group's usage for the queried period. */
export type TTarsTokenGroupUsage = {
  user_group_id: string | number | null;
  user_group_name: string | null;
  user_count: number;
  log_count: number;
  total_tokens: number;
  daily_usage: TTarsTokenDailyUsage[];
};

export type TTarsTokenDomainUsage = {
  domain_id: string | null;
  domain_name: string | null;
  total_tokens: number;
};

/** `usage_rate` is already a percentage of the period's model tokens. */
export type TTarsTokenModelUsage = {
  model_name: string;
  total_tokens: number;
  usage_rate: number;
};

export type TTarsTokenReportOverview = {
  group_overview: TTarsTokenGroupUsage[];
  domain_usage: TTarsTokenDomainUsage[];
  model_usage: TTarsTokenModelUsage[];
  date_range: { start_date: string; end_date: string };
  overall?: {
    user_count: number;
    log_count: number;
    total_tokens: number;
    daily_usage: TTarsTokenDailyUsage[];
  };
};

/** One member's usage inside the selected groups. */
export type TTarsTokenUserUsage = {
  user_id: string | number | null;
  username: string | null;
  display_name: string | null;
  email: string | null;
  user_group_ids: string[];
  log_count: number;
  total_tokens: number;
  usage_by_provider: {
    openai: number;
    gemini: number;
    anthropic: number;
  };
};

/** Providers a quota is set on, plus `other` for every model that is none of them (vLLM and the like). */
export type TTarsTokenProviderTotals = {
  openai: number;
  gemini: number;
  anthropic: number;
  other: number;
};

/**
 * One person's usage for the period split by provider: counted by user id alone,
 * background processing included, the same count as the personal report.
 */
export type TTarsTokenPersonProviderUsage = {
  user_id: string;
  log_count: number;
  total_tokens: number;
  usage_by_provider: TTarsTokenProviderTotals;
};

/** One person's period totals plus the day-by-day series behind them. */
export type TTarsTokenUserUsageDetail = {
  user_id: string;
  log_count: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  daily_usage: TTarsTokenDailyUsage[];
};

/** Every account's period totals, group-agnostic. */
export type TTarsTokenAccountUsage = {
  user_id: string | number | null;
  username: string | null;
  display_name: string | null;
  log_count: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
};

/** A row of the raw `token_usage_log` dump, used only by the export. */
export type TTarsTokenUsageLogRow = {
  id: string;
  user_id: string | null;
  username: string | null;
  display_name: string | null;
  domain_id: string | null;
  user_group_id: string | null;
  user_group_name: string | null;
  provider: string | null;
  model_id: string | null;
  /** The row's model profile name, else its message's model; absent from an older pwc_tars. */
  model_name?: string | null;
  conversation_id: string | null;
  message_id: string | null;
  ref_type: string | null;
  /**
   * Which end recorded the row: tars, tars.ai or langflow (librechat before the rename); null
   * for rows from before it was kept.
   */
  source?: string | null;
  /** The saved LibreChat agent the usage ran for; null for TARS chats and unsaved agents. */
  agent_id?: string | null;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  created_at: string | null;
};

export type TTarsTokenReportExport = {
  group_usage: TTarsTokenGroupUsage[];
  usage_summary: TTarsTokenAccountUsage[];
  user_usage_log: TTarsTokenUsageLogRow[];
  date_range: { start_date: string; end_date: string };
};

/** Dates are `YYYY-MM-DD`; pwc_tars reads them as whole days in Asia/Taipei. */
export type TTarsTokenReportRange = {
  start_date: string;
  end_date: string;
};

export type TTarsTokenReportMembersQuery = TTarsTokenReportRange & {
  user_group_ids: string[];
};

export type TTarsTokenReportUserQuery = TTarsTokenReportRange & {
  user_id: string;
};

export type TTarsTokenReportProvidersQuery = TTarsTokenReportRange & {
  user_ids: string[];
};

export type TTarsTokenReportMembersResponse = { members: TTarsTokenUserUsage[] };
export type TTarsTokenReportUserResponse = { usage: TTarsTokenUserUsageDetail | null };
export type TTarsTokenReportProvidersResponse = { usage: TTarsTokenPersonProviderUsage[] };

/**
 * Embedding token usage (pwc_tars `embedding_usage_log`). Kept apart from the
 * chat token report — it never counts against a quota.
 */
export type TTarsEmbeddingGroupBy = 'model' | 'purpose' | 'knowledge_base' | 'domain' | 'day';
export type TTarsEmbeddingSplitBy = Exclude<TTarsEmbeddingGroupBy, 'day'>;

export type TTarsEmbeddingUsageTotals = {
  input_tokens: number;
  request_count: number;
  text_count: number;
  usage_rows: number;
};

export type TTarsEmbeddingUsageRow = TTarsEmbeddingUsageTotals & {
  /** The model / purpose / id / `YYYY-MM-DD` day; null for usage with no such value. */
  group: string | null;
  group_label?: string | null;
  split?: string | null;
  split_label?: string | null;
};

export type TTarsEmbeddingUsageQuery = TTarsTokenReportRange & {
  group_by: TTarsEmbeddingGroupBy;
  /** Only with `group_by: 'day'`. */
  split_by?: TTarsEmbeddingSplitBy;
  /** Keeps the usage recorded for any of these user groups; the totals follow. */
  user_group_ids?: string[];
  /** Keeps one pwc_tars user's usage. */
  user_id?: string;
};

export type TTarsEmbeddingUsageSummary = {
  group_by: TTarsEmbeddingGroupBy;
  split_by: TTarsEmbeddingSplitBy | null;
  start_date: string;
  end_date: string;
  rows: TTarsEmbeddingUsageRow[];
  /** Over the whole range, so they still add up when `rows_cut_off`. */
  totals: TTarsEmbeddingUsageTotals;
  /** A plain report kept the heaviest groups, a split one the latest whole days. */
  rows_cut_off: boolean;
};

export type TTarsMessageEmbeddingUsageRow = {
  id: string;
  purpose: string;
  provider: string | null;
  embedding_model_name: string | null;
  knowledge_base_id: string | null;
  input_tokens: number;
  request_count: number;
  text_count: number;
  created_at: string | null;
};

export type TTarsMessageEmbeddingUsage = {
  message_id: string;
  rows: TTarsMessageEmbeddingUsageRow[];
};

export type TTarsReleaseNote = {
  id: string;
  version: string;
  title: string;
  content: string;
  created_at: string;
};

export type TTarsReleaseNotesResponse = {
  releaseNotes: TTarsReleaseNote[];
};

/** `POST /api/tars/workflow/ticket`: redeemable once, within a minute, at Langflow's `/api/v1/tars/sso`. */
export type TTarsWorkflowTicket = {
  ticket: string;
};

/** The authorization request LiteLLM's sign-in redirect carries, passed on as received. */
export type TTarsLiteLLMAuthorizeRequest = {
  client_id: string;
  redirect_uri: string;
  response_type?: string;
  state?: string;
  code_challenge?: string;
  code_challenge_method?: string;
};

export type TTarsLiteLLMAuthorizeResponse = {
  /** LiteLLM's callback, with the code and the state it sent. */
  redirect: string;
};

/**
 * Whose workspace a pwc_tars admin enters instead of their own. `system-for-admin` leaves the
 * choice to the server: the system account for a pwc_tars admin, their own for anyone else.
 */
export type TTarsWorkflowActAs =
  | { type: 'system' }
  | { type: 'user'; tarsId: string }
  | { type: 'system-for-admin' };

/** A pwc_tars user who has entered Workflow, so an admin can switch into their workspace. */
export type TTarsWorkflowAccount = {
  tarsId: string;
  username: string;
  lastLoginAt: string | null;
};

export type TTarsWorkflowAccountsResponse = {
  accounts: TTarsWorkflowAccount[];
};

/** What someone a Workflow project is shared with may do in it; the creator is always `owner`. */
export type TTarsWorkflowShareRole = 'viewer' | 'editor' | 'owner';

/**
 * A Workflow project its creator shared with the user, as `GET /api/mcp/servers` marks its server
 * for that user: the agent builder's tool library shows whose it is, since Langflow names every
 * default project the same.
 */
export type TTarsWorkflowSharedWithMe = {
  /** The creator's display name. */
  ownerName: string;
  /** The user's role: the highest of their own share and their enabled groups'. */
  role: TTarsWorkflowShareRole;
};

/** A user or group a Workflow project is shared with, as pwc_tars lists them. */
export type TTarsWorkflowShare = {
  principal_type: 'user' | 'group';
  /** The pwc_tars user or group id. */
  principal_id: string;
  role: TTarsWorkflowShareRole;
  name: string;
  email?: string | null;
  /** A disabled user or group keeps its row and role until it is removed. */
  is_active: boolean;
};

export type TTarsWorkflowShareInput = Pick<
  TTarsWorkflowShare,
  'principal_type' | 'principal_id' | 'role'
>;

/** The Langflow project being shared and who created it. */
export type TTarsWorkflowShareProject = {
  projectId: string;
  name: string;
  /** The creator's pwc_tars id; null for the system account's projects. */
  ownerTarsId: string | null;
  /** The creator's display name; null for the system account's projects. */
  ownerName: string | null;
  ownerIsSystem: boolean;
};

/** `GET` / `PUT /api/tars/workflow/projects/:projectId/shares`. */
export type TTarsWorkflowSharesResponse = {
  project: TTarsWorkflowShareProject;
  shares: TTarsWorkflowShare[];
};

export type TTarsWorkflowSharesSaveRequest = {
  shares: TTarsWorkflowShareInput[];
};

/**
 * Someone a save could not add or re-role: Workflow (`admin.langflow`) is not theirs, their
 * account is disabled, or pwc_tars no longer has it.
 */
export type TTarsWorkflowShareBlock = {
  principal_id: string;
  name: string;
  standing: 'revoked' | 'disabled' | 'deleted';
};

/** The 409 body of a save refused by {@link TTarsWorkflowShareBlock}s. */
export type TTarsWorkflowShareBlockedError = {
  error: 'TARS_WORKFLOW_SHARE_NO_ACCESS';
  blocked: TTarsWorkflowShareBlock[];
};

/** A JSON value as pwc_tars records a tool's arguments. */
export type TTarsTraceJson =
  | string
  | number
  | boolean
  | null
  | TTarsTraceJson[]
  | { [key: string]: TTarsTraceJson };

/**
 * One record of a pwc_tars agent run's trace, exactly as its
 * `AgentEvent.to_trace()` persists it (`extra_content.trace` in the pwc_tars
 * chat, `trace` on every `/api/langflow-service/*` capability reply).
 */
export type TTarsTraceTurn = { type: 'turn'; turn: number };
export type TTarsTraceThinking = { type: 'thinking'; turn?: number; text: string };
export type TTarsTraceNote = { type: 'text'; turn?: number; text: string };
export type TTarsTraceToolCall = {
  type: 'tool_call';
  id: string;
  name: string;
  title?: string;
  input?: Record<string, TTarsTraceJson>;
  turn?: number;
  /** Set on a delegate's nested calls; they render under that tool's card. */
  parent_id?: string;
};
export type TTarsTraceToolResult = {
  type: 'tool_result';
  id: string;
  name: string;
  ok: boolean;
  /** Already clipped for display by pwc_tars. */
  output?: string;
  output_len_chars?: number;
  truncated?: boolean;
  duration_ms?: number;
  summary?: string;
  turn?: number;
  parent_id?: string;
};
export type TTarsTraceStatus = {
  type: 'status';
  kind: string;
  message: string;
  parent_id?: string;
};
export type TTarsTracePlanItem = { content?: string; status?: string };
export type TTarsTracePlan = { type: 'plan'; items: TTarsTracePlanItem[] };
export type TTarsTraceClarification = {
  type: 'clarification';
  question: string;
  options?: Record<string, string>[];
};
export type TTarsTraceError = { type: 'error'; message: string; error_code?: string };
export type TTarsTraceEntry =
  | TTarsTraceTurn
  | TTarsTraceThinking
  | TTarsTraceNote
  | TTarsTraceToolCall
  | TTarsTraceToolResult
  | TTarsTraceStatus
  | TTarsTracePlan
  | TTarsTraceClarification
  | TTarsTraceError;

/**
 * What a pwc_tars capability tool (`sql_agent`, `chart_agent`, `data_query`,
 * `table_task`) attaches to its tool call so the chat can show the nested
 * run the way pwc_tars's own chat does.
 */
export type TTarsTraceArtifact = {
  trace: TTarsTraceEntry[];
  mode?: string;
  model_name?: string;
  tokens?: { total?: number; prompt?: number; completion?: number };
  /** The final statement a SQL run executed, when pwc_tars reported one. */
  sql?: string;
  /** Set instead of `trace` by a directly called built-in tool (`tars_*`). */
  step?: TTarsToolStep;
  /** What a 情境設計師 tool call shows under itself. */
  designer?: TTarsDesignerCard;
  /**
   * Charts / files the nested run generated, already routed through
   * LibreChat's relay. Kept apart from the answer text so a later turn can
   * list them without reading them back out of a reply.
   */
  links?: TTarsGeneratedLink[];
  /**
   * The newest progress line of a call still running (e.g. which rows a table
   * task is on). Live-only: sent while the call works, never persisted.
   */
  progress?: string;
};

/** One chart or file a pwc_tars tool generated: `chart`, `file`, or what pwc_tars named it. */
export type TTarsGeneratedLink = { type: string; url: string };

/** One knowledge-base document a search drew from, for the card's source list. */
export type TTarsToolSource = {
  filename: string;
  /** How many retrieved chunks came from this file. */
  chunks: number;
  /** The start of the first chunk, so the user can see what was read. */
  excerpt?: string;
  /**
   * Signed relay link to the stored original, present only when the agent's
   * 參考資料下載 switch was on for the search. The relay re-checks the switch.
   */
  url?: string;
};

/**
 * What one directly called pwc_tars built-in tool reports for its card:
 * pwc_tars's own one-line summary plus what the user may want to open.
 */
export type TTarsToolStep = {
  /** pwc_tars tool name (`knowledge_search`, `sql_query`, ...). */
  tool: string;
  ok: boolean;
  /** pwc_tars's summary, e.g. `9 chunks` or `12 rows`. */
  summary?: string;
  sources?: TTarsToolSource[];
  /** Generated chart / file links, already routed through LibreChat's relay. */
  links?: TTarsGeneratedLink[];
  /** The output as the model read it, capped for display. */
  output?: string;
  truncated?: boolean;
  /** Display name of a plugin tool (`tars_tool_sdk` `display_name`). */
  title?: string;
  /**
   * The answer a plugin that ends the turn (`ends_turn`) wrote for the user.
   * pwc_tars shows it as the reply itself; LibreChat cannot end a turn from a
   * tool, so the card shows it verbatim and the model only adds a line.
   */
  answer?: string;
};

/**
 * What a reply could refer to, kept on the message. Ids and a count, never the text, so a
 * memory the user later edits or deletes does not live on in old messages or shared links.
 */
export interface TTarsMemoryRecall {
  ids: string[];
  /** Memories at recall time: each profile line counts as one. */
  count: number;
}
