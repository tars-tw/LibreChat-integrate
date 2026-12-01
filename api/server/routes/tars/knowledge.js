const express = require('express');
const { logger, runAsSystem } = require('@librechat/data-schemas');
const {
  fetchTarsModelOptions,
  createTarsKnowledgeBase,
  updateTarsKnowledgeBase,
  deleteTarsKnowledgeBase,
  fetchTarsKnowledgeBaseOverview,
  fetchTarsKnowledgeBaseModelBindings,
  updateTarsKnowledgeBaseModel,
  createTarsKnowledgeBaseWithFile,
  fetchTarsKnowledgeBaseDocuments,
  uploadTarsKnowledgeBaseDocuments,
  renameTarsKnowledgeBaseDocument,
  deleteTarsKnowledgeBaseDocument,
  reprocessTarsKnowledgeBaseDocument,
  retryTarsStuckDocuments,
  fetchTarsDocumentChunks,
  updateTarsChunk,
  setTarsChunkEnabled,
  deleteTarsChunk,
  isTarsAdminRole,
  forbiddenTarsKnowledgeBaseFields,
  fetchTarsKnowledgeBaseChatAssignees,
  saveTarsKnowledgeBaseChatAssignees,
  fetchTarsDownloadSettings,
  saveTarsDownloadSettings,
  requireTarsKnowledgeBase,
  fetchTarsChatKnowledgeBases,
} = require('@librechat/api');
const { requireJwtAuth, requireTarsAdmin, requireTarsMenuAccess } = require('~/server/middleware');
const { removeTarsKnowledgeBaseFromAgents } = require('~/models');
const { relayTarsError } = require('./relay');
const { createTarsUpload } = require('./upload');

const router = express.Router();
const upload = createTarsUpload();

/**
 * Multipart fields arrive as strings, so the two access lists are sent as JSON
 * text. Anything unparseable is treated as "no restriction", matching pwc_tars.
 * @param {unknown} value
 * @returns {string[]}
 */
