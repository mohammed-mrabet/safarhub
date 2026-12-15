import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';
import { TIMESTAMP_TYPE } from '../common/column-types';

/** A refund, tied to the event that asked for it: the same event never refunds twice. */
@Entity('refunds')
export class Refund {
  @PrimaryColumn('varchar', { length: 40 })
  id: string;

  @Index('IDX_refunds_event', { unique: true })
  @Column('varchar', { length: 64 })
  eventId: string;

  @Column('varchar', { length: 40 })
  paymentId: string;

  @Column('integer')
  amount: number;

  @Column('varchar', { length: 40 })
  reason: string;

  @Column('varchar', { length: 64, nullable: true })
  providerReference: string | null;

  @CreateDateColumn({ type: TIMESTAMP_TYPE })
  createdAt: Date;
}
