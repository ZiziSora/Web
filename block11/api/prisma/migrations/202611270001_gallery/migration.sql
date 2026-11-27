CREATE TABLE "User" ("id" TEXT PRIMARY KEY, "email" VARCHAR(254) NOT NULL UNIQUE, "displayName" VARCHAR(60) NOT NULL, "passwordHash" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE "Photo" ("id" TEXT PRIMARY KEY, "ownerId" TEXT NOT NULL REFERENCES "User"("id"), "title" VARCHAR(160) NOT NULL, "alt" VARCHAR(500) NOT NULL, "width" INTEGER NOT NULL, "height" INTEGER NOT NULL, "status" TEXT NOT NULL DEFAULT 'published', "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX "Photo_status_createdAt_id_idx" ON "Photo"("status", "createdAt", "id");
CREATE INDEX "Photo_ownerId_status_createdAt_id_idx" ON "Photo"("ownerId", "status", "createdAt", "id");
CREATE TABLE "PhotoVariant" ("id" TEXT PRIMARY KEY, "photoId" TEXT NOT NULL REFERENCES "Photo"("id") ON DELETE CASCADE, "key" TEXT NOT NULL UNIQUE, "format" TEXT NOT NULL DEFAULT 'webp', "width" INTEGER NOT NULL, "height" INTEGER NOT NULL, "bytes" INTEGER NOT NULL, "etag" TEXT NOT NULL, UNIQUE("photoId", "width"));
CREATE TABLE "StorageOperation" ("id" TEXT PRIMARY KEY, "kind" TEXT NOT NULL, "photoId" TEXT NOT NULL, "keys" TEXT[] NOT NULL, "leaseOwner" TEXT NOT NULL, "leaseUntil" TIMESTAMP(3) NOT NULL, "attempts" INTEGER NOT NULL DEFAULT 0, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX "StorageOperation_leaseUntil_idx" ON "StorageOperation"("leaseUntil");
CREATE TABLE "sessions" ("sid" VARCHAR PRIMARY KEY, "sess" JSON NOT NULL, "expire" TIMESTAMP(6) NOT NULL);
CREATE INDEX "sessions_expire_idx" ON "sessions"("expire");
