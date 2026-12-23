import { Args, Mutation, Resolver } from '@nestjs/graphql';
import { DepositInput } from '../inputs/deposit.input.js';
import { TransferInput } from '../inputs/transfer.input.js';
import { WithdrawInput } from '../inputs/withdraw.input.js';
import { TransactionModel } from '../models/transaction.model.js';
import { WalletService } from '../wallet.service.js';

@Resolver()
export class WalletMutationResolver {
  constructor(private readonly walletService: WalletService) {}

  @Mutation(() => TransactionModel)
  deposit(@Args('input') input: DepositInput) {
    return this.walletService.deposit(input);
  }

  @Mutation(() => TransactionModel)
  withdraw(@Args('input') input: WithdrawInput) {
    return this.walletService.withdraw(input);
  }

  @Mutation(() => TransactionModel)
  transfer(@Args('input') input: TransferInput) {
    return this.walletService.transfer(input);
  }
}
