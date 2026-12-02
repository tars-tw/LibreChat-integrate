/** Which schematic (EDA) screens a brain's `domain_functions` switches on. */
export interface TTarsEdaFeatures {
  /** 轉換紀錄 */
  records: boolean;
  /** 我的轉換規則 */
  rules: boolean;
  /** 電路圖檔案庫 */
  files: boolean;
}

/**
 * A saved agent whose schematic screens the user can open: one they may view that carries a
 * schematic tool. The server lists these, since the agent list hides each agent's tools.
 */
export interface TTarsEdaAgentOwner {
  /** The agent's id, which is the owner the screens are then asked for. */
  id: string;
  name: string;
  features: TTarsEdaFeatures;
}

/** How one conversion run recognised its pages. */
export interface TTarsEdaRecordStats {
  pages?: number;
  instances?: number;
  resolved?: number;
  unresolved?: number;
  engine_version?: string;
  rules_version?: string;
  recognition?: string;
}

/** One schematic-to-netlist run, as pwc_tars's `eda_conversion_record` keeps it. */
export interface TTarsEdaRecord {
  /** pwc_tars's 32-character hex id. */
  id: string;
  /** The brain the run belongs to; null when a saved agent owns it. */
  domain_id: number | null;
  /** The saved agent the run belongs to, which the row is then reached through. */
  agent_id?: string | null;
  conversation_id: string | null;
  source_pdf_path: string | null;
  /** Zero-based pages converted; null when the whole document was. */
  page_indices: number[] | null;
  result_zip_path: string | null;
  result_stats: TTarsEdaRecordStats | null;
  error_summary: string | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string | null;
  /** Only whoever ran the conversion and admins may delete it; absent from an older pwc_tars. */
  can_delete?: boolean;
}

/** A file in a brain's, or a saved agent's, schematic library (電路圖檔案庫). */
export interface TTarsEdaFile {
  /** pwc_tars's 32-character hex id. */
  id: string;
  /** The brain the file belongs to; null when a saved agent owns it. */
  domain_id: number | null;
  /** The saved agent the file belongs to, which the row is then reached through. */
  agent_id?: string | null;
  filename: string;
  extension: string;
  size: number;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string | null;
  /** Only the uploader and admins may delete. */
  can_delete: boolean;
}

export interface TTarsEdaFileUpload {
  saved: TTarsEdaFile[];
  /** Files whose bytes the library already held, returned as the existing rows. */
  already_kept: TTarsEdaFile[];
}

export type TTarsEdaRuleSource = 'builtin' | 'marker' | 'library';

export interface TTarsEdaRuleVersion {
  version: number;
  note?: string;
}

/** One recognition rule in the catalog, with this user's switch. */
export interface TTarsEdaRule {
  rule: string;
  source: TTarsEdaRuleSource;
  name: string;
  cellname?: string;
  category: { brand?: string; kind?: string; style?: string };
  description?: string;
  enabled: boolean;
  default_enabled?: boolean;
  reorderable?: boolean;
  position?: number | null;
  enabled_version?: number | null;
  latest_version?: number | null;
  versions?: TTarsEdaRuleVersion[];
  update_available?: boolean;
  users_enabled?: number;
  created_by_name?: string | null;
  /** pwc_tars static path of the example picture; LibreChat signs it into `example_link`. */
  example_url?: string | null;
  example_link?: string | null;
}

export interface TTarsEdaRuleCatalog {
  items: TTarsEdaRule[];
  labels: {
    brands?: Record<string, string>;
    styles?: Record<string, string>;
    kinds?: Record<string, string>;
    style_order?: string[];
    kind_order?: string[];
  };
  order?: string[];
}

/** The user's recognition order: rule ids, first match wins. */
export interface TTarsEdaRuleOrder {
  order: string[];
  is_default: boolean;
  explain?: string;
}

export type TTarsEdaJobState =
  | 'queued'
  | 'running'
  | 'done'
  | 'failed'
  | 'interrupted'
  | 'error'
  | 'cancelled';

/** A background job of the engine's queue (impact check, baseline, order advice). */
export interface TTarsEdaJob<TResult = unknown> {
  id: string;
  kind?: string;
  state: TTarsEdaJobState;
  done?: number;
  total?: number;
  message?: string;
  result?: TResult | null;
}

/** The impact check (影響檢查) report for a job. */
export interface TTarsEdaGateReport extends TTarsEdaJob {
  accepted?: boolean;
  text?: string;
  verdict?: string;
  pages_checked?: number;
}

export interface TTarsEdaOrderAdvice {
  ok: boolean;
  pages: number;
  current_order: string[];
  suggested_order: string[];
  same: boolean;
  pairs: Array<{
    a: string;
    b: string;
    a_name?: string;
    b_name?: string;
    overlap?: number;
    first: string;
    reason?: string;
  }>;
  would_change: Array<{
    document: string;
    page: number;
    id: string;
    now?: string;
    suggested?: string;
    answer?: string;
  }>;
  errors: Array<{ document: string; page: number; error: string }>;
}

/** A document of the validation corpus (驗證資料) and its baseline job. */
export interface TTarsEdaCorpusDocument {
  document: string;
  name: string;
  pages: number;
  page_list: number[] | null;
  enabled: boolean;
  pending?: boolean;
  accepted_by_name?: string | null;
  accepted_at?: string | null;
  baseline_job?: {
    job: string;
    state: TTarsEdaJobState;
    done?: number;
    total?: number;
    message?: string;
    failed_pages?: number[];
  };
}

export interface TTarsEdaCorpus {
  documents: TTarsEdaCorpusDocument[];
  pages_total: number;
}

export interface TTarsEdaTruthSummary {
  total?: number;
  structural?: number;
  by_category?: Record<string, number>;
}

/** A corrected page (正確答案) kept as the truth for its document page. */
export interface TTarsEdaTruth {
  document: string;
  name: string;
  page: number;
  created?: string;
  user_name?: string | null;
  summary?: TTarsEdaTruthSummary;
  match_score?: number | null;
  enabled: boolean;
  file_name?: string;
  note?: string;
  history?: number;
}

export interface TTarsEdaTruthFinding {
  text: string;
  category_zh?: string;
}

/** A truth compared with the engine's own output, before or after it is saved. */
export interface TTarsEdaTruthView extends TTarsEdaTruth {
  findings?: TTarsEdaTruthFinding[];
  more?: number;
  cause_note?: string;
  saved?: boolean;
  replaces?: { user_name?: string | null; created?: string } | null;
}

export interface TTarsEdaTruthVersion {
  stamp: string;
  created?: string;
  user_name?: string | null;
  file_name?: string;
  summary?: TTarsEdaTruthSummary;
  note?: string;
}

export interface TTarsEdaDocument {
  sha256: string;
  short?: string;
  name: string;
  page_count?: number;
}

/** A component answer a user gave in the review tool. */
export interface TTarsEdaAnswer {
  /** `page<N>` */
  page: string;
  id: string;
  cellname: string;
  author_name?: string | null;
  created?: string;
  note?: string;
}

export interface TTarsEdaAnswers {
  total: number;
  by_cellname: Record<string, number>;
  answers: TTarsEdaAnswer[];
}

/** A rules command's arguments, relayed to pwc_tars's engine as they are. */
export type TTarsEdaRuleArgs = Record<string, unknown>;
