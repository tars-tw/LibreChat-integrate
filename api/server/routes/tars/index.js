const express = require('express');
const audit = require('./audit');
const about = require('./about');
const databases = require('./databases');
const filesystems = require('./filesystems');
const websites = require('./websites');
const datasets = require('./datasets');
const decryption = require('./decryption');
const domains = require('./domains');
const extensions = require('./extensions');
const groups = require('./groups');
const knowledge = require('./knowledge');
const litellm = require('./litellm');
const mcp = require('./mcp');
const memory = require('./memory');
const models = require('./models');
const notifications = require('./notifications');
const prompts = require('./prompts');
const roles = require('./roles');
const schedules = require('./schedules');
const settings = require('./settings');
const sysconfig = require('./sysconfig');
const toolMemory = require('./toolMemory');
const syslogs = require('./syslogs');
const tickets = require('./tickets');
const token = require('./token');
const usage = require('./usage');
const users = require('./users');
const workflow = require('./workflow');

/**
 * Every sub-router is mounted at `/` and sees every request, so each one scopes its
 * `requireJwtAuth` / `requireTarsAdmin` to its own path prefixes. A pathless gate runs
 * for its siblings' requests too: an admin router 403'd `/domains` and `/models` for every
 * non-admin, and each pathless auth re-read the user.
 */
const router = express.Router();
/** The MCP gateway authenticates by gateway key, not JWT. */
router.use('/', mcp);
/** `/settings/logo` is public so the login page can render the branding before anyone signs in. */
router.use('/', settings);
router.use('/', audit);
router.use('/', about);
router.use('/', databases);
router.use('/', filesystems);
router.use('/', websites);
router.use('/', datasets);
router.use('/', decryption);
router.use('/', domains);
router.use('/', extensions);
router.use('/', groups);
router.use('/', knowledge);
/** Only `/litellm/authorize` takes a session: LiteLLM itself calls the token and userinfo routes. */
router.use('/', litellm);
router.use('/', memory);
router.use('/', models);
router.use('/', notifications);
router.use('/', prompts);
router.use('/', roles);
router.use('/', schedules);
router.use('/', sysconfig);
router.use('/', toolMemory);
router.use('/', syslogs);
router.use('/', tickets);
router.use('/', token);
router.use('/', usage);
router.use('/', users);
router.use('/', workflow);

module.exports = router;
