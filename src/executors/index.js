const { executeJavaScript } = require('./javascript');
const { executePython } = require('./python');

const SUPPORTED_LANGUAGES = ['javascript', 'python'];

async function executeCode(language, code) {
  switch (language.toLowerCase()) {
    case 'javascript':
      return executeJavaScript(code);
    case 'python':
      return executePython(code);
    default:
      return {
        status: 'error',
        output: '',
        error: `Unsupported language: ${language}. Supported: ${SUPPORTED_LANGUAGES.join(', ')}`,
        execution_time_ms: 0,
      };
  }
}

module.exports = { executeCode, SUPPORTED_LANGUAGES };
