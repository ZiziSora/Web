import {Readable} from 'node:stream';
import session from 'express-session';
import {loadConfig} from '../src/config.js';
import {createApp} from '../src/app.js';
import type {NewPhoto, Operation, Photo, Repository, User} from '../src/domain.js';
import type {ObjectStorage} from '../src/storage.js';

export class MemoryRepository implements Repository {
  users = new Map<string, User>(); photos = new Map<string, Photo>(); operations = new Map<string, Operation>();
  failPublish = false; loseCommitAcknowledgment = false; unavailable = false;
  userByEmail = async (email: string) => [...this.users.values()].find(u=>u.email === email) ?? null;
  userById = async (id: string) => this.users.get(id) ?? null;
  async createUser(user: User) {if (await this.userByEmail(user.email)) throw Object.assign(new Error('duplicate'),{code:'P2002'}); this.users.set(user.id,user); return user;}
  async list(page: number, ownerId?: string) {const items=[...this.photos.values()].filter(p=>p.status==='published' && (!ownerId || p.ownerId===ownerId)).sort((a,b)=>b.createdAt.getTime()-a.createdAt.getTime() || b.id.localeCompare(a.id)); return {photos:items.slice((page-1)*24,page*24),total:items.length};}
  photo = async (id: string) => this.photos.get(id) ?? null;
  async edit(id: string, ownerId: string, values: {title: string; alt: string}) {const p=this.photos.get(id); if (!p || p.ownerId!==ownerId || p.status!=='published') return false; Object.assign(p,values); return true;}
  async createOperation(op: Operation) {this.operations.set(op.id,structuredClone(op));}
  async renew(id: string, owner: string, until: Date) {const op=this.operations.get(id); if (!op || op.leaseOwner!==owner || op.leaseUntil.getTime()<=Date.now()) return false; op.leaseUntil=until; return true;}
  async publish(photo: NewPhoto, operationId: string, leaseOwner: string) {
    if (this.failPublish || this.unavailable) throw new Error('database unavailable');
    const op=this.operations.get(operationId); if (!op || op.leaseOwner!==leaseOwner || op.leaseUntil.getTime()<=Date.now()) throw new Error('lease lost');
    const user=this.users.get(photo.ownerId)!;
    this.photos.set(photo.id,{...photo,owner:{id:user.id,displayName:user.displayName}});
    this.operations.delete(operationId);
    if (this.loseCommitAcknowledgment) throw new Error('commit acknowledgment lost');
  }
  async hide(id: string, ownerId: string, op: Operation) {const p=this.photos.get(id); if (!p || p.ownerId!==ownerId || p.status!=='published') return false; p.status='deleting'; this.operations.set(op.id,op); return true;}
  async release(id: string, owner: string) {if (this.unavailable) throw new Error('offline'); const op=this.operations.get(id); if(op?.leaseOwner===owner) op.leaseUntil=new Date(0);}
  async claimDue(owner: string, until: Date) {if (this.unavailable) throw new Error('offline'); const op=[...this.operations.values()].find(o=>o.leaseUntil.getTime()<=Date.now()); if (!op) return null; op.leaseOwner=owner;op.leaseUntil=until;return structuredClone(op);}
  async finish(op: Operation) {const current=this.operations.get(op.id);if(current?.leaseOwner!==op.leaseOwner)return; this.operations.delete(op.id);if(op.kind==='delete')this.photos.delete(op.photoId);}
  async retry(op: Operation, until: Date) {const current=this.operations.get(op.id);if(current?.leaseOwner===op.leaseOwner){current.leaseUntil=until;current.attempts++;}}
}
export class MemoryStorage implements ObjectStorage {
  objects=new Map<string,Buffer>(); puts=0; failPutAt=0; failDelete=false;
  async put(key: string,data: Buffer){this.puts++;if(this.failPutAt===this.puts)throw new Error('S3 write failed');this.objects.set(key,Buffer.from(data));}
  async delete(key:string){if(this.failDelete)throw new Error('S3 delete failed');this.objects.delete(key);}
  async get(key:string){const bytes=this.objects.get(key);if(!bytes)throw new Error('not found');return {body:Readable.from(bytes),bytes:bytes.length};}
}
export function fixture(overrides: Partial<ReturnType<typeof loadConfig>> = {}) {
  const config={...loadConfig({DATABASE_URL:'postgresql://localhost/postgres?schema=block11',SESSION_SECRET:'test-session-secret-with-at-least-32-bytes',S3_ACCESS_KEY:'test',S3_SECRET_KEY:'test',APP_ORIGIN:'http://localhost:5181'}),...overrides};
  const repo=new MemoryRepository(),storage=new MemoryStorage(),sessionStore=new session.MemoryStore();
  return {...createApp({config,repo,storage,sessionStore,disableRateLimit:true}),repo,storage,config,sessionStore};
}
