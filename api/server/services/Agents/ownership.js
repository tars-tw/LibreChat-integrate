const { logger } = require('@librechat/data-schemas');
const { markTarsAgentOwnership } = require('@librechat/api');
const { findAccessibleResources } = require('~/server/services/PermissionService');
const db = require('~/models');

const markOwnership = (agents, params) =>
  markTarsAgentOwnership(agents, params, {
    findAccessibleResources,
    findOwnerContactUsers: db.findOwnerContactUsers,
    logger,
  });

module.exports = {
  markOwnership,
};
