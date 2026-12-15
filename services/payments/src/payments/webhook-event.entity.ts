import { CreateDateColumn, Column, Entity, PrimaryColumn } from 'typeorm';
import { TIMESTAMP_TYPE } from '../common/column-types';

/** Provider webhook events already handled: Stripe delivers at least once and retries. */
@Entity('webhook_events')
export class WebhookEvent {
  @PrimaryColumn('varchar', { length: 64 })
  id: string;

  @Column('varchar', { length: 64 })
  type: string;

  @CreateDateColumn({ type: TIMESTAMP_TYPE })
  receivedAt: Date;
}
