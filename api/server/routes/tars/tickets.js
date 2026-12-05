const express = require('express');
const { logger } = require('@librechat/data-schemas');
const {
  fetchTarsTickets,
  createTarsTicket,
  updateTarsTicket,
  fetchTarsTicketDetail,
  createTarsTicketComment,
  fetchTarsTicketComponents,
  fetchTarsTicketFieldOptions,
  TARS_TICKET_MAX_FILES,
  TARS_TICKET_MAX_FILE_MB,
} = require('@librechat/api');
const { requireJwtAuth, requireTarsMenuAccess } = require('~/server/middleware');
const { relayTarsError } = require('./relay');

/** Admins, and anyone whose role (own or an enabled group's) was given this page. */
const requireIssuesMenu = requireTarsMenuAccess('admin.issues');
const { createTarsUpload } = require('./upload');

const router = express.Router();

const upload = createTarsUpload({
  fileSize: TARS_TICKET_MAX_FILE_MB * 1024 * 1024,
  files: TARS_TICKET_MAX_FILES,
});

const toUploadFile = (file) => ({
  buffer: file.buffer,
  filename: file.originalname,
  mimetype: file.mimetype,
});

const ticketInput = (body) => ({
  title: (body.title ?? '').trim(),
  description: (body.description ?? '').trim(),
  type: body.type ?? '',
  priority: body.priority ?? '',
  severity: body.severity ?? '',
  component_id: body.component_id ?? '',
});

router.use('/tickets', requireJwtAuth);

/**
 * @route GET /api/tars/tickets
 * @desc Ticket history for the signed-in operator, with live Issue Tracker status.
 * @access Menu grant (admin.issues); the caller's own tickets only
 */
router.get('/tickets', requireIssuesMenu, async (req, res) => {
  try {
    const tickets = await fetchTarsTickets(req.user.tarsId);
    return res.json({ tickets });
  } catch (error) {
    logger.error('[GET /api/tars/tickets] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars support tickets');
  }
});

/**
 * @route GET /api/tars/tickets/options
 * @desc Type / priority / severity domains plus the Issue Tracker components.
 *       Components degrade to an empty list: pwc_tars 400s when the Issue
 *       Tracker is unconfigured, which must not blank out the whole form.
 * @access Menu grant (admin.issues)
 */
router.get('/tickets/options', requireIssuesMenu, async (req, res) => {
  try {
    const [fields, components] = await Promise.all([
      fetchTarsTicketFieldOptions(),
      fetchTarsTicketComponents().catch((error) => {
        logger.warn('[GET /api/tars/tickets/options] Component lookup failed', error);
        return [];
      }),
    ]);
    return res.json({ ...fields, components });
  } catch (error) {
    logger.error('[GET /api/tars/tickets/options] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars ticket field options');
  }
});

/**
 * @route GET /api/tars/tickets/:id
 * @desc One ticket enriched with its Issue Tracker status, comments and attachments.
 * @access Menu grant (admin.issues); the caller's own tickets only
 */
router.get('/tickets/:id', requireIssuesMenu, async (req, res) => {
  try {
    const ticket = await fetchTarsTicketDetail(req.user.tarsId, req.params.id);
    if (!ticket) {
      return res.status(404).json({ error: 'Support ticket not found' });
    }
    return res.json({ ticket });
  } catch (error) {
    logger.error('[GET /api/tars/tickets/:id] Failed', error);
    return relayTarsError(res, error, 'Failed to fetch pwc_tars support ticket');
  }
});

/**
 * @route POST /api/tars/tickets
 * @desc File a new ticket, with up to five attachments.
 * @access Menu grant (admin.issues); the caller's own tickets only
 */
router.post(
  '/tickets',
  requireIssuesMenu,
  upload.array('attachments', TARS_TICKET_MAX_FILES),
  async (req, res) => {
    try {
      const ticket = await createTarsTicket(
        {
          tarsId: req.user.tarsId,
          name: req.user.name ?? req.user.username,
          email: req.user.email,
        },
        ticketInput(req.body ?? {}),
        (req.files ?? []).map(toUploadFile),
      );
      return res.json({ ticket });
    } catch (error) {
      logger.error('[POST /api/tars/tickets] Failed', error);
      return relayTarsError(res, error, 'Failed to create pwc_tars support ticket');
    }
  },
);

/**
 * @route PUT /api/tars/tickets/:id
 * @desc Edit a ticket the Issue Tracker still reports as editable.
 * @access Menu grant (admin.issues); the caller's own tickets only
 */
router.put(
  '/tickets/:id',
  requireIssuesMenu,
  upload.array('attachments', TARS_TICKET_MAX_FILES),
  async (req, res) => {
    try {
      const ticket = await updateTarsTicket(
        req.user.tarsId,
        req.params.id,
        ticketInput(req.body ?? {}),
        (req.files ?? []).map(toUploadFile),
      );
      return res.json({ ticket });
    } catch (error) {
      logger.error('[PUT /api/tars/tickets/:id] Failed', error);
      return relayTarsError(res, error, 'Failed to update pwc_tars support ticket');
    }
  },
);

/**
 * @route POST /api/tars/tickets/:id/comments
 * @desc Post a customer reply onto the ticket.
 * @access Menu grant (admin.issues); the caller's own tickets only
 */
router.post('/tickets/:id/comments', requireIssuesMenu, async (req, res) => {
  try {
    const body = (req.body?.body ?? '').trim();
    if (!body) {
      return res.status(400).json({ error: 'Comment body is required' });
    }
    const id = await createTarsTicketComment(req.user.tarsId, req.params.id, body);
    return res.json({ id });
  } catch (error) {
    logger.error('[POST /api/tars/tickets/:id/comments] Failed', error);
    return relayTarsError(res, error, 'Failed to post pwc_tars ticket comment');
  }
});

module.exports = router;
