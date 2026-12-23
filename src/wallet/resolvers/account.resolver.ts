import { Context, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { AccountModel } from '../models/account.model.js';
import { TransactionModel } from '../models/transaction.model.js';
import type { GraphQLContext } from '../wallet.loaders.js';

@Resolver(() => AccountModel)
export class AccountResolver {
  @ResolveField(() => String)
  async balance(
    @Parent() account: AccountModel,
    @Context() ctx: GraphQLContext,
  ) {
    const summary = await ctx.loaders.accountSummary.load(account.id);
    return summary.balance;
  }

  @ResolveField(() => String)
  async available(
    @Parent() account: AccountModel,
    @Context() ctx: GraphQLContext,
  ) {
    const summary = await ctx.loaders.accountSummary.load(account.id);
    return summary.available;
  }

  @ResolveField(() => [TransactionModel])
  async transactions(
    @Parent() account: AccountModel,
    @Context() ctx: GraphQLContext,
  ) {
    return ctx.loaders.accountTransactions.load(account.id);
  }
}
