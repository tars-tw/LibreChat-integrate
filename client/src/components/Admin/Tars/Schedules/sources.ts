import type {
  TTarsKnowledgeBaseDatasets,
  TTarsScheduleDatasetType,
  TTarsSchedule,
} from 'librechat-data-provider';
import type { Localize } from '../Knowledge/Detail/helpers';
import { boundFolderLabel, fileSystemLabel, websiteLabel } from '../Knowledge/Detail/helpers';
import { isStopped } from './helpers';

/** One website or document-group import of a knowledge base that a schedule can refresh. */
export interface ScheduleSource {
  /** `website:<id>` or `file_system:<link id>`: one group can be imported more than once. */
  key: string;
  type: Extract<TTarsScheduleDatasetType, 'website' | 'file_system'>;
  datasetId: string;
  /** The import a document-group schedule belongs to; pwc_tars needs it to tell imports apart. */
  associationId?: string;
  name: string;
  /** The website's address or the folder the group was imported from. */
  detail: string | null;
  /** The schedule already refreshing it, stopped ones included. */
  schedule: TTarsSchedule | null;
}

/** A running schedule says more about a source than a stopped one left beside it. */
const keepLive = (map: Map<string, TTarsSchedule>, key: string, schedule: TTarsSchedule) => {
  const current = map.get(key);
  if (current == null || (isStopped(current) && !isStopped(schedule))) {
    map.set(key, schedule);
  }
};

/**
 * The websites and document-group imports of one knowledge base, each with the
 * schedule that already refreshes it.
 *
 * A group's schedule is matched by its import, not by the group: when an import
 * is removed its schedule stays behind, still naming the group, and matching by
 * group let that leftover block every later import of it. Sources that can
 * still be scheduled come first.
 */
export const scheduleSources = (
  data: TTarsKnowledgeBaseDatasets,
  schedules: TTarsSchedule[],
  localize: Localize,
): ScheduleSource[] => {
  const byId = new Map<string, TTarsSchedule>();
  const byWebsite = new Map<string, TTarsSchedule>();
  const byImport = new Map<string, TTarsSchedule>();
  for (const schedule of schedules) {
    byId.set(schedule.id, schedule);
    if (schedule.dataset_type === 'website') {
      keepLive(byWebsite, schedule.dataset_id, schedule);
    } else if (schedule.dataset_type === 'file_system' && schedule.association_id != null) {
      keepLive(byImport, schedule.association_id, schedule);
    }
  }

  const websites: ScheduleSource[] = data.websites.map((site) => ({
    key: `website:${site.id}`,
    type: 'website',
    datasetId: site.id,
    name: websiteLabel(site),
    detail: site.url,
    schedule: byWebsite.get(site.id) ?? null,
  }));
  const groups: ScheduleSource[] = data.file_systems.map((link) => ({
    key: `file_system:${link.id}`,
    type: 'file_system',
    datasetId: link.dataset_file_system_id,
    associationId: link.id,
    name: fileSystemLabel(link),
    detail: boundFolderLabel(link, null, localize),
    schedule:
      (link.schedule_id != null ? byId.get(link.schedule_id) : undefined) ??
      byImport.get(link.id) ??
      null,
  }));

  const open: ScheduleSource[] = [];
  const taken: ScheduleSource[] = [];
  for (const source of [...websites, ...groups]) {
    (source.schedule == null ? open : taken).push(source);
  }
  return [...open, ...taken];
};
