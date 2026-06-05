const { Router } = require('express');
const { submitExecution, getExecution } = require('../controllers/execution.controller');
const { validateExecutionRequest } = require('../middlewares/validate.middleware');

const router = Router();

router.post('/execute', validateExecutionRequest, submitExecution);
router.get('/execute/:jobId', getExecution);

module.exports = router;
