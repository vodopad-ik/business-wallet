import { Module } from '@nestjs/common';
import { AccountResolver } from './resolvers/account.resolver.js';
import { UserResolver } from './resolvers/user.resolver.js';
import { WalletMutationResolver } from './resolvers/wallet-mutation.resolver.js';
import { WalletService } from './wallet.service.js';

@Module({
  providers: [
    WalletService,
    UserResolver,
    AccountResolver,
    WalletMutationResolver,
  ],
  exports: [WalletService],
})
export class WalletModule {}
