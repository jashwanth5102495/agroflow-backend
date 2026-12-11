import mongoose from 'mongoose';
import { DevicePushToken } from '../models/DevicePushToken';
import { DailyReportLog } from '../models/DailyReportLog';
import { generateDailyReport } from './whatsapp.service';
import { OwnerRangeReportData } from './pdfReport.service';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

export interface DispatchAppReportOptions {
  dateStr?: string;
  precomputedReport?: Awaited<ReturnType<typeof generateDailyReport>>;
  channelsSent?: string[];
}

/**
 * Registers or re-activates an Expo push token for a shop owner/manager device.
 * Append/upsert only — never deletes records.
 */
export const registerPushTokenService = async (params: {
  shopId: string;
  userId: string;
  expoPushToken: string;
  platform?: 'android' | 'ios';
  deviceName?: string;
}) => {
  const cleanToken = (params.expoPushToken || '').trim();
  if (!cleanToken) {
    throw { message: 'expoPushToken is required', statusCode: 400 };
  }

  const record = await DevicePushToken.findOneAndUpdate(
    {
      userId: new mongoose.Types.ObjectId(params.userId),
      shopId: new mongoose.Types.ObjectId(params.shopId),
      expoPushToken: cleanToken,
    },
    {
      $set: {
        platform: params.platform === 'ios' ? 'ios' : 'android',
        deviceName: params.deviceName?.trim() || 'Android Device',
        isActive: true,
        lastUsedAt: new Date(),
      },
    },
    { new: true, upsert: true }
  );

  return record;
};

/**
 * Soft-deactivates an Expo push token (sets isActive: false; never deletes rows).
 */
export const deactivatePushTokenService = async (params: {
  shopId: string;
  userId: string;
  expoPushToken?: string;
}) => {
  const filter: Record<string, any> = {
    shopId: new mongoose.Types.ObjectId(params.shopId),
    userId: new mongoose.Types.ObjectId(params.userId),
  };

  if (params.expoPushToken && params.expoPushToken.trim()) {
    filter.expoPushToken = params.expoPushToken.trim();
  }

  const result = await DevicePushToken.updateMany(filter, {
    $set: { isActive: false },
  });

  return { deactivatedCount: result.modifiedCount };
};

/**
 * Sends a batch of messages to Expo Push API and soft-deactivates unregistered tokens.
 */
const sendExpoPushMessages = async (
  shopId: string,
  tokens: Array<{ _id: any; expoPushToken: string }>,
  title: string,
  body: string,
  data: Record<string, any>
): Promise<{ sentCount: number; failedCount: number }> => {
  if (tokens.length === 0) {
    return { sentCount: 0, failedCount: 0 };
  }

  const validTokens = tokens.filter(
    (t) =>
      t.expoPushToken &&
      (t.expoPushToken.startsWith('ExponentPushToken[') ||
        t.expoPushToken.startsWith('ExpoPushToken['))
  );

  if (validTokens.length === 0) {
    return { sentCount: 0, failedCount: 0 };
  }

  let sentCount = 0;
  let failedCount = 0;

  // Expo Push API accepts up to 100 messages per request
  for (let i = 0; i < validTokens.length; i += 100) {
    const chunk = validTokens.slice(i, i + 100);
    const payloads = chunk.map((t) => ({
      to: t.expoPushToken,
      sound: 'default',
      priority: 'high',
      channelId: 'daily-reports',
      title,
      body,
      data,
    }));

    try {
      const response = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payloads),
      });

      const resJson: any = await response.json().catch(() => ({}));
      const tickets = Array.isArray(resJson?.data) ? resJson.data : [];

      for (let idx = 0; idx < chunk.length; idx++) {
        const ticket = tickets[idx];
        const tokenDoc = chunk[idx];
        if (ticket?.status === 'ok') {
          sentCount++;
          await DevicePushToken.updateOne(
            { _id: tokenDoc._id },
            { $set: { lastUsedAt: new Date() } }
          ).catch(() => {});
        } else {
          failedCount++;
          const errDetail = ticket?.details?.error;
          if (errDetail === 'DeviceNotRegistered') {
            // Soft-deactivate unregistered token without deleting DB row
            await DevicePushToken.updateOne(
              { _id: tokenDoc._id },
              { $set: { isActive: false } }
            ).catch(() => {});
          }
        }
      }
    } catch (err: any) {
      failedCount += chunk.length;
      console.error(`[AppPush ${shopId}] Expo Push API request error:`, err?.message || err);
    }
  }

  return { sentCount, failedCount };
};

