import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';
import type { NewPhoto, Operation, Repository, User } from './domain.js';
import { databaseConfig } from './config.js';

const include = { owner: { select: { id: true, displayName: true } }, variants: true } as const;
export function createDatabase(connection: string) {
  const {url, schema} = databaseConfig(connection);
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url, connectionTimeoutMillis: 15000, max: 5 }, { schema }) });
}
export class PrismaRepository implements Repository {
  constructor(public db: ReturnType<typeof createDatabase>) {}
  userByEmail(email: string) { return this.db.user.findUnique({ where: { email } }); }
  userById(id: string) { return this.db.user.findUnique({ where: { id } }); }
  createUser(user: User) { return this.db.user.create({ data: user }); }
  async list(page: number, ownerId?: string) {
    const where = { status: 'published', ...(ownerId ? {ownerId} : {}) };
    const [photos, total] = await this.db.$transaction([
      this.db.photo.findMany({ where, include, orderBy: [{createdAt: 'desc'}, {id: 'desc'}], skip: (page - 1) * 24, take: 24 }),
      this.db.photo.count({ where })
    ]);
    return {photos, total};
  }
  photo(id: string) { return this.db.photo.findUnique({ where: {id}, include }); }
  async edit(id: string, ownerId: string, values: {title: string; alt: string}) {
    return (await this.db.photo.updateMany({ where: { id, ownerId, status: 'published' }, data: values })).count === 1;
  }
  async createOperation(operation: Operation) { await this.db.storageOperation.create({ data: operation }); }
  async renew(id: string, owner: string, until: Date) {
    return (await this.db.storageOperation.updateMany({ where: {id, leaseOwner: owner, leaseUntil: {gt: new Date()}}, data: {leaseUntil: until} })).count === 1;
  }
  async publish(photo: NewPhoto, operationId: string, leaseOwner: string) {
    await this.db.$transaction(async tx => {
      // This write locks the lease row against a concurrent cleanup claim.
      const lock = await tx.storageOperation.updateMany({ where: {id: operationId, leaseOwner, leaseUntil: {gt: new Date()}}, data: {leaseUntil: new Date(Date.now() + 60_000)} });
      if (lock.count !== 1) throw new Error('Operation lease lost.');
      const {variants, ...data} = photo;
      await tx.photo.create({ data: {...data, variants: {create: variants.map(({photoId: _photoId, ...v}) => v)}} });
      await tx.storageOperation.delete({where: {id: operationId}});
    });
  }
  async hide(id: string, ownerId: string, operation: Operation) {
    return this.db.$transaction(async tx => {
      const result = await tx.photo.updateMany({where: {id, ownerId, status: 'published'}, data: {status: 'deleting'}});
      if (!result.count) return false;
      await tx.storageOperation.create({data: operation});
      return true;
    });
  }
  async release(id: string, owner: string) {
    await this.db.storageOperation.updateMany({where: {id, leaseOwner: owner}, data: {leaseUntil: new Date(0)}});
  }
  async claimDue(owner: string, until: Date) {
    const due = await this.db.storageOperation.findFirst({where: {leaseUntil: {lte: new Date()}}, orderBy: {leaseUntil: 'asc'}});
    if (!due) return null;
    const claim = await this.db.storageOperation.updateMany({where: {id: due.id, leaseOwner: due.leaseOwner, leaseUntil: due.leaseUntil}, data: {leaseOwner: owner, leaseUntil: until}});
    return claim.count ? {...due, leaseOwner: owner, leaseUntil: until} : null;
  }
  async finish(operation: Operation) {
    await this.db.$transaction(async tx => {
      const lock = await tx.storageOperation.deleteMany({where: {id: operation.id, leaseOwner: operation.leaseOwner}});
      if (!lock.count) return;
      if (operation.kind === 'delete') await tx.photo.deleteMany({where: {id: operation.photoId, status: 'deleting'}});
    });
  }
  async retry(operation: Operation, until: Date) {
    await this.db.storageOperation.updateMany({where: {id: operation.id, leaseOwner: operation.leaseOwner}, data: {leaseUntil: until, attempts: {increment: 1}}});
  }
}
