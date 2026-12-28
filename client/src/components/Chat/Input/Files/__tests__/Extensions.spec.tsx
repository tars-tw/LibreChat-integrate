import React from 'react';
import { RecoilRoot, useRecoilState } from 'recoil';
import userEvent from '@testing-library/user-event';
import { act, render, screen } from '@testing-library/react';
import { Constants, AgentCapabilities, getCustomFileType } from 'librechat-data-provider';
import type { TEphemeralAgent } from 'librechat-data-provider';
import type { ExtendedFile } from '~/common';
import { ephemeralAgentByConvoId } from '~/store';
import ExtensionNotice from '../Extensions';

let mockCanRunCode = true;
let mockCapabilities: string[] = [];
let mockAgentTools: string[] | undefined = [];
let mockEndpoints: object | undefined = {};
let mockRoles: Record<string, object | null> = {};
let mockPreviewTokens: number | undefined;

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, params?: { files?: string }) =>
    params?.files ? `${key} ${params.files}` : key,
  useHasAccess: () => mockCanRunCode,
  useAuthContext: () => ({ user: { role: 'USER' }, roles: mockRoles }),
  useGetAgentsConfig: () => ({
    agentsConfig: { capabilities: mockCapabilities },
    endpointsConfig: mockEndpoints,
  }),
  useAgentCapabilities: jest.requireActual('~/hooks/Agents/useAgentCapabilities').default,
  useAgentToolPermissions: jest.requireActual('~/hooks/Agents/useAgentToolPermissions').default,
}));

jest.mock('~/data-provider', () => ({
  useGetFileConfig: () => ({ data: { extensionPreviewTokens: mockPreviewTokens } }),
  useGetAgentByIdQuery: () => ({ data: { id: 'agent_saved', tools: mockAgentTools } }),
}));

jest.mock('~/Providers', () => ({ useAgentsMapContext: () => undefined }));

const CONVERSATION = 'convo';
const NEW_CHAT = Constants.NEW_CONVO as string;
const TEXT = 'com_ui_tars_extension_';
const TURNED_ON = `${TEXT}code_on`;
const ENABLE = `${TEXT}enable_code`;

const attached = (filename: string, overrides: Partial<ExtendedFile> = {}): ExtendedFile => ({
  file_id: filename,
  filename,
  size: 10,
  progress: 1,
  type: getCustomFileType('s2p'),
  file: new File(['x'], filename),
  ...overrides,
});

let agent: TEphemeralAgent | null;
let setAgent: (next: TEphemeralAgent | null) => void;
function AgentProbe({ conversationId }: { conversationId: string }) {
  [agent, setAgent] = useRecoilState(ephemeralAgentByConvoId(conversationId));
  return null;
}

interface Chat {
  agentId?: string;
  conversationId?: string;
  switches?: TEphemeralAgent;
}

function renderNotice(files: ExtendedFile[], chat: Chat = {}) {
  const { agentId, conversationId = CONVERSATION, switches } = chat;
  const tree = (current: ExtendedFile[]) => (
    <React.StrictMode>
      <RecoilRoot
        initializeState={({ set }) =>
          switches && set(ephemeralAgentByConvoId(conversationId), switches)
        }
      >
        <AgentProbe conversationId={conversationId} />
        <ExtensionNotice
          files={new Map(current.map((file) => [file.file_id, file]))}
          agentId={agentId}
          conversationId={conversationId}
        />
      </RecoilRoot>
    </React.StrictMode>
  );
  const { rerender, unmount } = render(tree(files));
  return { unmount, attach: (next: ExtendedFile[]) => rerender(tree(next)) };
}

const flipSwitch = (value: boolean) =>
  act(() => setAgent({ ...agent, execute_code: value } as TEphemeralAgent));

beforeEach(() => {
  mockCanRunCode = true;
  mockCapabilities = [AgentCapabilities.execute_code];
  mockAgentTools = [];
  mockPreviewTokens = undefined;
  mockEndpoints = {};
  mockRoles = { USER: {} };
});

