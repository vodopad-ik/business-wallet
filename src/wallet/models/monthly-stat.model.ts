import { Field, Int, ObjectType } from '@nestjs/graphql';

@ObjectType('MonthlyStat')
export class MonthlyStatModel {
  @Field(() => String)
  month!: string;

  @Field(() => String)
  income!: string;

  @Field(() => String)
  expense!: string;

  @Field(() => Int)
  count!: number;
}
