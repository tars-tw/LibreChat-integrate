const express = require('express');
const request = require('supertest');
const { Readable } = require('stream');

const mockConfig = { config: { tars: {} } };

jest.mock('~/server/middleware', () => ({
  configMiddleware: (req, _res, next) => {
    req.config = mockConfig;
    next();
  },
}));
jest.mock('~/server/services/Tars/attachments', () => ({
  findTarsAttachment: jest.fn(),
  openTarsAttachment: jest.fn(),
}));

const { signTarsFileRefs } = require('@librechat/api');
const { findTarsAttachment, openTarsAttachment } = require('~/server/services/Tars/attachments');
const filesRouter = require('./files');

const FILE = { file_id: 'zip-1', filename: '附件.zip', bytes: 2048, source: 'local' };

const app = express().use('/api/tars/files', filesRouter);

const mcpPath = () =>
  signTarsFileRefs([{ id: FILE.file_id, filename: FILE.filename }], 'u1', 'mcp')[0].path;

describe('GET /api/tars/files/:fileId for an MCP tool', () => {
  const env = { ...process.env };

  beforeEach(() => {
    process.env.TARS_AUTH_URL = 'http://tars.test';
    process.env.JWT_SECRET = 'files-route-secret';
    mockConfig.config.tars = {};
    findTarsAttachment.mockReset().mockResolvedValue(FILE);
    openTarsAttachment.mockReset().mockImplementation(async () => Readable.from(['zip bytes']));
  });

  afterAll(() => {
    process.env = env;
  });

  it("streams the signed owner's file, whatever its type", async () => {
    const res = await request(app).get(mcpPath());

    expect(res.status).toBe(200);
    expect(Buffer.from(res.body).toString()).toBe('zip bytes');
    expect(findTarsAttachment).toHaveBeenCalledWith('zip-1', 'u1');
    expect(openTarsAttachment).toHaveBeenCalledWith(expect.anything(), FILE);
  });

  it('holds it to tars.mcpFileInputs.maxBytes from librechat.yaml', async () => {
    mockConfig.config.tars = { mcpFileInputs: { maxBytes: 1024 } };

    expect((await request(app).get(mcpPath())).status).toBe(413);
    expect(openTarsAttachment).not.toHaveBeenCalled();
  });

  it('answers a storage failure with a 500 instead of leaving the request open', async () => {
    openTarsAttachment.mockRejectedValue(new Error('gone'));

    expect((await request(app).get(mcpPath())).status).toBe(500);
  });
});
