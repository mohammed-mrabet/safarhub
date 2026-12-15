import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import type { ChannelModel, ConfirmChannel } from 'amqplib';
import { connect } from 'amqplib';
import { PAYMENTS_CONFIG, PaymentsConfig } from '../config';

export const EXCHANGE = 'safarhub.events';

/** One connection to RabbitMQ, re-opened on failure. */
@Injectable()
export class AmqpConnection implements OnModuleDestroy {
  private readonly logger = new Logger(AmqpConnection.name);
  private model?: Promise<ChannelModel>;
  private publishChannel?: Promise<ConfirmChannel>;

  constructor(@Inject(PAYMENTS_CONFIG) private readonly config: PaymentsConfig) {}

  get enabled(): boolean {
    return Boolean(this.config.amqpUrl);
  }

  connection(): Promise<ChannelModel> {
    this.model ??= connect(this.config.amqpUrl!).then((model) => {
      model.on('error', (err) => this.logger.error(`AMQP connection error: ${err.message}`));
      model.on('close', () => {
        this.model = undefined;
        this.publishChannel = undefined;
      });
      return model;
    }).catch((err) => {
      this.model = undefined;
      throw err;
    });
    return this.model;
  }

  /** A channel with publisher confirms: a message counts as sent once RabbitMQ acknowledged it. */
  confirmChannel(): Promise<ConfirmChannel> {
    this.publishChannel ??= this.connection().then(async (model) => {
      const ch = await model.createConfirmChannel();
      ch.on('error', (err) => this.logger.error(`AMQP channel error: ${err.message}`));
      ch.on('close', () => (this.publishChannel = undefined));
      await ch.assertExchange(EXCHANGE, 'topic', { durable: true });
      return ch;
    }).catch((err) => {
      this.publishChannel = undefined;
      throw err;
    });
    return this.publishChannel;
  }

  async onModuleDestroy(): Promise<void> {
    const model = await this.model?.catch(() => undefined);
    await model?.close().catch(() => undefined);
  }
}
