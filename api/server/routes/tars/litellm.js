const express = require('express');
const {
  createGatewayTokenHandler,
  createGatewayUserInfoHandler,
  createGatewayAuthorizeHandler,
} = require('@librechat/api');
const { requireJwtAuth, configMiddleware } = require('~/server/middleware');

const router = express.Router();

/**
 * @route POST /api/tars/litellm/authorize
 * @desc One-time code that signs the caller in to the TARS-LLM (LiteLLM) Admin UI; answers
 *       `{ redirect }`, LiteLLM's own callback.
 * @access Any pwc_tars-linked account
 */
router.post(
  '/litellm/authorize',
  requireJwtAuth,
  configMiddleware,
  createGatewayAuthorizeHandler(),
);

/**
 * @route POST /api/tars/litellm/token
 * @desc LiteLLM trades the code for an access token.
 * @access Client secret (`TARS_LITELLM_SSO_SECRET`)
 */
router.post('/litellm/token', configMiddleware, createGatewayTokenHandler());

/**
 * @route GET /api/tars/litellm/userinfo
 * @desc The pwc_tars user an access token stands for.
 * @access Access token from `/litellm/token`
 */
router.get('/litellm/userinfo', createGatewayUserInfoHandler());

module.exports = router;
