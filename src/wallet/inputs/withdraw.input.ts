import { Field, InputType, Int } from '@nestjs/graphql';

@InputType()
export class WithdrawInput {
  @Field(() => Int)
  accountId!: number;

  @Field(() => String)
  amount!: string;

  @Field(() => String, { nullable: true })
  idempotencyKey?: string;
}
