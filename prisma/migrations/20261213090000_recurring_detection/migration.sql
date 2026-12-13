-- Phase 6: recurring items are detected by ByteWollf (or added by hand)
-- instead of coming from Plaid. The table has never held rows before this
-- phase, so replacing columns loses nothing.

-- CreateEnum
CREATE TYPE "RecurringSource" AS ENUM ('DETECTED', 'MANUAL');

-- DropIndex
DROP INDEX "recurring_stream_plaidStreamId_key";

-- AlterTable
ALTER TABLE "recurring_stream" DROP COLUMN "plaidStreamId",
ADD COLUMN     "detectionKey" TEXT,
ADD COLUMN     "isDismissed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "logoUrl" TEXT,
ADD COLUMN     "transactionCount" INTEGER NOT NULL DEFAULT 0,
DROP COLUMN "source",
ADD COLUMN     "source" "RecurringSource" NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "recurring_stream_userId_detectionKey_key" ON "recurring_stream"("userId", "detectionKey");

