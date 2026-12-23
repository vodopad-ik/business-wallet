import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  TransactionStatus,
  type Transaction as PrismaTransaction,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DepositInput } from './inputs/deposit.input.js';
import { TransferInput } from './inputs/transfer.input.js';
import { WithdrawInput } from './inputs/withdraw.input.js';
import { TransactionModel } from './models/transaction.model.js';
import {
  AccountSummaryRow,
  AccountTransactionRow,
  MonthlyStatRow,
} from './wallet.types.js';

@Injectable()
export class WalletService {
  constructor(private readonly prisma: PrismaService) {}

  private parsePositiveAmount(raw: string): Prisma.Decimal {
    if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
      throw new BadRequestException(
        'Amount must be a positive decimal with up to 2 decimal places',
      );
    }
    const amount = new Prisma.Decimal(raw);
    if (amount.lte(0)) {
      throw new BadRequestException('Amount must be greater than zero');
    }
    return amount;
  }

  private async getAccountAvailable(
    tx: Prisma.TransactionClient,
    accountId: number,
  ): Promise<Prisma.Decimal> {
    const rows = await tx.$queryRaw<Array<{ available: string }>>`
    SELECT (
      COALESCE(SUM(CASE WHEN t.status = 'COMPLETED' AND t.account_to = ${accountId} THEN t.amount ELSE 0.00 END), 0.00)
      - COALESCE(SUM(CASE WHEN t.status = 'COMPLETED' AND t.account_from = ${accountId} THEN t.amount ELSE 0.00 END), 0.00)
      - COALESCE(SUM(
          CASE
            WHEN t.status = 'HELD'
              AND t.account_from = ${accountId}
              AND NOT EXISTS (SELECT 1 FROM transactions c WHERE c.parent_id = t.id)
            THEN t.amount
            ELSE 0.00
          END
        ), 0.00)
    )::numeric(18, 2)::text AS "available"
    FROM transactions t
    WHERE t.account_from = ${accountId} OR t.account_to = ${accountId}
  `;
    return new Prisma.Decimal(rows[0]?.available ?? '0.00');
  }

  private mapTransaction(tx: PrismaTransaction): TransactionModel {
    return {
      id: tx.id,
      amount: tx.amount.toFixed(2),
      status: tx.status,
      parentId: tx.parentId,
      createdAt: tx.createdAt,
      accountFromId: tx.accountFromId,
      accountToId: tx.accountToId,
    };
  }

  async findUserByName(name: string) {
    return this.prisma.user.findUnique({ where: { name } });
  }

  async findAccountsByUserId(userId: number) {
    return this.prisma.account.findMany({
      where: { userId },
      orderBy: { id: 'asc' },
    });
  }

  async getAccountSummaries(
    accountIds: readonly number[],
  ): Promise<AccountSummaryRow[]> {
    if (accountIds.length === 0) {
      return [];
    }
    return this.prisma.$queryRaw<AccountSummaryRow[]>`
    SELECT
  a.id AS "accountId",
  (
    COALESCE(SUM(CASE WHEN t.status = 'COMPLETED' AND t.account_to = a.id THEN t.amount ELSE 0.00 END), 0.00)
    - COALESCE(SUM(CASE WHEN t.status = 'COMPLETED' AND t.account_from = a.id THEN t.amount ELSE 0.00 END), 0.00)
  )::numeric(18, 2)::text AS "balance",
  (
    COALESCE(SUM(CASE WHEN t.status = 'COMPLETED' AND t.account_to = a.id THEN t.amount ELSE 0.00 END), 0.00)
    - COALESCE(SUM(CASE WHEN t.status = 'COMPLETED' AND t.account_from = a.id THEN t.amount ELSE 0.00 END), 0.00)
    - COALESCE(SUM(
        CASE
          WHEN t.status = 'HELD'
            AND t.account_from = a.id
            AND NOT EXISTS (SELECT 1 FROM transactions c WHERE c.parent_id = t.id)
          THEN t.amount
          ELSE 0.00
        END
      ), 0.00)
  )::numeric(18, 2)::text AS "available"
FROM accounts a
LEFT JOIN transactions t
  ON t.account_from = a.id OR t.account_to = a.id
WHERE a.id = ANY(${[...accountIds]}::int[])
GROUP BY a.id

  `;
  }

  async getTransactionsByAccountIds(accountIds: readonly number[]) {
    if (accountIds.length === 0) {
      return [];
    }

    return this.prisma.$queryRaw<AccountTransactionRow[]>`SELECT
  a.id AS "accountId",
  t.id,
  CASE
    WHEN t.account_to = a.id THEN t.amount
    ELSE -t.amount
  END::numeric(18, 2)::text AS "amount",
  t.status,
  t.parent_id AS "parentId",
  t.created_at AS "createdAt"
FROM accounts a
JOIN transactions t
  ON t.account_from = a.id OR t.account_to = a.id
WHERE a.id = ANY(${[...accountIds]}::int[])
  AND t.status = 'COMPLETED'
ORDER BY t.created_at ASC, t.id ASC`;
  }

  async getMonthlyStats(userId: number, currency?: string) {
    return this.prisma.$queryRaw<MonthlyStatRow[]>`WITH RECURSIVE user_tx AS (
  SELECT
    t.id,
    t.account_from,
    t.account_to,
    t.amount,
    t.created_at,
    t.parent_id,
    COALESCE(
      CASE WHEN af.user_id = ${userId} THEN af.currency END,
      at2.currency
    ) AS tx_currency,
    COALESCE(at2.user_id = ${userId}, FALSE) AS is_incoming
  FROM transactions t
  LEFT JOIN accounts af ON af.id = t.account_from
  LEFT JOIN accounts at2 ON at2.id = t.account_to
  WHERE t.status = 'COMPLETED'
    AND (af.user_id = ${userId} OR at2.user_id = ${userId})
    AND NOT (COALESCE(af.user_id, -1) = ${userId} AND COALESCE(at2.user_id, -1) = ${userId})
),
tx_roots AS (
  SELECT
    ut.id,
    ut.tx_currency,
    ut.amount,
    ut.created_at,
    ut.is_incoming,
    ut.account_from AS root_account_from,
    ut.account_to AS root_account_to,
    ut.parent_id AS cur_parent_id
  FROM user_tx ut
  UNION ALL
  SELECT
    r.id,
    r.tx_currency,
    r.amount,
    r.created_at,
    r.is_incoming,
    p.account_from,
    p.account_to,
    p.parent_id
  FROM tx_roots r
  JOIN transactions p ON p.id = r.cur_parent_id AND p.status = 'COMPLETED'
),
resolved_tx AS (
  SELECT
    r.id,
    r.tx_currency,
    r.amount,
    r.created_at,
    r.is_incoming,
    r.root_account_from,
    r.root_account_to
  FROM tx_roots r
  WHERE NOT EXISTS (
    SELECT 1 FROM transactions p
    WHERE p.id = r.cur_parent_id AND p.status = 'COMPLETED'
  )
)
SELECT
  to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS "month",
  TRIM(t.tx_currency) AS "currency",
  SUM(
    CASE
      WHEN rat.user_id = ${userId} AND t.is_incoming THEN t.amount
      WHEN rat.user_id = ${userId} AND NOT t.is_incoming THEN -t.amount
      ELSE 0.00
    END
  )::numeric(18, 2)::text AS "income",
  SUM(
    CASE
      WHEN raf.user_id = ${userId} AND NOT t.is_incoming THEN t.amount
      WHEN raf.user_id = ${userId} AND t.is_incoming THEN -t.amount
      ELSE 0.00
    END
  )::numeric(18, 2)::text AS "expense",
  COUNT(*)::int AS "count"
FROM resolved_tx t
LEFT JOIN accounts raf ON raf.id = t.root_account_from
LEFT JOIN accounts rat ON rat.id = t.root_account_to
WHERE (${currency ?? null}::text IS NULL OR TRIM(t.tx_currency) = ${currency ?? null})
GROUP BY "month", TRIM(t.tx_currency)
ORDER BY "month" ASC, "currency" ASC`;
  }

  async withdraw(input: WithdrawInput): Promise<TransactionModel> {
    const amount = this.parsePositiveAmount(input.amount);

    return this.prisma.$transaction(async (tx) => {
      const accounts = await tx.$queryRaw<
        Array<{ id: number; currency: string }>
      >`
      SELECT id, TRIM(currency) AS currency
      FROM accounts
      WHERE id = ${input.accountId}
      FOR UPDATE
    `;
      if (accounts.length === 0) {
        throw new NotFoundException(`Account ${input.accountId} not found`);
      }
      const idempotencyKey = input.idempotencyKey?.trim() || null;
      if (idempotencyKey) {
        const existing = await tx.transaction.findUnique({
          where: { idempotencyKey },
        });
        if (existing) {
          return this.mapTransaction(existing);
        }
      }

      const available = await this.getAccountAvailable(tx, input.accountId);
      if (available.lt(amount)) {
        throw new BadRequestException('Insufficient available funds');
      }

      const created = await tx.transaction.create({
        data: {
          accountFromId: input.accountId,
          accountToId: null,
          amount,
          status: TransactionStatus.COMPLETED,
          idempotencyKey,
        },
      });
      return this.mapTransaction(created);
    });
  }

  async deposit(input: DepositInput): Promise<TransactionModel> {
    const amount = this.parsePositiveAmount(input.amount);

    return this.prisma.$transaction(async (tx) => {
      const accounts = await tx.$queryRaw<
        Array<{ id: number; currency: string }>
      >`
      SELECT id, TRIM(currency) AS currency
      FROM accounts
      WHERE id = ${input.accountId}
      FOR UPDATE
    `;
      if (accounts.length === 0) {
        throw new NotFoundException(`Account ${input.accountId} not found`);
      }

      const idempotencyKey = input.idempotencyKey?.trim() || null;
      if (idempotencyKey) {
        const existing = await tx.transaction.findUnique({
          where: { idempotencyKey },
        });
        if (existing) {
          return this.mapTransaction(existing);
        }
      }

      const created = await tx.transaction.create({
        data: {
          accountFromId: null,
          accountToId: input.accountId,
          amount,
          status: TransactionStatus.COMPLETED,
          idempotencyKey,
        },
      });
      return this.mapTransaction(created);
    });
  }

  async transfer(input: TransferInput): Promise<TransactionModel> {
    if (input.fromAccountId === input.toAccountId) {
      throw new BadRequestException('Cannot transfer to the same account');
    }

    const amount = this.parsePositiveAmount(input.amount);

    return this.prisma.$transaction(async (tx) => {
      const [firstId, secondId] =
        input.fromAccountId < input.toAccountId
          ? [input.fromAccountId, input.toAccountId]
          : [input.toAccountId, input.fromAccountId];
      const accounts = await tx.$queryRaw<
        Array<{ id: number; currency: string }>
      >`
      SELECT id, TRIM(currency) AS currency
FROM accounts
WHERE id IN (${firstId}, ${secondId})
ORDER BY id ASC
FOR UPDATE
    `;
      const fromAccount = accounts.find((a) => a.id === input.fromAccountId);
      const toAccount = accounts.find((a) => a.id === input.toAccountId);

      if (!fromAccount) {
        throw new NotFoundException(`Account ${input.fromAccountId} not found`);
      }
      if (!toAccount) {
        throw new NotFoundException(`Account ${input.toAccountId} not found`);
      }

      if (fromAccount.currency !== toAccount.currency) {
        throw new BadRequestException('Currency mismatch');
      }

      const idempotencyKey = input.idempotencyKey?.trim() || null;
      if (idempotencyKey) {
        const existing = await tx.transaction.findUnique({
          where: { idempotencyKey: idempotencyKey },
        });
        if (existing) {
          return this.mapTransaction(existing);
        }
      }

      const available = await this.getAccountAvailable(tx, input.fromAccountId);
      if (available.lt(amount)) {
        throw new BadRequestException('Insufficient available funds');
      }

      const created = await tx.transaction.create({
        data: {
          accountFromId: input.fromAccountId,
          accountToId: input.toAccountId,
          amount,
          status: TransactionStatus.COMPLETED,
          idempotencyKey,
        },
      });
      return this.mapTransaction(created);
    });
  }
}