describe('ExtensionNotice', () => {
  it('turns code execution on for files without text and says why', () => {
    renderNotice([attached('a.s2p'), attached('b.s2p')], { switches: { web_search: true } });

    expect(agent).toEqual({ web_search: true, execute_code: true });
    expect(screen.getByRole('status')).toHaveTextContent(TURNED_ON);
    expect(
      screen.getByText(`${TEXT}code_on_read a.s2pcom_ui_tars_audit_trace_list_separatorb.s2p`),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: ENABLE })).not.toBeInTheDocument();
  });

  it('turns it on for text longer than the preview, and stays quiet for a short one', () => {
    mockPreviewTokens = 10;
    const { attach } = renderNotice([attached('short.s2p', { text: 'x'.repeat(40) })]);
    expect(agent?.execute_code).toBeUndefined();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    attach([
      attached('short.s2p', { text: 'x'.repeat(40) }),
      attached('long.s2p', { text: 'x'.repeat(41) }),
    ]);
    expect(agent?.execute_code).toBe(true);
    expect(screen.getByText(`${TEXT}code_on_full long.s2p`)).toBeInTheDocument();
    expect(screen.queryByText(/short/)).not.toBeInTheDocument();
  });

  it('does not claim a file attached from the library is unreadable', () => {
    renderNotice([attached('library.s2p', { file: undefined })]);

    expect(agent?.execute_code).toBe(true);
    expect(screen.getByText(`${TEXT}code_on_full library.s2p`)).toBeInTheDocument();
  });

  it('says nothing when the user already had it on, and leaves it to them to turn off', () => {
    renderNotice([attached('a.s2p')], { switches: { execute_code: true } });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    flipSwitch(false);
    expect(agent?.execute_code).toBe(false);
    expect(screen.getByText(`${TEXT}needs_code a.s2p`)).toBeInTheDocument();
  });

  it('keeps it off once the user turns it off, with a button to turn it on again', async () => {
    renderNotice([attached('a.s2p')], { conversationId: NEW_CHAT });
    flipSwitch(false);

    expect(agent?.execute_code).toBe(false);
    expect(screen.queryByText(TURNED_ON)).not.toBeInTheDocument();
    expect(screen.getByText(`${TEXT}needs_code a.s2p`)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: ENABLE }));
    expect(agent?.execute_code).toBe(true);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('turns it on again for another file', () => {
    const { attach } = renderNotice([attached('a.s2p')]);
    flipSwitch(false);

    attach([attached('a.s2p'), attached('b.s2p')]);
    expect(agent?.execute_code).toBe(true);
    expect(screen.getByText(TURNED_ON)).toBeInTheDocument();
  });

  it.each([
    ['does not leave it on for the next new chat', NEW_CHAT, false],
    ['leaves it on for the rest of an open chat', CONVERSATION, true],
  ])('%s once the files leave the composer', (_case, conversationId, expected) => {
    const { attach } = renderNotice([attached('a.s2p')], { conversationId });
    expect(agent?.execute_code).toBe(true);

    attach([]);
    expect(agent?.execute_code).toBe(expected);
  });

  it('leaves a new chat alone where the user had it on', () => {
    const { attach } = renderNotice([attached('a.s2p')], {
      conversationId: NEW_CHAT,
      switches: { execute_code: true },
    });
    attach([]);
    expect(agent?.execute_code).toBe(true);
  });

  it('keeps the switches of a replayed turn and only offers the button', () => {
    renderNotice([attached('a.s2p')], { switches: { tars_replay_of: 'message' } });

    expect(agent?.execute_code).toBeUndefined();
    expect(screen.getByRole('button', { name: ENABLE })).toBeInTheDocument();
  });

  it.each([
    ['role', () => (mockCanRunCode = false), undefined],
    ['capability', () => (mockCapabilities = []), undefined],
    ['agent', () => (mockAgentTools = ['web_search']), 'agent_saved'],
  ])('warns when the %s does not allow code', (reason, arrange, agentId) => {
    arrange();
    renderNotice([attached('a.s2p'), attached('long.s2p', { text: 'x'.repeat(100_000) })], {
      agentId,
    });

    const warning = screen.getByRole('alert');
    expect(warning).toHaveTextContent(`${TEXT}no_code_read a.s2p`);
    expect(warning).toHaveTextContent(`${TEXT}no_code_full long.s2p`);
    expect(warning).toHaveTextContent(`${TEXT}no_code_${reason}`);
    expect(agent?.execute_code).toBeUndefined();
    expect(screen.queryByRole('button', { name: ENABLE })).not.toBeInTheDocument();
  });

  it('stays quiet for a saved agent that has the tool', () => {
    mockAgentTools = ['execute_code'];
    renderNotice([attached('a.s2p')], { agentId: 'agent_saved' });

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(agent?.execute_code).toBeUndefined();
  });

  it.each([
    ['the endpoints', () => (mockEndpoints = undefined), undefined],
    ['the role', () => (mockRoles = { USER: null }), undefined],
    ['the agent', () => (mockAgentTools = undefined), 'agent_saved'],
  ])('neither warns nor switches before %s is loaded', (_case, arrange, agentId) => {
    mockCanRunCode = false;
    arrange();
    if (agentId) {
      mockCanRunCode = true;
    }
    renderNotice([attached('a.s2p')], { agentId });

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(agent?.execute_code).toBeUndefined();
  });

  it.each([
    ['how to turn it off while it is on', true, `${TEXT}code_on_help`],
    ['what it does while it is off', false, `${TEXT}code_help`],
  ])('explains %s on click', async (_case, isOn, help) => {
    renderNotice([attached('a.s2p')]);
    if (!isOn) {
      flipSwitch(false);
    }
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_tars_field_help' }));
    expect(await screen.findByText(help)).toBeInTheDocument();
  });

  it('ignores built-in formats and uploads still under way', () => {
    renderNotice([attached('a.txt', { type: 'text/plain' }), attached('b.s2p', { progress: 0.5 })]);

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(agent?.execute_code).toBeUndefined();
  });
});
