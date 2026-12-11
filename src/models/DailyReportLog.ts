import mongoose, { Document, Schema } from 'mongoose';

export interface IDailyReportLog extends Document {
  shopId: mongoose.Types.ObjectId;
  dateStr: string;
  title: string;
  shortSummary: string;
  message: string;
  summarySnapshot: Record<string, any>;
  channelsSent: string[];
  readByUserIds: string[];
  createdAt: Date;
}

const dailyReportLogSchema = new Schema<IDailyReportLog>(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
    dateStr: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    shortSummary: { type: String, required: true },
    message: { type: String, required: true },
    summarySnapshot: { type: Schema.Types.Mixed, default: {} },
    channelsSent: { type: [String], default: [] },
    readByUserIds: { type: [String], default: [] },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

dailyReportLogSchema.index({ shopId: 1, createdAt: -1 });

export const DailyReportLog = mongoose.model<IDailyReportLog>(
  'DailyReportLog',
  dailyReportLogSchema
);