const parseIdList = (value) => {
  if (Array.isArray(value)) {
    return value.map(String);
  }
  if (typeof value !== 'string' || value === '') {
    return [];
  }
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

/**
 * Anyone granted 知識庫清單 may list, edit and work inside a knowledge base, as
 * on pwc_tars's own page; creating, deleting, batch settings and retrying stuck
 * documents stay with admins, which is where pwc_tars's page draws the line.
 */
router.use(['/knowledge-bases', '/documents'], requireJwtAuth, requireTarsMenuAccess('kb.list'));

/**
 * A route naming a knowledge base, or a document or chunk in one, serves only that
 * knowledge base's managers (or an admin), whatever ids the client sends. One layer per
 * path: Express 5 runs only the first matching path of an array, which would skip the
 * deeper ids.
 */
for (const path of [
  '/knowledge-bases/:id',
  '/knowledge-bases/:id/documents/:docId',
  '/documents/:docId',
  '/documents/:docId/chunks/:chunkId',
]) {
  router.use(path, requireTarsKnowledgeBase);
}

/**
 * @route GET /api/tars/chat-knowledge-bases
 * @desc The knowledge bases the user may use in chat (`km_permission`), for the agent
 *       builder's pickers. Open to every pwc_tars user, unlike 知識庫清單 below.
 * @access Private
 */
router.get('/chat-knowledge-bases', requireJwtAuth, async (req, res) => {
  if (!req.user?.tarsId) {
    return res.json({ knowledgeBases: [] });
  }
  try {
    const knowledgeBases = await fetchTarsChatKnowledgeBases(req.user.tarsId);
    return res.json({ knowledgeBases });
  } catch (error) {
    logger.error('[GET /api/tars/chat-knowledge-bases] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars chat knowledge bases');
  }
});

/**
 * @route GET /api/tars/knowledge-bases
 * @desc List pwc_tars knowledge bases with per-type dataset counts, plus the
 *       users and groups the access pickers offer.
 * @access 知識庫清單 (kb.list) or pwc_tars admin
 */
router.get('/knowledge-bases', async (req, res) => {
  try {
    const overview = await fetchTarsKnowledgeBaseOverview(req.user.tarsId);
    return res.json({
      knowledgeBases: overview.knowledge_bases,
      users: overview.users,
      userGroups: overview.user_groups,
    });
  } catch (error) {
    logger.error('[GET /api/tars/knowledge-bases] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars knowledge bases');
  }
});

/**
 * @route GET /api/tars/knowledge-bases/models
 * @desc LLM / embedding / rerank model options for the upload form.
 * @access Admin (pwc_tars)
 */
router.get('/knowledge-bases/models', requireTarsAdmin, async (req, res) => {
  try {
    const models = await fetchTarsModelOptions();
    return res.json(models);
  } catch (error) {
    logger.error('[GET /api/tars/knowledge-bases/models] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars model options');
  }
});

/**
 * @route POST /api/tars/knowledge-bases
 * @desc Create an empty knowledge base.
 * @access Admin (pwc_tars)
 */
router.post('/knowledge-bases', requireTarsAdmin, async (req, res) => {
  try {
    const knowledgeBase = await createTarsKnowledgeBase(req.user.tarsId, req.body ?? {});
    return res.status(201).json({ knowledgeBase });
  } catch (error) {
    logger.error('[POST /api/tars/knowledge-bases] Failed', error);
    return relayTarsError(res, error, 'Failed to create pwc_tars knowledge base');
  }
});

/**
 * @route POST /api/tars/knowledge-bases/upload
 * @desc Create a knowledge base (+ RAG config), optionally seeding it with a
 *       file. pwc_tars creates the KB and SysRAGModel even without a file.
 * @access Admin (pwc_tars)
 */
router.post(
  '/knowledge-bases/upload',
  requireTarsAdmin,
  upload.single('file'),
  async (req, res) => {
    const {
      knowledgeName,
      description,
      tags,
      llmModel,
      embeddingModel,
      rerankModel,
      maxRetrieveCount,
      allowedUserIds,
      allowedUserGroupIds,
    } = req.body ?? {};
    if (!knowledgeName || !llmModel) {
      return res.status(400).json({ error: 'knowledgeName and llmModel are required' });
    }

    try {
      const result = await createTarsKnowledgeBaseWithFile(req.user.tarsId, {
        knowledgeName,
        description,
        tags,
        llmModel,
        embeddingModel,
        rerankModel,
        maxRetrieveCount: maxRetrieveCount != null ? Number(maxRetrieveCount) : undefined,
        /** Sent as JSON text by the multipart form, so it arrives as a string. */
        allowedUserIds: parseIdList(allowedUserIds),
        allowedUserGroupIds: parseIdList(allowedUserGroupIds),
        file: req.file
          ? {
              buffer: req.file.buffer,
              filename: req.file.originalname,
              mimetype: req.file.mimetype,
            }
          : undefined,
      });
      return res.status(201).json(result);
    } catch (error) {
      logger.error('[POST /api/tars/knowledge-bases/upload] Failed', error);
      return relayTarsError(res, error, 'Failed to create pwc_tars knowledge base');
    }
  },
);

/**
 * @route GET /api/tars/knowledge-bases/:id/model-bindings
 * @desc The rerank / LLM models this knowledge base may be bound to.
 * @access 知識庫清單 (kb.list) or pwc_tars admin
 */
router.get('/knowledge-bases/:id/model-bindings', async (req, res) => {
  try {
    const bindings = await fetchTarsKnowledgeBaseModelBindings(req.user.tarsId, req.params.id);
    return res.json(bindings);
  } catch (error) {
    logger.error('[GET /api/tars/knowledge-bases/:id/model-bindings] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars model bindings');
  }
});

/**
 * @route PUT /api/tars/knowledge-bases/:id/model-bindings
 * @desc Rebind the knowledge base's rerank and/or LLM model.
 * @access 知識庫清單 (kb.list) or pwc_tars admin
 */
router.put('/knowledge-bases/:id/model-bindings', async (req, res) => {
  const { rerankModelId, llmModelId } = req.body ?? {};
  if (rerankModelId == null && llmModelId == null) {
    return res.status(400).json({ error: 'rerankModelId or llmModelId is required' });
  }

  try {
    const knowledgeBase = await updateTarsKnowledgeBaseModel(req.user.tarsId, req.params.id, {
      ...(rerankModelId != null ? { rerank_model_id: rerankModelId } : {}),
      ...(llmModelId != null ? { llm_model_id: llmModelId } : {}),
    });
    return res.json({ knowledgeBase });
  } catch (error) {
    logger.error('[PUT /api/tars/knowledge-bases/:id/model-bindings] Failed', error);
    /** pwc_tars rejects a model name that no longer maps to an active profile. */
    return relayTarsError(res, error, 'Failed to update pwc_tars model bindings');
  }
});

/**
 * @route GET /api/tars/knowledge-bases/:id/documents
 * @desc List documents in a knowledge base.
 * @access 知識庫清單 (kb.list) or pwc_tars admin
 */
router.get('/knowledge-bases/:id/documents', async (req, res) => {
  try {
    const documents = await fetchTarsKnowledgeBaseDocuments(req.params.id);
    return res.json({ documents });
  } catch (error) {
    logger.error('[GET /api/tars/knowledge-bases/:id/documents] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars documents');
  }
});

/**
 * @route POST /api/tars/knowledge-bases/:id/documents
 * @desc Upload one or more documents into a knowledge base.
 * @access 知識庫清單 (kb.list) or pwc_tars admin
 */
router.post('/knowledge-bases/:id/documents', upload.array('files'), async (req, res) => {
  const files = req.files ?? [];
  if (files.length === 0) {
    return res.status(400).json({ error: 'At least one file is required' });
  }
  const { chunkSize, overlap, processImages, fileSettings, tags, dataSecurityLevelId } =
    req.body ?? {};
  let parsedFileSettings;
  if (fileSettings) {
    try {
      parsedFileSettings = JSON.parse(fileSettings);
    } catch {
      return res.status(400).json({ error: 'fileSettings must be valid JSON' });
    }
  }

  try {
    const result = await uploadTarsKnowledgeBaseDocuments(req.user.tarsId, {
      knowledgeBaseId: req.params.id,
      files: files.map((file) => ({
        buffer: file.buffer,
        filename: file.originalname,
        mimetype: file.mimetype,
      })),
      chunkSize: chunkSize != null ? Number(chunkSize) : undefined,
      overlap: overlap != null ? Number(overlap) : undefined,
      processImages:
        processImages != null ? processImages === 'true' || processImages === true : undefined,
      fileSettings: parsedFileSettings,
      tags,
      dataSecurityLevelId,
    });
    return res.status(201).json(result);
  } catch (error) {
    logger.error('[POST /api/tars/knowledge-bases/:id/documents] Failed', error);
    return relayTarsError(res, error, 'Failed to upload pwc_tars documents');
  }
});

/**
 * @route PUT /api/tars/knowledge-bases/:id/documents/:docId/rename
 * @desc Rename a document.
 * @access 知識庫清單 (kb.list) or pwc_tars admin
 */
router.put('/knowledge-bases/:id/documents/:docId/rename', async (req, res) => {
  const { newFilename } = req.body ?? {};
  if (!newFilename) {
    return res.status(400).json({ error: 'newFilename is required' });
  }
  try {
    const document = await renameTarsKnowledgeBaseDocument(req.user.tarsId, {
      knowledgeBaseId: req.params.id,
      documentId: req.params.docId,
      newFilename,
    });
    return res.json({ document });
  } catch (error) {
    logger.error('[PUT /api/tars/knowledge-bases/:id/documents/:docId/rename] Failed', error);
    return relayTarsError(res, error, 'Failed to rename pwc_tars document');
  }
});

/**
 * @route DELETE /api/tars/knowledge-bases/:id/documents/:docId
 * @desc Delete a document (pwc_tars cascades chunks / vectors).
 * @access 知識庫清單 (kb.list) or pwc_tars admin
 */
router.delete('/knowledge-bases/:id/documents/:docId', async (req, res) => {
  try {
    await deleteTarsKnowledgeBaseDocument(req.user.tarsId, {
      knowledgeBaseId: req.params.id,
      documentId: req.params.docId,
    });
    return res.json({ success: true });
  } catch (error) {
    logger.error('[DELETE /api/tars/knowledge-bases/:id/documents/:docId] Failed', error);
    return relayTarsError(res, error, 'Failed to delete pwc_tars document');
  }
});

/**
 * @route POST /api/tars/knowledge-bases/:id/documents/:docId/reprocess
 * @desc Re-chunk and re-embed an existing document.
 * @access 知識庫清單 (kb.list) or pwc_tars admin
 */
router.post('/knowledge-bases/:id/documents/:docId/reprocess', async (req, res) => {
  const { chunkSize, overlap } = req.body ?? {};
  try {
    const result = await reprocessTarsKnowledgeBaseDocument(req.user.tarsId, {
      knowledgeBaseId: req.params.id,
      documentId: req.params.docId,
      chunkSize: chunkSize != null ? Number(chunkSize) : undefined,
      overlap: overlap != null ? Number(overlap) : undefined,
    });
    return res.json(result);
  } catch (error) {
    logger.error('[POST /api/tars/knowledge-bases/:id/documents/:docId/reprocess] Failed', error);
    return relayTarsError(res, error, 'Failed to reprocess pwc_tars document');
  }
});

/**
 * @route POST /api/tars/knowledge-bases/:id/documents/retry-stuck
 * @desc Resubmit every document stuck at status=1 with no background task
 *   actually still running for it (a worker that died mid-run, not one still
 *   working), across the whole knowledge base.
 * @access Admin (pwc_tars)
 */
router.post('/knowledge-bases/:id/documents/retry-stuck', requireTarsAdmin, async (req, res) => {
  try {
    const result = await retryTarsStuckDocuments(req.user.tarsId, {
      knowledgeBaseId: req.params.id,
    });
    return res.json(result);
  } catch (error) {
    logger.error('[POST /api/tars/knowledge-bases/:id/documents/retry-stuck] Failed', error);
    return relayTarsError(res, error, 'Failed to retry stuck pwc_tars documents');
  }
});

/**
 * @route POST /api/tars/knowledge-bases/:id/documents/:docId/retry-stuck
 * @desc Resubmit a single document only if it is stuck at status=1 with no
 *   background task actually still running for it.
 * @access Admin (pwc_tars)
 */
router.post(
  '/knowledge-bases/:id/documents/:docId/retry-stuck',
  requireTarsAdmin,
  async (req, res) => {
    try {
      const result = await retryTarsStuckDocuments(req.user.tarsId, {
        knowledgeBaseId: req.params.id,
        documentId: req.params.docId,
      });
      return res.json(result);
    } catch (error) {
      logger.error(
        '[POST /api/tars/knowledge-bases/:id/documents/:docId/retry-stuck] Failed',
        error,
      );
      return relayTarsError(res, error, 'Failed to retry stuck pwc_tars document');
    }
  },
);

/**
 * @route GET /api/tars/documents/:docId/chunks
 * @desc List chunks of a document.
 * @access 知識庫清單 (kb.list) or pwc_tars admin
 */
router.get('/documents/:docId/chunks', async (req, res) => {
  try {
    const chunks = await fetchTarsDocumentChunks(req.params.docId);
    return res.json({ chunks });
  } catch (error) {
    logger.error('[GET /api/tars/documents/:docId/chunks] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars chunks');
  }
});

/**
 * @route PUT /api/tars/documents/:docId/chunks/:chunkId
 * @desc Edit one chunk's content.
 * @access 知識庫清單 (kb.list) or pwc_tars admin
 */
router.put('/documents/:docId/chunks/:chunkId', async (req, res) => {
  const { content } = req.body ?? {};
  if (!content) {
    return res.status(400).json({ error: 'content is required' });
  }
  try {
    const chunk = await updateTarsChunk(req.user.tarsId, req.params.chunkId, content);
    return res.json({ chunk });
  } catch (error) {
    logger.error('[PUT /api/tars/documents/:docId/chunks/:chunkId] Failed', error);
    return relayTarsError(res, error, 'Failed to update pwc_tars chunk');
  }
});

/**
 * @route PUT /api/tars/documents/:docId/chunks/:chunkId/enabled
 * @desc Turn one chunk on or off for retrieval.
 * @access 知識庫清單 (kb.list) or pwc_tars admin
 */
router.put('/documents/:docId/chunks/:chunkId/enabled', async (req, res) => {
  const { enabled } = req.body ?? {};
  if (typeof enabled !== 'boolean') {
    return res.status(400).json({ error: 'enabled must be a boolean' });
  }
  try {
    const chunk = await setTarsChunkEnabled(req.user.tarsId, req.params.chunkId, enabled);
    return res.json({ chunk });
  } catch (error) {
    logger.error('[PUT /api/tars/documents/:docId/chunks/:chunkId/enabled] Failed', error);
    return relayTarsError(res, error, 'Failed to update pwc_tars chunk');
  }
});

/**
 * @route DELETE /api/tars/documents/:docId/chunks/:chunkId
 * @desc Remove one chunk.
 * @access 知識庫清單 (kb.list) or pwc_tars admin
 */
router.delete('/documents/:docId/chunks/:chunkId', async (req, res) => {
  try {
    await deleteTarsChunk(req.params.chunkId);
    return res.json({ success: true });
  } catch (error) {
    logger.error('[DELETE /api/tars/documents/:docId/chunks/:chunkId] Failed', error);
    return relayTarsError(res, error, 'Failed to delete pwc_tars chunk');
  }
});

/**
 * @route PUT /api/tars/knowledge-bases/:id
 * @desc Update a knowledge base (name/description/retrieve count/domain binding).
 *       The access lists and the domain binding are admin-only.
 * @access 知識庫清單 (kb.list) or pwc_tars admin
 */
router.put('/knowledge-bases/:id', async (req, res) => {
  const update = req.body ?? {};
  const forbidden = forbiddenTarsKnowledgeBaseFields(isTarsAdminRole(req.user.tarsRoleId), update);
  if (forbidden.length > 0) {
    return res
      .status(403)
      .json({ error: `pwc_tars admin access required to change ${forbidden.join(', ')}` });
  }

  try {
    const knowledgeBase = await updateTarsKnowledgeBase(req.user.tarsId, req.params.id, update);
    return res.json({ knowledgeBase });
  } catch (error) {
    logger.error('[PUT /api/tars/knowledge-bases/:id] Failed', error);
    return relayTarsError(res, error, 'Failed to update pwc_tars knowledge base');
  }
});

/**
 * @route GET /api/tars/knowledge-bases/:id/chat-permissions
 * @desc Who may use the knowledge base in chat (`km_permission`), disabled ones included.
 * @access Admin or the knowledge base's managers (checked by pwc_tars)
 */
router.get('/knowledge-bases/:id/chat-permissions', async (req, res) => {
  try {
    const principals = await fetchTarsKnowledgeBaseChatAssignees(req.user.tarsId, req.params.id);
    return res.json({ principals });
  } catch (error) {
    logger.error('[GET /api/tars/knowledge-bases/:id/chat-permissions] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars knowledge base chat permissions');
  }
});

/**
 * @route PUT /api/tars/knowledge-bases/:id/chat-permissions
 * @desc Overwrite the chat list; an empty list leaves the knowledge base unusable in chat.
 * @access Admin or the knowledge base's managers (checked by pwc_tars)
 */
router.put('/knowledge-bases/:id/chat-permissions', async (req, res) => {
  try {
    const result = await saveTarsKnowledgeBaseChatAssignees(
      req.user.tarsId,
      req.params.id,
      req.body ?? {},
    );
    return res.json({ result });
  } catch (error) {
    logger.error('[PUT /api/tars/knowledge-bases/:id/chat-permissions] Failed', error);
    return relayTarsError(res, error, 'Failed to save pwc_tars knowledge base chat permissions');
  }
});

/**
 * @route GET /api/tars/knowledge-bases/:id/download-permissions
 * @desc The knowledge base's download settings: its own, its document groups' and its files'.
 * @access Admin or the knowledge base's managers (checked by pwc_tars)
 */
router.get('/knowledge-bases/:id/download-permissions', async (req, res) => {
  try {
    const settings = await fetchTarsDownloadSettings(req.user.tarsId, req.params.id);
    return res.json({ settings });
  } catch (error) {
    logger.error('[GET /api/tars/knowledge-bases/:id/download-permissions] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars download permissions');
  }
});

/**
 * @route PUT /api/tars/knowledge-bases/:id/download-permissions
 * @desc Set the download setting of the knowledge base, or of some of its document groups or files.
 * @access Admin or the knowledge base's managers (checked by pwc_tars)
 */
router.put('/knowledge-bases/:id/download-permissions', async (req, res) => {
  try {
    const result = await saveTarsDownloadSettings(req.user.tarsId, req.params.id, req.body ?? {});
    return res.json({ result });
  } catch (error) {
    logger.error('[PUT /api/tars/knowledge-bases/:id/download-permissions] Failed', error);
    return relayTarsError(res, error, 'Failed to save pwc_tars download permissions');
  }
});

/**
 * @route DELETE /api/tars/knowledge-bases/:id
 * @desc Delete a knowledge base (pwc_tars cascades Milvus / chunks / documents).
 * @access Admin (pwc_tars)
 */
router.delete('/knowledge-bases/:id', requireTarsAdmin, async (req, res) => {
  try {
    await deleteTarsKnowledgeBase(req.user.tarsId, req.params.id);
  } catch (error) {
    logger.error('[DELETE /api/tars/knowledge-bases/:id] Failed', error);
    return relayTarsError(res, error, 'Failed to delete pwc_tars knowledge base');
  }

  /** The knowledge base is gone either way; a failed cleanup only leaves a dead pick in the builder. */
  try {
    await runAsSystem(() => removeTarsKnowledgeBaseFromAgents(String(req.params.id)));
  } catch (error) {
    logger.error('[DELETE /api/tars/knowledge-bases/:id] Failed to clear agent picks', error);
  }
  return res.json({ success: true });
});

module.exports = router;
