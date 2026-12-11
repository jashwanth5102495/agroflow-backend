import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { DailyReportLog } from '../models/DailyReportLog';
import { InventoryTransaction } from '../models/InventoryTransaction';
import { fetchRangeReportData, generateRangeReportPDF } from '../services/pdfReport.service';
import {
  registerPushTokenService,
  deactivatePushTokenService,
  dispatchDailyReportToOwnerApp,
} from '../services/appPush.service';
import { getLocalTimeInfo } from '../services/scheduler.service';
import { sendSuccess, sendError } from '../utils/response';
import { getPaginationOptions, formatPagination } from '../utils/pagination';

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const resolveDateRange = (req: Request) => {
  const { dateString: todayIst } = getLocalTimeInfo('Asia/Kolkata');
  const rawFrom = typeof req.query.fromDate === 'string' ? req.query.fromDate.trim() : '';
  const rawTo = typeof req.query.toDate === 'string' ? req.query.toDate.trim() : '';

  const fromDate = rawFrom || todayIst;
  const toDate = rawTo || fromDate;

  if (!DATE_REGEX.test(fromDate) || !DATE_REGEX.test(toDate)) {
    throw { message: 'Dates must be formatted as YYYY-MM-DD', statusCode: 400, errorCode: 'VALIDATION_ERROR' };
  }

  return fromDate <= toDate
    ? { fromDate, toDate }
    : { fromDate: toDate, toDate: fromDate };
};

export const getOwnerRangeReport = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const shopId = req.user!.shopId;
    const { fromDate, toDate } = resolveDateRange(req);
    const reportData = await fetchRangeReportData(shopId, fromDate, toDate);
    return sendSuccess(res, reportData, 'Owner report retrieved successfully');
  } catch (error) {
    next(error);
  }
};

export const downloadOwnerRangeReportPdf = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const shopId = req.user!.shopId;
    const { fromDate, toDate } = resolveDateRange(req);
    const reportData = await fetchRangeReportData(shopId, fromDate, toDate);
    const pdfBuffer = await generateRangeReportPDF(reportData);

    const filename = `AgroFlow-Report-${fromDate}-to-${toDate}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', pdfBuffer.length.toString());
    return res.status(200).send(pdfBuffer);
  } catch (error) {
    next(error);
  }
};

export const getReportHistory = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const shopId = new mongoose.Types.ObjectId(req.user!.shopId);
    const userId = req.user!.userId;
    const { page, limit, skip } = getPaginationOptions(req.query, 20);

    const [logs, total, unreadCount] = await Promise.all([
      DailyReportLog.find({ shopId }).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      DailyReportLog.countDocuments({ shopId }),
      DailyReportLog.countDocuments({ shopId, readByUserIds: { $ne: userId } }),
    ]);

    return sendSuccess(
      res,
      {
        logs,
        unreadCount,
        pagination: formatPagination(page, limit, total),
      },
      'Report history retrieved successfully'
    );
  } catch (error) {
    next(error);
  }
};

export const markReportAsRead = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const shopId = new mongoose.Types.ObjectId(req.user!.shopId);
    const userId = req.user!.userId;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, 'Invalid report log ID', 'VALIDATION_ERROR', 400);
    }

    const updated = await DailyReportLog.findOneAndUpdate(
      { _id: id, shopId },
      { $addToSet: { readByUserIds: userId } },
      { new: true }
    );

    if (!updated) {
      return sendError(res, 'Report log not found', 'NOT_FOUND', 404);
    }

    return sendSuccess(res, updated, 'Report marked as read');
  } catch (error) {
    next(error);
  }
};

export const markAllReportsAsRead = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const shopId = new mongoose.Types.ObjectId(req.user!.shopId);
    const userId = req.user!.userId;

    const result = await DailyReportLog.updateMany(
      { shopId, readByUserIds: { $ne: userId } },
      { $addToSet: { readByUserIds: userId } }
    );

    return sendSuccess(
      res,
      { markedCount: result.modifiedCount },
      'All reports marked as read'
    );
  } catch (error) {
    next(error);
  }
};

export const getStockTransactionsAudit = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const shopId = new mongoose.Types.ObjectId(req.user!.shopId);
    const productId = typeof req.query.productId === 'string' ? req.query.productId.trim() : '';
    const limit = Math.min(Math.max(parseInt(req.query.limit as string, 10) || 50, 1), 200);

    const query: Record<string, any> = { shopId };
    if (productId) {
      if (!mongoose.Types.ObjectId.isValid(productId)) {
        return sendError(res, 'Invalid productId', 'VALIDATION_ERROR', 400);
      }
      query.productId = new mongoose.Types.ObjectId(productId);
    }

    const transactions = await InventoryTransaction.find(query)
      .populate('productId', 'name sku unit')
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    return sendSuccess(res, transactions, 'Stock transactions retrieved successfully');
  } catch (error) {
    next(error);
  }
};

export const registerPushToken = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { expoPushToken, platform, deviceName } = req.body;
    const record = await registerPushTokenService({
      shopId: req.user!.shopId,
      userId: req.user!.userId,
      expoPushToken,
      platform,
      deviceName,
    });
    return sendSuccess(res, record, 'Push token registered successfully');
  } catch (error) {
    next(error);
  }
};

export const deactivatePushToken = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const expoPushToken = req.body?.expoPushToken || (req.query.expoPushToken as string | undefined);
    const result = await deactivatePushTokenService({
      shopId: req.user!.shopId,
      userId: req.user!.userId,
      expoPushToken,
    });
    return sendSuccess(res, result, 'Push token deactivated successfully');
  } catch (error) {
    next(error);
  }
};

export const triggerOwnerAppTestReport = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const shopId = req.user!.shopId;
    const { dateString } = getLocalTimeInfo('Asia/Kolkata');

    const result = await dispatchDailyReportToOwnerApp(shopId, {
      dateStr: dateString,
      channelsSent: ['APP'],
    });

    if (!result.success) {
      return sendError(res, result.error || 'Failed to trigger Owner App report', 'SERVER_ERROR', 500);
    }

    return sendSuccess(
      res,
      {
        reportLogId: result.reportLog?._id,
        dateStr: dateString,
        activeDevicesCount: result.activeDevicesCount,
        sentCount: result.sentCount,
        failedCount: result.failedCount,
      },
      'Owner App test report generated and pushed!'
    );
  } catch (error) {
    next(error);
  }
};
