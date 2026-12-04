const express = require('express');
const revisionsController = require('./revisions.controller');
const authenticate = require('../../middleware/authenticate');
const { authorizeWorkspace } = require('../../middleware/authorize');
const { ROLES } = require('../../../../shared/contracts/constants');

const router = express.Router({ mergeParams: true });

router.use(authenticate);
router.use(authorizeWorkspace(ROLES.MEMBER));

// Comparison endpoint defined BEFORE dynamic :revisionId
router.get('/compare', revisionsController.compare);

router.get('/', revisionsController.list);
router.post('/', revisionsController.create);
router.get('/:revisionId', revisionsController.getById);
// Restoring overwrites everyone's files, so it's limited to admins and the owner.
router.post('/:revisionId/restore', authorizeWorkspace(ROLES.ADMIN), revisionsController.restore);

module.exports = router;
