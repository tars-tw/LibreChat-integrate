const express = require('express');
const {
  createTarsFileHandler,
  tarsMcpFileMaxBytes,
  tarsWorkflowServeOptions,
} = require('@librechat/api');
const { findTarsAttachment, openTarsAttachment } = require('~/server/services/Tars/attachments');
const { configMiddleware } = require('~/server/middleware');

const router = express.Router();

const sendTarsFile = createTarsFileHandler({
  findFile: findTarsAttachment,
  openStream: openTarsAttachment,
  workflowOptions: (req) => tarsWorkflowServeOptions(req.config?.config?.tars?.workflowFiles),
  mcpMaxBytes: (req) => tarsMcpFileMaxBytes(req.config?.config?.tars?.mcpFileInputs),
});

/**
 * @route GET /api/tars/files/:fileId
 * @desc Stream a user's spreadsheet to pwc_tars's data tools, or an attachment to a Langflow flow
 * or an MCP tool's file field.
 * @access Signed reference (`?u=&exp=&sig=`) minted for each tool call
 */
router.get('/:fileId', configMiddleware, sendTarsFile);

module.exports = router;
