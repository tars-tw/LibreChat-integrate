import type { TTarsSchedule } from 'librechat-data-provider';
import {
  inView,
  countViews,
  lastResult,
  sourceName,
  cadenceText,
  creatorText,
  durationText,
  sortSchedules,
  scheduleState,
  scheduleMessage,
} from '../helpers';

const schedule = (id: string, extra: Partial<TTarsSchedule> = {}): TTarsSchedule =>
  ({
    id,
    dataset_type: 'website',
    dataset_id: `${id}-dataset`,
    dataset_name: id,
    association_id: null,
    directory_path: null,
    last_status: 'success',
    next_execute_time: null,
    last_execute_time: null,
    ...extra,
  }) as TTarsSchedule;

const localize = ((key: string, params?: Record<string, string>) =>
  params != null ? `${key} ${Object.values(params).join(' ')}` : key) as Parameters<
  typeof cadenceText
>[0];

describe('scheduleState', () => {
  it('marks a document-group schedule no import points at as having lost its source', () => {
    expect(scheduleState(schedule('g', { dataset_type: 'file_system' }))).toBe('orphan');
    expect(
      scheduleState(schedule('g', { dataset_type: 'file_system', association_id: 'link' })),
    ).toBe('active');
  });

  it('does not call a group schedule orphaned when the listing carries no import field at all', () => {
    const { association_id: _omitted, ...withoutImport } = schedule('g', {
      dataset_type: 'file_system',
    });
    expect(scheduleState(withoutImport as TTarsSchedule)).toBe('active');
  });

  it('marks a schedule whose website is gone by the name pwc_tars gives it', () => {
    expect(scheduleState(schedule('w', { dataset_name: '未知網站' }))).toBe('orphan');
  });

  it('reads running and stopped from last_status', () => {
    expect(scheduleState(schedule('r', { last_status: 'running' }))).toBe('running');
    expect(scheduleState(schedule('s', { last_status: 'stopped' }))).toBe('stopped');
    expect(scheduleState(schedule('i', { last_status: 'initial' }))).toBe('active');
  });
});

describe('lastResult', () => {
  it('keeps the outcome of a schedule stopped by its end time', () => {
    expect(lastResult(schedule('s', { last_status: 'stopped', result_status: 'success' }))).toBe(
      'success',
    );
  });

  it('has no outcome for a schedule that never finished a run', () => {
    expect(lastResult(schedule('s', { last_status: 'initial' }))).toBeNull();
    expect(
      lastResult(schedule('s', { last_status: 'stopped', result_status: 'stopped' })),
    ).toBeNull();
  });
});

describe('sortSchedules', () => {
  it('puts running, then active by next run, then stopped and orphaned by last run', () => {
    const sorted = sortSchedules([
      schedule('orphan', { dataset_name: '未知網站', last_execute_time: '2026-12-02T10:00:00' }),
      schedule('stopped-old', { last_status: 'stopped', last_execute_time: '2026-01-01T10:00:00' }),
      schedule('active-late', { next_execute_time: '2026-12-20T10:00:00' }),
      schedule('active-none'),
      schedule('stopped-new', { last_status: 'stopped', last_execute_time: '2026-11-01T10:00:00' }),
      schedule('active-soon', { next_execute_time: '2026-12-04T10:00:00' }),
      schedule('running', { last_status: 'running' }),
    ]);

    expect(sorted.map((item) => item.id)).toEqual([
      'running',
      'active-soon',
      'active-late',
      'active-none',
      'stopped-new',
      'stopped-old',
      'orphan',
    ]);
  });
});

describe('sourceName', () => {
  it('drops the folder pwc_tars appends to a document group, which the row shows apart', () => {
    expect(
      sourceName(
        schedule('g', {
          dataset_type: 'file_system',
          dataset_name: 'SFTP_Demo（/upload/a）',
          directory_path: '/upload/a',
        }),
      ),
    ).toBe('SFTP_Demo');
    expect(sourceName(schedule('w', { dataset_name: 'Site' }))).toBe('Site');
  });
});

describe('cadenceText', () => {
  it('reads a single unit as a word and anything else as every N units', () => {
    expect(cadenceText(localize, 1, 'week')).toBe('com_ui_tars_sched_weekly');
    expect(cadenceText(localize, 2, 'day')).toBe(
      'com_ui_tars_sched_every 2 com_ui_tars_sched_unit_day',
    );
  });
});

describe('countViews', () => {
  const now = Date.parse('2026-12-03T10:00:00');

  it('counts a schedule in every slice it belongs to', () => {
    const counts = countViews(
      [
        schedule('soon', { next_execute_time: '2026-12-03T20:00:00' }),
        schedule('later', { next_execute_time: '2026-12-10T10:00:00' }),
        schedule('failed', { last_status: 'failed', next_execute_time: '2026-12-03T12:00:00' }),
        schedule('stopped', { last_status: 'stopped', result_status: 'failed' }),
        schedule('orphan', { dataset_name: '未知網站' }),
      ],
      now,
    );

    expect(counts).toEqual({ all: 5, active: 3, soon: 2, failed: 2, stopped: 1, orphan: 1 });
  });

  it('does not count an overdue next run as within 24 hours', () => {
    const overdue = schedule('late', { next_execute_time: '2026-12-03T09:00:00' });
    expect(inView(overdue, 'soon', now)).toBe(false);
    expect(inView(overdue, 'active', now)).toBe(true);
    expect(inView(overdue, 'all', now)).toBe(true);
  });
});

describe('scheduleMessage', () => {
  it("reads the stop code as a sentence and drops a crawl failure's category", () => {
    expect(scheduleMessage(localize, 'stop_scheduled_job')).toBe('com_ui_tars_sched_msg_stopped');
    expect(scheduleMessage(localize, 'timeout: 網站回應逾時，請稍後再試')).toBe(
      '網站回應逾時，請稍後再試',
    );
    expect(scheduleMessage(localize, '同步失敗：Connection reset')).toBe(
      '同步失敗：Connection reset',
    );
    expect(scheduleMessage(localize, '  ')).toBeNull();
    expect(scheduleMessage(localize, null)).toBeNull();
  });
});

describe('creatorText', () => {
  it('names the creator, a deleted account, or nothing from an older pwc_tars', () => {
    expect(creatorText(localize, { created_by: 'u1', created_by_name: '卓芝吟' })).toBe('卓芝吟');
    expect(creatorText(localize, { created_by: 'u1', created_by_name: null })).toBe(
      'com_ui_tars_sched_creator_deleted',
    );
    expect(creatorText(localize, { created_by: 'u1' })).toBeNull();
    expect(creatorText(localize, { created_by: null, created_by_name: null })).toBeNull();
  });
});

describe('durationText', () => {
  it('reads seconds, minutes and hours', () => {
    expect(durationText(localize, 12.4)).toBe('com_ui_tars_sched_duration_seconds 12');
    expect(durationText(localize, 185)).toBe('com_ui_tars_sched_duration_minutes 3 5');
    expect(durationText(localize, 7260)).toBe('com_ui_tars_sched_duration_hours 2 1');
    expect(durationText(localize, null)).toBeNull();
  });
});
