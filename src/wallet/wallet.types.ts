import { TransactionStatus } from '../generated/prisma/enums.js';

export interface AccountSummaryRow {
  accountId: number;
  balance: string;
  available: string;
}

export interface AccountTransactionRow {
  accountId: number;
  id: number;
  amount: string;
  status: TransactionStatus;
  parentId: number | null;
  createdAt: Date;
}

export interface MonthlyStatRow {
  month: string;
  currency: string;
  income: string;
  expense: string;
  count: number;
}
