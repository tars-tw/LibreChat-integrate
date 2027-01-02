import {
  tarsCapabilityNoteSchema,
  tarsScenarioDesignerConfigSchema,
} from 'librechat-data-provider';
import type { TTarsCapabilityNote } from 'librechat-data-provider';
import {
  TARS_CAPABILITY_NOTES,
  TARS_MANUAL_FLOW_NOTES,
  TARS_FLOW_BUILDING_NOTES,
  formatCapabilityNotes,
  resolveCapabilityNotes,
} from './notes';

const config = (overrides: object = {}) => tarsScenarioDesignerConfigSchema.parse(overrides);

describe('capability notes', () => {
  it('ships notes that are well formed and uniquely named', () => {
    for (const flowNotes of [TARS_MANUAL_FLOW_NOTES, TARS_FLOW_BUILDING_NOTES]) {
      const notes = [...TARS_CAPABILITY_NOTES, ...flowNotes];
      for (const note of notes) {
        expect(tarsCapabilityNoteSchema.safeParse(note).success).toBe(true);
      }
      const ids = notes.map((note) => note.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('lets a deployment replace a shipped note by id and add its own after them', () => {
    const corrected: TTarsCapabilityNote = {
      id: 'workflow-outlook',
      kind: 'unsupported',
      statement: '這個部署沒有 Microsoft 365',
    };
    const added: TTarsCapabilityNote = {
      id: 'site-erp',
      kind: 'manual',
      statement: 'ERP 走內網，要先開防火牆',
    };
    const notes = resolveCapabilityNotes(config({ notes: [added, corrected] }));

    expect(notes).toHaveLength(TARS_CAPABILITY_NOTES.length + TARS_MANUAL_FLOW_NOTES.length + 1);
    expect(notes.find((note) => note.id === 'workflow-outlook')).toEqual(corrected);
    expect(notes[notes.length - 1]).toEqual(added);
  });

  it('never shows the model where a note was established', () => {
    const text = formatCapabilityNotes(resolveCapabilityNotes(config()));
    expect(text).toContain('[schedule-identity]');
    expect(text).not.toContain('dispatcher.py');
    expect(text).toContain('unknown');
  });

  it('says flows are built by hand until the deployment lets the designer build them', () => {
    const kindOf = (notes: TTarsCapabilityNote[], id: string) =>
      notes.find((note) => note.id === id)?.kind;
    const manual = resolveCapabilityNotes(config());
    const building = resolveCapabilityNotes(config({ flows: { enabled: true } }));

    expect(kindOf(manual, 'workflow-build')).toBe('manual');
    expect(kindOf(manual, 'schedule-identity')).toBe('unsupported');
    expect(kindOf(building, 'workflow-build')).toBe('supported');
    expect(kindOf(building, 'schedule-identity')).toBeUndefined();
    expect(kindOf(building, 'schedule-owner-identity')).toBe('limit');
    expect(kindOf(building, 'schedule-shared-identity')).toBe('unsupported');
  });
});
