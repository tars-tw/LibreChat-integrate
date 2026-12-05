const express = require('express');
const { logger } = require('@librechat/data-schemas');
const {
  listScopedTarsWebsites,
  createScopedTarsWebsite,
  deleteScopedTarsWebsite,
  updateScopedTarsWebsite,
} = require('@librechat/api');
const { requireJwtAuth, requireTarsMenuAccess } = require('~/server/middleware');
const { relayTarsError } = require('./relay');

const router = express.Router();

router.use('/data-sources/websites', requireJwtAuth, requireTarsMenuAccess('datasource.websites'));

/**
 * @route GET /api/tars/data-sources/websites
 * @desc Every website dataset, plus the knowledge bases one may be imported into.
 * @access Menu grant; a non-admin sees and grants only the knowledge bases they manage
 */
router.get('/data-sources/websites', async (req, res) => {
  try {
    const { websites, knowledgeBases } = await listScopedTarsWebsites(req.user);
    return res.json({ websites, knowledgeBases });
  } catch (error) {
    logger.error('[GET /api/tars/data-sources/websites] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars website datasets');
  }
});

/**
 * @route POST /api/tars/data-sources/websites
 * @desc Crawl a site and import it into a knowledge base, or store it unbound
 *       when no knowledge base is named. Importing is slow by nature: pwc_tars
 *       fetches, chunks and embeds inside this request.
 * @access Menu grant; a non-admin sees and grants only the knowledge bases they manage
 */
router.post('/data-sources/websites', async (req, res) => {
  const body = req.body ?? {};
  const name = (body.name ?? '').trim();
  const url = (body.url ?? '').trim();

  if (!name || !url) {
    return res.status(400).json({ error: 'name and url are required' });
  }

  try {
    const website = await createScopedTarsWebsite(req.user, {
      knowledgeBaseId: (body.knowledgeBaseId ?? '').trim(),
      name,
      url,
      description: body.description ?? '',
      enabled: body.enabled !== false,
      chunkSize:
        body.chunkSize != null && body.chunkSize !== '' ? Number(body.chunkSize) : undefined,
      chunkOverlap:
        body.chunkOverlap != null && body.chunkOverlap !== ''
          ? Number(body.chunkOverlap)
          : undefined,
    });
    return res.status(201).json({ website });
  } catch (error) {
    logger.error('[POST /api/tars/data-sources/websites] Failed', error);
    return relayTarsError(res, error, 'Failed to import the website');
  }
});

/**
 * @route PUT /api/tars/data-sources/websites/:websiteId
 * @desc Rename, re-describe and set the bound knowledge bases. pwc_tars unbinds
 *       the removed ones; the added ones come back as `kbIdsToImport` for the
 *       caller to import. The URL is fixed at import: pwc_tars does not re-crawl
 *       on an edit, so a changed address would not match its chunks.
 * @access Menu grant; a non-admin sees and grants only the knowledge bases they manage
 */
router.put('/data-sources/websites/:websiteId', async (req, res) => {
  const name = (req.body?.name ?? '').trim();
  if (!name) {
    return res.status(400).json({ error: 'name is required' });
  }

  const knowledgeBaseIds = req.body?.knowledgeBaseIds;
  if (!Array.isArray(knowledgeBaseIds)) {
    return res.status(400).json({ error: 'knowledgeBaseIds must be an array' });
  }

  try {
    const { website, kbIdsToImport } = await updateScopedTarsWebsite(
      req.user,
      req.params.websiteId,
      {
        name,
        description: req.body?.description ?? '',
        knowledgeBaseIds: knowledgeBaseIds.filter((id) => typeof id === 'string' && id !== ''),
      },
    );
    return res.json({ website, kbIdsToImport });
  } catch (error) {
    logger.error('[PUT /api/tars/data-sources/websites/:websiteId] Failed', error);
    return relayTarsError(res, error, 'Failed to update pwc_tars website dataset');
  }
});

/**
 * @route DELETE /api/tars/data-sources/websites/:websiteId
 * @desc Delete a website dataset along with its chunks and vectors.
 * @access Menu grant; a non-admin sees and grants only the knowledge bases they manage
 */
router.delete('/data-sources/websites/:websiteId', async (req, res) => {
  const knowledgeBaseId = req.query?.knowledgeBaseId ?? null;

  try {
    await deleteScopedTarsWebsite(
      req.user,
      req.params.websiteId,
      typeof knowledgeBaseId === 'string' && knowledgeBaseId !== '' ? knowledgeBaseId : null,
    );
    return res.json({ success: true });
  } catch (error) {
    logger.error('[DELETE /api/tars/data-sources/websites/:websiteId] Failed', error);
    return relayTarsError(res, error, 'Failed to delete pwc_tars website dataset');
  }
});

module.exports = router;
