const { resolveDownloadPath } = require('@librechat/api');
const { getStrategyFunctions } = require('~/server/services/Files/strategies');
const db = require('~/models');

/** The stored file with this id owned by this user, or null. */
const findTarsAttachment = async (fileId, userId) => {
  const [file] = (await db.getFiles({ file_id: fileId, user: userId })) ?? [];
  return file ?? null;
};

/** A readable stream of a stored file's bytes, from whichever storage holds it. */
const openTarsAttachment = (req, file) =>
  getStrategyFunctions(file.source).getDownloadStream(req, resolveDownloadPath(file));

module.exports = { findTarsAttachment, openTarsAttachment };
