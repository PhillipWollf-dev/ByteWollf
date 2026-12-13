-- Phase 7: credit cards and lines of credit become debts too, plus the
-- extra details Plaid Liabilities provides. Only adds columns/values.

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LoanType" ADD VALUE 'CREDIT_CARD';
ALTER TYPE "LoanType" ADD VALUE 'LINE_OF_CREDIT';

-- AlterTable
ALTER TABLE "loan" ADD COLUMN     "creditLimit" DECIMAL(19,4),
ADD COLUMN     "hasBankDetails" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isOverdue" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "statementBalance" DECIMAL(19,4),
ADD COLUMN     "userModified" BOOLEAN NOT NULL DEFAULT false;

