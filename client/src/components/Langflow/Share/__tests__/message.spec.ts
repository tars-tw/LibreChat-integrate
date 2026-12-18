import { readWorkflowShareRequest, WORKFLOW_MESSAGE_SOURCE } from '../message';

const ORIGIN = 'http://localhost:7860';
const PROJECT_ID = '36CAA181-5172-4D37-9EB9-3ACED42E82C1';
const frame = {} as Window;

const eventOf = (data: unknown, overrides: Partial<Pick<MessageEvent, 'origin' | 'source'>> = {}) =>
  ({ data, origin: ORIGIN, source: frame, ...overrides }) as Pick<
    MessageEvent,
    'data' | 'origin' | 'source'
  >;

const shareMessage = {
  source: WORKFLOW_MESSAGE_SOURCE,
  type: 'share-project',
  projectId: PROJECT_ID,
  projectName: '  Milk Project ',
};

describe('readWorkflowShareRequest', () => {
  it('reads a share request from the Workflow iframe on Langflow’s origin', () => {
    expect(readWorkflowShareRequest(eventOf(shareMessage), ORIGIN, frame)).toEqual({
      projectId: PROJECT_ID.toLowerCase(),
      projectName: 'Milk Project',
    });
  });

  it('ignores another window, another origin and a missing iframe', () => {
    expect(
      readWorkflowShareRequest(eventOf(shareMessage, { source: {} as Window }), ORIGIN, frame),
    ).toBeNull();
    expect(
      readWorkflowShareRequest(
        eventOf(shareMessage, { origin: 'http://evil.test' }),
        ORIGIN,
        frame,
      ),
    ).toBeNull();
    expect(readWorkflowShareRequest(eventOf(shareMessage), ORIGIN, null)).toBeNull();
  });

  it('ignores other messages and a project id that is not a UUID', () => {
    expect(readWorkflowShareRequest(eventOf('hello'), ORIGIN, frame)).toBeNull();
    expect(
      readWorkflowShareRequest(eventOf({ ...shareMessage, type: 'other' }), ORIGIN, frame),
    ).toBeNull();
    expect(
      readWorkflowShareRequest(eventOf({ ...shareMessage, source: 'x' }), ORIGIN, frame),
    ).toBeNull();
    expect(
      readWorkflowShareRequest(eventOf({ ...shareMessage, projectId: '../x' }), ORIGIN, frame),
    ).toBeNull();
  });

  it('keeps a request without a usable name, which the dialog fills in from Langflow', () => {
    expect(
      readWorkflowShareRequest(eventOf({ ...shareMessage, projectName: 42 }), ORIGIN, frame),
    ).toEqual({ projectId: PROJECT_ID.toLowerCase(), projectName: '' });
  });
});
