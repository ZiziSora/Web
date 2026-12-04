BEGIN;

CREATE SCHEMA IF NOT EXISTS "block12";
SET LOCAL search_path TO "block12";

CREATE TYPE "UploadStatus" AS ENUM ('WRITING', 'READY', 'ATTACHED', 'DELETING');

CREATE TABLE "Room" (
    "id" VARCHAR(32) NOT NULL,
    "name" TEXT NOT NULL,
    "lastSeq" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "Room_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Message" (
    "id" UUID NOT NULL,
    "roomId" VARCHAR(32) NOT NULL,
    "seq" INTEGER NOT NULL,
    "sessionId" UUID NOT NULL,
    "clientMessageId" UUID NOT NULL,
    "displayName" VARCHAR(48) NOT NULL,
    "html" TEXT NOT NULL,
    "requestHash" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Message_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Message_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "Upload" (
    "id" UUID NOT NULL,
    "roomId" VARCHAR(32) NOT NULL,
    "sessionId" UUID NOT NULL,
    "messageId" UUID,
    "objectKey" TEXT NOT NULL,
    "status" "UploadStatus" NOT NULL DEFAULT 'WRITING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "bytes" INTEGER NOT NULL,
    CONSTRAINT "Upload_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Upload_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Upload_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Message_sessionId_clientMessageId_key" ON "Message"("sessionId", "clientMessageId");
CREATE UNIQUE INDEX "Message_roomId_seq_key" ON "Message"("roomId", "seq");
CREATE UNIQUE INDEX "Upload_messageId_key" ON "Upload"("messageId");
CREATE UNIQUE INDEX "Upload_objectKey_key" ON "Upload"("objectKey");
CREATE INDEX "Upload_status_expiresAt_idx" ON "Upload"("status", "expiresAt");

INSERT INTO "Room" ("id", "name") VALUES ('chung', 'Phòng chung'), ('hoc-tap', 'Góc học tập');

COMMIT;
