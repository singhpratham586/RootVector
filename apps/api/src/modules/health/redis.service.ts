import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { createClient } from 'redis';
import { AppConfig } from '../../config/environment';

@Injectable()
export class RedisService implements OnApplicationShutdown {
  private readonly client;
  private pending?: Promise<void>;

  constructor(config: AppConfig) {
    this.client = createClient({
      url: config.values.REDIS_URL,
      disableOfflineQueue: true,
      socket: { connectTimeout: 1500, reconnectStrategy: false },
    });
    // Client errors also reject pending commands. Never log raw socket details.
    this.client.on('error', () => {});
  }

  ping() {
    this.pending ??= this.probe().finally(() => {
      this.pending = undefined;
    });
    return this.pending;
  }

  private async probe() {
    // A peer can accept TCP and then stall during the handshake or command.
    // Close the dedicated connection so the next check can start cleanly.
    const timer = setTimeout(() => this.disconnect(), 2000);
    try {
      if (!this.client.isReady) await this.client.connect();
      if ((await this.client.ping()) !== 'PONG') throw new Error('Unexpected Redis response');
    } finally {
      clearTimeout(timer);
    }
  }

  private disconnect() {
    if (this.client.isOpen) this.client.destroy();
  }

  onApplicationShutdown() {
    this.disconnect();
  }
}
