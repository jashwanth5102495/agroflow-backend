import mongoose, { Document, Schema } from 'mongoose';

export interface IDevicePushToken extends Document {
  shopId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  expoPushToken: string;
  platform: 'android' | 'ios';
  deviceName?: string;
  isActive: boolean;
  lastUsedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const devicePushTokenSchema = new Schema<IDevicePushToken>(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    expoPushToken: { type: String, required: true, trim: true },
    platform: {
      type: String,
      enum: ['android', 'ios'],
      default: 'android',
      required: true,
    },
    deviceName: { type: String, trim: true },
    isActive: { type: Boolean, default: true },
    lastUsedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

devicePushTokenSchema.index({ userId: 1, shopId: 1, expoPushToken: 1 }, { unique: true });
devicePushTokenSchema.index({ shopId: 1, isActive: 1 });

export const DevicePushToken = mongoose.model<IDevicePushToken>(
  'DevicePushToken',
  devicePushTokenSchema
);
