'use strict';
const router = require('express').Router();

router.use('/auth',             require('./auth.routes'));
router.use('/disasters',        require('./disaster.routes'));
router.use('/reports',          require('./report.routes'));
router.use('/resources',        require('./resource.routes'));
router.use('/relief-camps',     require('./reliefCamp.routes'));
router.use('/risk-scores',      require('./riskScore.routes'));
router.use('/admin',            require('./admin.routes'));
router.use('/dashboard',        require('./dashboard.routes'));
router.use('/analytics',        require('./analytics.routes'));
router.use('/safety-guidance',  require('./safetyGuidance.routes'));
router.use('/info',             require('./info.routes'));
router.use('/notifications',    require('./notifications.routes'));

module.exports = router;
