import { Args, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { AccountModel } from '../models/account.model.js';
import { MonthlyStatModel } from '../models/monthly-stat.model.js';
import { UserModel } from '../models/user.model.js';
import { WalletService } from '../wallet.service.js';

@Resolver(() => UserModel)
export class UserResolver {
  constructor(private readonly walletService: WalletService) {}

  @Query(() => UserModel, { nullable: true })
  async user(@Args('name', { type: () => String }) name: string) {
    return this.walletService.findUserByName(name);
  }

  @ResolveField(() => [AccountModel])
  async accounts(@Parent() user: UserModel) {
    return this.walletService.findAccountsByUserId(user.id);
  }

  @ResolveField(() => [MonthlyStatModel])
  monthlyStats(
    @Parent() user: UserModel,
    @Args('currency', { type: () => String, nullable: true }) currency?: string,
  ) {
    return this.walletService.getMonthlyStats(user.id, currency);
  }
}