/**
 * Appends a DailyReportLog entry with the bilingual closing summary & snapshot,
 * and sends a high-priority push notification to all active owner devices for the shop.
 */
export interface DispatchAppReportResult {
  success: boolean;
  reportLog?: any;
  activeDevicesCount?: number;
  sentCount: number;
  failedCount: number;
  error?: string;
}

export const dispatchDailyReportToOwnerApp = async (
  shopId: string,
  options: DispatchAppReportOptions = {}
): Promise<DispatchAppReportResult> => {
  try {
    const dateStr =
      options.dateStr ||
      new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

    const dailyReport =
      options.precomputedReport || (await generateDailyReport(shopId, dateStr, 'daily'));

    const reportData = (dailyReport as any).reportData as OwnerRangeReportData | undefined;
    const s = reportData?.summary || {
      totalSales: dailyReport.totalGrossSales || 0,
      totalCash: 0,
      totalUpi: 0,
      totalCard: 0,
      totalCredit: 0,
      totalCollected: 0,
      totalCogs: 0,
      totalProfit: dailyReport.totalGrossProfit || 0,
      profitMargin: 0,
      totalCount: dailyReport.completedOrders || 0,
      totalOutstandingCredit: 0,
    };

    const shopName = reportData?.shopName || 'AgroFlow Store';
    const title = `${shopName}: Daily Report (${dateStr})`;
    const shortSummary =
      `Sales: ₹${s.totalSales.toLocaleString('en-IN')} (${s.totalCount} bills) | ` +
      `Profit: ₹${s.totalProfit.toLocaleString('en-IN')} (${s.profitMargin.toFixed(1)}%) | ` +
      `Collected: ₹${s.totalCollected.toLocaleString('en-IN')} | ` +
      `Dues: ₹${s.totalOutstandingCredit.toLocaleString('en-IN')}`;

    const summarySnapshot = {
      revenue: s.totalSales,
      cogs: s.totalCogs,
      profit: s.totalProfit,
      margin: Number(s.profitMargin.toFixed(1)),
      totalCount: s.totalCount,
      dateBillsCount: reportData?.dateBillsCount || 0,
      totalCollected: s.totalCollected,
      totalCredit: s.totalCredit,
      totalOutstandingCredit: s.totalOutstandingCredit,
      paymentBreakdown: reportData?.paymentBreakdown || {
        CASH: s.totalCash,
        UPI: s.totalUpi,
        CARD: s.totalCard,
        BANK_TRANSFER: 0,
        CREDIT: s.totalCredit,
        PARTIAL: 0,
      },
      purchasesSummary: reportData?.purchasesSummary || { count: 0, total: 0, paid: 0, due: 0 },
      topProducts: (reportData?.topSoldProducts || []).slice(0, 10),
      creditDues: (reportData?.creditFarmers || []).slice(0, 10),
      lowStock: reportData?.lowStockItems || [],
      zeroStock: reportData?.zeroStockItems || [],
    };

    const channels = Array.from(new Set([...(options.channelsSent || []), 'APP']));

    // 1. Append-only DailyReportLog insert
    const reportLog = await DailyReportLog.create({
      shopId: new mongoose.Types.ObjectId(shopId),
      dateStr,
      title,
      shortSummary,
      message: dailyReport.message,
      summarySnapshot,
      channelsSent: channels,
      readByUserIds: [],
    });

    // 2. Dispatch push notifications to active registered devices
    const activeTokens = await DevicePushToken.find({
      shopId: new mongoose.Types.ObjectId(shopId),
      isActive: true,
    })
      .select('_id expoPushToken')
      .lean();

    const pushStats = await sendExpoPushMessages(shopId, activeTokens, title, shortSummary, {
      type: 'DAILY_REPORT',
      reportLogId: reportLog._id.toString(),
      dateStr,
      shopId,
    });

    return {
      success: true,
      reportLog,
      activeDevicesCount: activeTokens.length,
      ...pushStats,
    };
  } catch (err: any) {
    console.error(`[AppPush ${shopId}] Failed to dispatch app daily report:`, err?.message || err);
    return {
      success: false,
      error: err?.message || 'Failed to dispatch app daily report',
      sentCount: 0,
      failedCount: 0,
    };
  }
};
