import { describe, expect, it } from 'vitest';

import { S3StorageProvider } from '@/lib/storage/s3';

function provider(): S3StorageProvider {
  return new S3StorageProvider({
    bucket: 'albumforge',
    region: 'us-east-1',
    endpointUrl: 'http://localhost:9000',
    accessKeyId: 'test-access-key',
    secretAccessKey: 'test-secret-key',
    forcePathStyle: true,
    presignExpiresSeconds: 900,
  });
}

describe('S3StorageProvider', () => {
  it('presigns path-style downloads without network access', async () => {
    const storage = provider();
    try {
      const url = await storage.createDownloadUrl('assets/2026/a.jpg');
      expect(url).toContain('/albumforge/assets/2026/a.jpg');
      expect(url).toContain('X-Amz-Signature');
    } finally {
      await storage.close();
    }
  });

  it('presigns uploads with the declared content type', async () => {
    const storage = provider();
    try {
      const upload = await storage.createUploadUrl('assets/2026/a.jpg', {
        contentType: 'image/jpeg',
      });
      expect(upload).not.toBeNull();
      expect(upload?.method).toBe('PUT');
      expect(upload?.headers['Content-Type']).toBe('image/jpeg');
      expect(upload?.expiresInSeconds).toBe(900);
    } finally {
      await storage.close();
    }
  });
});
