import { Global, Module } from '@nestjs/common';
import { AppConfig } from './environment';

@Global()
@Module({ providers: [AppConfig], exports: [AppConfig] })
export class ConfigModule {}
