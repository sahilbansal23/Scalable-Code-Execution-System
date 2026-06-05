const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { v4: uuidv4 } = require('uuid');

const TIMEOUT_MS = parseInt(process.env.EXECUTION_TIMEOUT_MS) || 5000;

async function executePython(code) {
  const tmpFile = path.join(os.tmpdir(), `exec_${uuidv4()}.py`);
  fs.writeFileSync(tmpFile, code, 'utf8');

  const startTime = Date.now();

  return new Promise((resolve) => {
    let output = '';
    let errorOutput = '';
    let timedOut = false;

    const pythonBin = process.env.PYTHON_BIN || 'python3';

    const child = spawn(pythonBin, [tmpFile], {
      env: { PATH: process.env.PATH },
    });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, TIMEOUT_MS);

    child.stdout.on('data', (data) => { output += data.toString(); });
    child.stderr.on('data', (data) => { errorOutput += data.toString(); });

    child.on('close', (code) => {
      clearTimeout(timer);
      fs.unlink(tmpFile, () => {});

      const execution_time_ms = Date.now() - startTime;

      if (timedOut) {
        return resolve({ status: 'timeout', output: '', error: 'Execution timed out after 5 seconds', execution_time_ms });
      }
      if (code !== 0) {
        return resolve({ status: 'error', output: '', error: errorOutput.trim(), execution_time_ms });
      }
      resolve({ status: 'success', output: output.trim(), error: null, execution_time_ms });
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      fs.unlink(tmpFile, () => {});
      resolve({ status: 'error', output: '', error: err.message, execution_time_ms: Date.now() - startTime });
    });
  });
}

module.exports = { executePython };
