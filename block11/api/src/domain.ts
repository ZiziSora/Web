export class AppError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export type PublicUser = { id: string; displayName: string };
export type User = PublicUser & { email: string; passwordHash: string; createdAt: Date };
export type Variant = { id: string; photoId: string; key: string; format: string; width: number; height: number; bytes: number; etag: string };
export type Photo = { id: string; ownerId: string; title: string; alt: string; width: number; height: number; status: string; createdAt: Date; owner: PublicUser; variants: Variant[] };
export type Operation = { id: string; kind: string; photoId: string; keys: string[]; leaseOwner: string; leaseUntil: Date; attempts: number; createdAt: Date };
export type NewPhoto = Omit<Photo, 'owner'>;
export interface Repository {
  userByEmail(email: string): Promise<User | null>;
  userById(id: string): Promise<User | null>;
  createUser(user: User): Promise<User>;
  list(page: number, ownerId?: string): Promise<{ photos: Photo[]; total: number }>;
  photo(id: string): Promise<Photo | null>;
  edit(id: string, ownerId: string, values: {title: string; alt: string}): Promise<boolean>;
  createOperation(operation: Operation): Promise<void>;
  renew(id: string, owner: string, until: Date): Promise<boolean>;
  publish(photo: NewPhoto, operationId: string, leaseOwner: string): Promise<void>;
  hide(id: string, ownerId: string, operation: Operation): Promise<boolean>;
  release(id: string, owner: string): Promise<void>;
  claimDue(owner: string, until: Date): Promise<Operation | null>;
  finish(operation: Operation): Promise<void>;
  retry(operation: Operation, until: Date): Promise<void>;
}
export function serializePhoto(photo: Photo) {
  return { id: photo.id, ownerId: photo.ownerId, title: photo.title, alt: photo.alt, width: photo.width, height: photo.height,
    createdAt: photo.createdAt.toISOString(), owner: photo.owner,
    variants: photo.variants.map(v => ({ width: v.width, height: v.height, bytes: v.bytes, url: `/media/${photo.id}/${v.width}.webp` })).sort((a,b) => a.width-b.width) };
}
