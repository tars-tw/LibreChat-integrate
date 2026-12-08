const { logger } = require('@librechat/data-schemas');
const { registerTars } = require('@librechat/api');

/**
 * Thin pass-through to pwc_tars registration (`POST /api/auth/register`). pwc_tars owns
 * user accounts; the linked LibreChat shadow user is provisioned later, on first login.
 * Upstream status and message are forwarded so the client mirrors pwc_tars behavior.
 */
const tarsRegisterController = async (req, res) => {
  const { username, email, password } = req.body;
  if (!username || !email || !password) {
    return res.status(400).json({ message: 'Username, email, and password are required' });
  }

  try {
    const result = await registerTars(username, email, password);
    if (result.status >= 400) {
      return res.status(result.status).json({ message: result.message });
    }
    return res.status(result.status).json({ message: result.message, user: result.user });
  } catch (err) {
    logger.error('[tarsRegisterController]', err);
    return res.status(500).json({ message: 'Registration failed, please try again' });
  }
};

module.exports = {
  tarsRegisterController,
};
