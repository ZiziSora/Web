import {
  CreateBucketCommand, DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';

export interface Storage {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  remove(key: string): Promise<void>;
}

export function createStorage({ endpoint, bucket, accessKeyId, secretAccessKey }: {
  endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string;
}) {
  const client = new S3Client({
    endpoint, region: 'us-east-1', credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: true, maxAttempts: 2, requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  const request = () => ({ abortSignal: AbortSignal.timeout(15_000) });
  return {
    async init() {
      try {
        await client.send(new HeadBucketCommand({ Bucket: bucket }), request());
      } catch (error) {
        if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode !== 404) throw error;
        await client.send(new CreateBucketCommand({ Bucket: bucket }), request());
      }
    },
    async put(key: string, data: Buffer) {
      await client.send(new PutObjectCommand({
        Bucket: bucket, Key: key, Body: data, ContentType: 'image/webp',
      }), request());
    },
    async get(key: string) {
      const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }), request());
      if (!result.Body) throw new Error('Empty object response');
      return result.Body.transformToByteArray();
    },
    async remove(key: string) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }), request());
    },
    close: () => client.destroy(),
  };
}
