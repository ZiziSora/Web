import { CreateBucketCommand, DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { Readable } from 'node:stream';
import type { Config } from './config.js';

export interface ObjectStorage {
  put(key: string, data: Buffer): Promise<void>;
  delete(key: string): Promise<void>;
  get(key: string): Promise<{ body: Readable; bytes?: number }>;
}
export class S3Storage implements ObjectStorage {
  client: S3Client;
  constructor(private config: Config['s3']) {
    this.client = new S3Client({ endpoint: config.endpoint, region: config.region, forcePathStyle: true,
      credentials: {accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey},
      requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
      maxAttempts: 2, requestHandler: { connectionTimeout: 5000, requestTimeout: 30000 } });
  }
  async init() {
    try { await this.client.send(new HeadBucketCommand({Bucket: this.config.bucket})); }
    catch (error) {
      if ((error as {$metadata?: {httpStatusCode?: number}}).$metadata?.httpStatusCode !== 404) throw error;
      await this.client.send(new CreateBucketCommand({Bucket: this.config.bucket}));
    }
    // No public-read ACL/policy is installed: credentials are required at the gateway.
  }
  async put(key: string, data: Buffer) {
    await this.client.send(new PutObjectCommand({Bucket: this.config.bucket, Key: key, Body: data, ContentType: 'image/webp', CacheControl: 'private, max-age=0'}));
  }
  async delete(key: string) { await this.client.send(new DeleteObjectCommand({Bucket: this.config.bucket, Key: key})); }
  async get(key: string) {
    const response = await this.client.send(new GetObjectCommand({Bucket: this.config.bucket, Key: key}));
    if (!response.Body) throw new Error('Missing S3 body.');
    return {body: response.Body as Readable, bytes: response.ContentLength};
  }
  close() { this.client.destroy(); }
}
