import { Router, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';

const router = Router();

const sanitizeSegment = (value: string, fallback: string) => {
  const cleaned = value.replace(/[^a-zA-Z0-9._-]/g, '');
  return cleaned || fallback;
};

/**
 * Self-hosted Expo Updates Protocol v1 manifest endpoint.
 * Looks for staged OTA bundles in: ota_releases/<runtimeVersion>/<platform>/ota-manifest.json
 */
router.get('/manifest', (req: Request, res: Response) => {
  const platformHeader =
    (req.headers['expo-platform'] as string) ||
    (req.query.platform as string) ||
    'android';
  const runtimeHeader =
    (req.headers['expo-runtime-version'] as string) ||
    (req.query.runtimeVersion as string) ||
    '1.0.0';

  const platform = sanitizeSegment(platformHeader.toLowerCase(), 'android');
  const runtimeVersion = sanitizeSegment(runtimeHeader, '1.0.0');

  res.setHeader('expo-protocol-version', '1');
  res.setHeader('expo-sfv-version', '0');
  res.setHeader('cache-control', 'private, max-age=0');

  const manifestPath = path.join(
    process.cwd(),
    'ota_releases',
    runtimeVersion,
    platform,
    'ota-manifest.json'
  );

  if (!fs.existsSync(manifestPath)) {
    return res.status(200).json({ type: 'noUpdateAvailable' });
  }

  try {
    const raw = fs.readFileSync(manifestPath, 'utf8');
    const manifest = JSON.parse(raw);
    return res.status(200).json(manifest);
  } catch (err) {
    console.error('[OTA] Failed to read ota-manifest.json:', err);
    return res.status(200).json({ type: 'noUpdateAvailable' });
  }
});

/**
 * Serves staged OTA bundle & image assets safely from ota_releases/<runtimeVersion>/<platform>/
 */
router.use('/assets/:runtimeVersion/:platform', (req: Request, res: Response) => {
  const runtimeVersion = sanitizeSegment(String(req.params.runtimeVersion || '1.0.0'), '1.0.0');
  const platform = sanitizeSegment(String(req.params.platform || 'android').toLowerCase(), 'android');
  const relativeAsset = req.path.replace(/^\/+/, '').replace(/\.\./g, '');

  const baseDir = path.resolve(process.cwd(), 'ota_releases', runtimeVersion, platform);
  const filePath = path.resolve(baseDir, relativeAsset);

  if (!filePath.startsWith(baseDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    return res.status(404).json({ success: false, message: 'OTA asset not found' });
  }

  return res.sendFile(filePath);
});

export default router;
