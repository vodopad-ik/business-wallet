import { ApolloServerPluginLandingPageLocalDefault } from '@apollo/server/plugin/landingPage/default';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { AppResolver } from './app.resolver.js';
import { HealthController } from './health.controller.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { createWalletLoaders } from './wallet/wallet.loaders.js';
import { WalletModule } from './wallet/wallet.module.js';
import { WalletService } from './wallet/wallet.service.js';

@Module({
  imports: [
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      imports: [WalletModule],
      inject: [WalletService],
      useFactory: (walletService: WalletService) => ({
        autoSchemaFile: true,
        playground: false,
        plugins: [ApolloServerPluginLandingPageLocalDefault()],
        context: () => ({ loaders: createWalletLoaders(walletService) }),
      }),
    }),
    PrismaModule,
    WalletModule,
  ],
  providers: [AppResolver],
  controllers: [HealthController],
})
export class AppModule {}
