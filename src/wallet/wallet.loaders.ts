import DataLoader from 'dataloader';
import type { WalletService } from './wallet.service.js';
import type {
  AccountSummaryRow,
  AccountTransactionRow,
} from './wallet.types.js';

export interface WalletLoaders {
  accountSummary: DataLoader<number, AccountSummaryRow>;
  accountTransactions: DataLoader<number, AccountTransactionRow[]>;
}

export interface GraphQLContext {
  loaders: WalletLoaders;
}

export function createWalletLoaders(
  walletService: WalletService,
): WalletLoaders {
  return {
    accountSummary: new DataLoader<number, AccountSummaryRow>(
      async (accountIds) => {
        const rows = await walletService.getAccountSummaries(accountIds);
        const byId = new Map(rows.map((row) => [row.accountId, row]));
        return accountIds.map(
          (id) =>
            byId.get(id) ?? {
              accountId: id,
              balance: '0.00',
              available: '0.00',
            },
        );
      },
    ),

    accountTransactions: new DataLoader<number, AccountTransactionRow[]>(
      async (accountIds) => {
        const rows =
          await walletService.getTransactionsByAccountIds(accountIds);
        const byId = new Map<number, AccountTransactionRow[]>();

        for (const row of rows) {
          const list = byId.get(row.accountId);
          if (list) {
            list.push(row);
          } else {
            byId.set(row.accountId, [row]);
          }
        }

        return accountIds.map((id) => byId.get(id) ?? []);
      },
    ),
  };
}
