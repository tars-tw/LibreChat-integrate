import React from 'react';
import { AxiosError, AxiosHeaders } from 'axios';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import TarsSourceAnchor from '../TarsSourceAnchor';

const mockGetFile = jest.fn();
const mockShowToast = jest.fn();
const mockTriggerDownload = jest.fn();

jest.mock('librechat-data-provider', () => ({
  ...jest.requireActual('librechat-data-provider'),
  dataService: { getTarsSourceFile: (link: string) => mockGetFile(link) },
}));
jest.mock('~/Providers/MessagePartsHostContext', () => ({
  useMessagePartsHost: () => ({ useToast: () => mockShowToast }),
}));
jest.mock('~/utils', () => ({
  ...jest.requireActual('~/utils'),
  triggerDownload: (target: string, filename: string) => mockTriggerDownload(target, filename),
}));
jest.mock('~/hooks', () => ({ useLocalize: () => (key: string) => key }));

const LINK = '/api/tars/kb-files/agent_hr/kb1/d1?sig=abc';
const NAME = 'XX公司人力資源管理辦法（臺灣）.docx';
const TEXT = '辦法';

const refusal = (status: number) =>
  new AxiosError('refused', String(status), undefined, undefined, {
    status,
    statusText: '',
    data: null,
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

const click = () => fireEvent.click(screen.getByRole('link', { name: '辦法' }));

beforeAll(() => {
  URL.createObjectURL = jest.fn(() => 'blob:file');
});

beforeEach(() => {
  jest.clearAllMocks();
  render(<TarsSourceAnchor href={LINK}>{TEXT}</TarsSourceAnchor>);
});

describe('TarsSourceAnchor', () => {
  it('fetches the file as the signed-in user and saves it under the name the relay sends', async () => {
    mockGetFile.mockResolvedValue({
      data: new Blob(['x']),
      headers: {
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(NAME)}`,
      },
    });

    click();

    await waitFor(() => expect(mockTriggerDownload).toHaveBeenCalledWith('blob:file', NAME));
    expect(mockGetFile).toHaveBeenCalledWith(LINK);
    expect(mockShowToast).not.toHaveBeenCalled();
  });

  it('falls back to the linked text for the name', async () => {
    mockGetFile.mockResolvedValue({ data: new Blob(['x']), headers: {} });
    click();
    await waitFor(() => expect(mockTriggerDownload).toHaveBeenCalledWith('blob:file', '辦法'));
  });

  it.each([
    [403, 'com_ui_tars_source_download_denied'],
    [404, 'com_ui_tars_source_download_missing'],
    [502, 'com_ui_download_error'],
  ])('says why a %s download failed', async (status, key) => {
    mockGetFile.mockRejectedValue(refusal(status));
    click();
    await waitFor(() =>
      expect(mockShowToast).toHaveBeenCalledWith({ status: 'error', message: key }),
    );
    expect(mockTriggerDownload).not.toHaveBeenCalled();
  });
});
