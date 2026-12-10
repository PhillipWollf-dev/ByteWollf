-- CreateEnum
CREATE TYPE "DataSource" AS ENUM ('PLAID', 'MANUAL');

-- CreateEnum
CREATE TYPE "ItemStatus" AS ENUM ('ACTIVE', 'LOGIN_REQUIRED', 'PENDING_EXPIRATION', 'REVOKED', 'ERROR');

-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('DEPOSITORY', 'CREDIT', 'LOAN', 'INVESTMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "TransactionFlow" AS ENUM ('INCOME', 'EXPENSE', 'TRANSFER');

-- CreateEnum
CREATE TYPE "RecurringFrequency" AS ENUM ('WEEKLY', 'BIWEEKLY', 'SEMI_MONTHLY', 'MONTHLY', 'QUARTERLY', 'ANNUALLY', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "LoanType" AS ENUM ('AUTO', 'STUDENT', 'MORTGAGE', 'PERSONAL', 'OTHER');

-- CreateTable
CREATE TABLE "user" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session" (
    "id" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "token" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "userId" TEXT NOT NULL,

    CONSTRAINT "session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "account" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accessToken" TEXT,
    "refreshToken" TEXT,
    "idToken" TEXT,
    "accessTokenExpiresAt" TIMESTAMP(3),
    "refreshTokenExpiresAt" TIMESTAMP(3),
    "scope" TEXT,
    "password" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verification" (
    "id" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "verification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rateLimit" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "lastRequest" BIGINT NOT NULL,

    CONSTRAINT "rateLimit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plaid_item" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "plaidItemId" TEXT NOT NULL,
    "encryptedAccessToken" TEXT NOT NULL,
    "institutionId" TEXT,
    "institutionName" TEXT,
    "status" "ItemStatus" NOT NULL DEFAULT 'ACTIVE',
    "errorCode" TEXT,
    "transactionsCursor" TEXT,
    "consentExpiresAt" TIMESTAMP(3),
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "plaid_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financial_account" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "itemId" TEXT,
    "plaidAccountId" TEXT,
    "source" "DataSource" NOT NULL DEFAULT 'PLAID',
    "name" TEXT NOT NULL,
    "officialName" TEXT,
    "mask" TEXT,
    "type" "AccountType" NOT NULL,
    "subtype" TEXT,
    "currentBalance" DECIMAL(19,4),
    "availableBalance" DECIMAL(19,4),
    "creditLimit" DECIMAL(19,4),
    "isoCurrencyCode" TEXT NOT NULL DEFAULT 'USD',
    "isHidden" BOOLEAN NOT NULL DEFAULT false,
    "balanceUpdatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "financial_account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transaction" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "plaidTransactionId" TEXT,
    "pendingTransactionId" TEXT,
    "source" "DataSource" NOT NULL DEFAULT 'PLAID',
    "name" TEXT NOT NULL,
    "merchantName" TEXT,
    "amount" DECIMAL(19,4) NOT NULL,
    "isoCurrencyCode" TEXT NOT NULL DEFAULT 'USD',
    "date" DATE NOT NULL,
    "authorizedDate" DATE,
    "flow" "TransactionFlow" NOT NULL,
    "categoryPrimary" TEXT,
    "categoryDetailed" TEXT,
    "userCategory" TEXT,
    "isPending" BOOLEAN NOT NULL DEFAULT false,
    "paymentChannel" TEXT,
    "logoUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recurring_stream" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accountId" TEXT,
    "plaidStreamId" TEXT,
    "source" "DataSource" NOT NULL DEFAULT 'PLAID',
    "name" TEXT NOT NULL,
    "merchantName" TEXT,
    "category" TEXT,
    "isIncome" BOOLEAN NOT NULL,
    "averageAmount" DECIMAL(19,4) NOT NULL,
    "lastAmount" DECIMAL(19,4),
    "frequency" "RecurringFrequency" NOT NULL,
    "firstDate" DATE,
    "lastDate" DATE,
    "nextDate" DATE,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "userModified" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recurring_stream_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accountId" TEXT,
    "source" "DataSource" NOT NULL DEFAULT 'MANUAL',
    "name" TEXT NOT NULL,
    "lender" TEXT,
    "loanType" "LoanType" NOT NULL DEFAULT 'OTHER',
    "originalPrincipal" DECIMAL(19,4),
    "outstandingBalance" DECIMAL(19,4) NOT NULL,
    "interestRate" DECIMAL(7,4),
    "monthlyPayment" DECIMAL(19,4),
    "nextPaymentDate" DATE,
    "originationDate" DATE,
    "maturityDate" DATE,
    "termMonths" INTEGER,
    "lastPaymentAmount" DECIMAL(19,4),
    "lastPaymentDate" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "balance_snapshot" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "currentBalance" DECIMAL(19,4) NOT NULL,
    "availableBalance" DECIMAL(19,4),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "balance_snapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_email_key" ON "user"("email");

-- CreateIndex
CREATE INDEX "session_userId_idx" ON "session"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "session_token_key" ON "session"("token");

-- CreateIndex
CREATE INDEX "account_userId_idx" ON "account"("userId");

-- CreateIndex
CREATE INDEX "verification_identifier_idx" ON "verification"("identifier");

-- CreateIndex
CREATE UNIQUE INDEX "rateLimit_key_key" ON "rateLimit"("key");

-- CreateIndex
CREATE UNIQUE INDEX "plaid_item_plaidItemId_key" ON "plaid_item"("plaidItemId");

-- CreateIndex
CREATE INDEX "plaid_item_userId_idx" ON "plaid_item"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "financial_account_plaidAccountId_key" ON "financial_account"("plaidAccountId");

-- CreateIndex
CREATE INDEX "financial_account_userId_idx" ON "financial_account"("userId");

-- CreateIndex
CREATE INDEX "financial_account_itemId_idx" ON "financial_account"("itemId");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_plaidTransactionId_key" ON "transaction"("plaidTransactionId");

-- CreateIndex
CREATE INDEX "transaction_userId_date_idx" ON "transaction"("userId", "date" DESC);

-- CreateIndex
CREATE INDEX "transaction_accountId_date_idx" ON "transaction"("accountId", "date" DESC);

-- CreateIndex
CREATE INDEX "transaction_userId_categoryPrimary_idx" ON "transaction"("userId", "categoryPrimary");

-- CreateIndex
CREATE UNIQUE INDEX "recurring_stream_plaidStreamId_key" ON "recurring_stream"("plaidStreamId");

-- CreateIndex
CREATE INDEX "recurring_stream_userId_isActive_idx" ON "recurring_stream"("userId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "loan_accountId_key" ON "loan"("accountId");

-- CreateIndex
CREATE INDEX "loan_userId_idx" ON "loan"("userId");

-- CreateIndex
CREATE INDEX "balance_snapshot_userId_date_idx" ON "balance_snapshot"("userId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "balance_snapshot_accountId_date_key" ON "balance_snapshot"("accountId", "date");

-- AddForeignKey
ALTER TABLE "session" ADD CONSTRAINT "session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account" ADD CONSTRAINT "account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plaid_item" ADD CONSTRAINT "plaid_item_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_account" ADD CONSTRAINT "financial_account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_account" ADD CONSTRAINT "financial_account_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "plaid_item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction" ADD CONSTRAINT "transaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction" ADD CONSTRAINT "transaction_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "financial_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_stream" ADD CONSTRAINT "recurring_stream_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_stream" ADD CONSTRAINT "recurring_stream_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "financial_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan" ADD CONSTRAINT "loan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan" ADD CONSTRAINT "loan_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "financial_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "balance_snapshot" ADD CONSTRAINT "balance_snapshot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "balance_snapshot" ADD CONSTRAINT "balance_snapshot_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "financial_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;
