import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import { TIMESTAMP_TYPE } from '../common/column-types';

/**
 * Transactional outbox: the event is written in the same transaction as the
 * payment, then published by OutboxRelay. A charge is never "lost" because
 * RabbitMQ was down at that moment.
 */
@Entity('outbox_events')
@Index('IDX_outbox_pending', ['publishedAt', 'occurredAt'])
export class OutboxEvent {
  @PrimaryColumn('varchar', { length: 36 })
  id: string;

  @Column('varchar', { length: 64 })
  type: string;

  @Column('simple-json')
  payload: Record<string, unknown>;

  @Column({ type: TIMESTAMP_TYPE })
  occurredAt: Date;

  @Column({ type: TIMESTAMP_TYPE, nullable: true })
  publishedAt: Date | null;

  @Column('integer', { default: 0 })
  attempts: number;
}
