import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware';
import { requireTenant } from '../middleware/tenant.middleware';
import { requireRole } from '../middleware/role.middleware';
import { UserRole } from '../models/User';
import {
  getOwnerRangeReport,
  downloadOwnerRangeReportPdf,
  getReportHistory,
  markReportAsRead,
  markAllReportsAsRead,
  getStockTransactionsAudit,
  registerPushToken,
  deactivatePushToken,
  triggerOwnerAppTestReport,
} from '../controllers/ownerApp.controller';

const router = Router();

router.use(
  authenticate,
  requireTenant,
  requireRole([UserRole.OWNER, UserRole.MANAGER, UserRole.ADMIN])
);

router.get('/report', getOwnerRangeReport);
router.get('/report/pdf', downloadOwnerRangeReportPdf);
router.get('/report-history', getReportHistory);
router.post('/report-history/:id/read', markReportAsRead);
router.post('/report-history/read-all', markAllReportsAsRead);
router.get('/stock-transactions', getStockTransactionsAudit);
router.post('/push-token', registerPushToken);
router.post('/push-token/deactivate', deactivatePushToken);
router.delete('/push-token', deactivatePushToken);
router.post('/test-report', triggerOwnerAppTestReport);

export default router;
