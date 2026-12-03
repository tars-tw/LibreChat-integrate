import type {
  TTarsKnowledgeBaseDatasets,
  TTarsDatasetFileSystemLink,
  TTarsDatasetWebsite,
  TTarsSchedule,
} from 'librechat-data-provider';
import { scheduleSources } from '../sources';

const localize = ((key: string) => key) as Parameters<typeof scheduleSources>[2];

const website = (id: string, name: string): TTarsDatasetWebsite =>
  ({ id, name, url: `https://${id}.example` }) as TTarsDatasetWebsite;

const groupImport = (
  id: string,
  groupId: string,
  extra: Partial<TTarsDatasetFileSystemLink> = {},
): TTarsDatasetFileSystemLink =>
  ({
    id,
    dataset_file_system_id: groupId,
    name: `${groupId}-${id}`,
    directory_path: `/${id}`,
    schedule_id: null,
    ...extra,
  }) as TTarsDatasetFileSystemLink;

const schedule = (id: string, extra: Partial<TTarsSchedule>): TTarsSchedule =>
  ({
    id,
    dataset_type: 'file_system',
    dataset_id: 'group',
    association_id: null,
    last_status: 'success',
    ...extra,
  }) as TTarsSchedule;

const datasets = (
  websites: TTarsDatasetWebsite[],
  fileSystems: TTarsDatasetFileSystemLink[],
): TTarsKnowledgeBaseDatasets =>
  ({ websites, file_systems: fileSystems }) as TTarsKnowledgeBaseDatasets;

describe('scheduleSources', () => {
  it('leaves an import free when only a removed import of the same group was scheduled', () => {
    const sources = scheduleSources(
      datasets([], [groupImport('current', 'group')]),
      [schedule('leftover', { dataset_id: 'group', association_id: null, last_status: 'stopped' })],
      localize,
    );

    expect(sources).toHaveLength(1);
    expect(sources[0]).toMatchObject({
      key: 'file_system:current',
      datasetId: 'group',
      associationId: 'current',
      detail: '/current',
      schedule: null,
    });
  });

  it('tells two imports of one group apart', () => {
    const sources = scheduleSources(
      datasets([], [groupImport('a', 'group'), groupImport('b', 'group')]),
      [schedule('s1', { association_id: 'b' })],
      localize,
    );

    expect(sources.map((source) => [source.key, source.schedule?.id ?? null])).toEqual([
      ['file_system:a', null],
      ['file_system:b', 's1'],
    ]);
  });

  it('matches an import by its own schedule id when the listing has no import on the schedule', () => {
    const sources = scheduleSources(
      datasets([], [groupImport('a', 'group', { schedule_id: 's1' })]),
      [schedule('s1', { association_id: null })],
      localize,
    );

    expect(sources[0].schedule?.id).toBe('s1');
  });

  it('prefers a live schedule over a stopped one left on the same website', () => {
    const sources = scheduleSources(
      datasets([website('w', 'Site')], []),
      [
        schedule('old', { dataset_type: 'website', dataset_id: 'w', last_status: 'stopped' }),
        schedule('live', { dataset_type: 'website', dataset_id: 'w', last_status: 'success' }),
        schedule('older', { dataset_type: 'website', dataset_id: 'w', last_status: 'stopped' }),
      ],
      localize,
    );

    expect(sources[0].schedule?.id).toBe('live');
  });

  it('lists sources that can still be scheduled first', () => {
    const sources = scheduleSources(
      datasets([website('taken', 'Taken'), website('free', 'Free')], [groupImport('g', 'group')]),
      [schedule('s', { dataset_type: 'website', dataset_id: 'taken' })],
      localize,
    );

    expect(sources.map((source) => source.key)).toEqual([
      'website:free',
      'file_system:g',
      'website:taken',
    ]);
  });

  it('names the whole source when an import bound no folder', () => {
    const sources = scheduleSources(
      datasets([], [groupImport('g', 'group', { directory_path: null })]),
      [],
      localize,
    );

    expect(sources[0].detail).toBe('com_ui_tars_kb_ds_whole_source');
  });
});
