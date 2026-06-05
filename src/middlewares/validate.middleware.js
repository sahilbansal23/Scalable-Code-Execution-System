const { SUPPORTED_LANGUAGES } = require('../executors');

function validateExecutionRequest(req, res, next) {
  const { user_id, language, code } = req.body;

  if (!user_id || typeof user_id !== 'string' || !user_id.trim()) {
    return res.status(400).json({ error: 'user_id is required' });
  }

  if (!language || !SUPPORTED_LANGUAGES.includes(language.toLowerCase())) {
    return res.status(400).json({
      error: `language must be one of: ${SUPPORTED_LANGUAGES.join(', ')}`,
    });
  }

  if (!code || typeof code !== 'string' || !code.trim()) {
    return res.status(400).json({ error: 'code is required and cannot be empty' });
  }

  if (code.length > 50000) {
    return res.status(400).json({ error: 'code exceeds maximum allowed size of 50KB' });
  }

  next();
}

module.exports = { validateExecutionRequest };
