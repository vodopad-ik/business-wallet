/*
  Warnings:

  - You are about to alter the column `amount` on the `transactions` table. The data in that column could be lost. The data in that column will be cast from `DoublePrecision` to `Decimal(18,2)`.
  - A unique constraint covering the columns `[idempotency_key]` on the table `transactions` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[name]` on the table `users` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "idempotency_key" TEXT,
ALTER COLUMN "amount" SET DATA TYPE DECIMAL(18,2) USING ROUND("amount"::numeric, 2),
ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX "accounts_user_id_idx" ON "accounts"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "transactions_idempotency_key_key" ON "transactions"("idempotency_key");

-- CreateIndex
CREATE INDEX "transactions_parent_id_idx" ON "transactions"("parent_id");

-- CreateIndex
CREATE INDEX "transactions_account_to_status_idx" ON "transactions"("account_to", "status");

-- CreateIndex
CREATE INDEX "transactions_account_from_status_idx" ON "transactions"("account_from", "status");

-- CreateIndex
CREATE UNIQUE INDEX "users_name_key" ON "users"("name");

-- Check constraints
ALTER TABLE "transactions"
  ADD CONSTRAINT "transactions_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "transactions_account_present" CHECK ("account_from" IS NOT NULL OR "account_to" IS NOT NULL),
  ADD CONSTRAINT "transactions_no_self_transfer" CHECK ("account_from" IS DISTINCT FROM "account_to");

-- Fix SERIAL sequences after seeded explicit IDs
SELECT setval(pg_get_serial_sequence('users', 'id'), COALESCE((SELECT MAX(id) FROM users), 1), (SELECT COUNT(*) > 0 FROM users));
SELECT setval(pg_get_serial_sequence('accounts', 'id'), COALESCE((SELECT MAX(id) FROM accounts), 1), (SELECT COUNT(*) > 0 FROM accounts));
SELECT setval(pg_get_serial_sequence('transactions', 'id'), COALESCE((SELECT MAX(id) FROM transactions), 1), (SELECT COUNT(*) > 0 FROM transactions));