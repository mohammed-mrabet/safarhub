import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';
import { TIMESTAMP_TYPE } from '../common/column-types';

export type PaymentStatus = 'pending' | 'succeeded' | 'failed' | 'refunded' | 'partially_refunded';

/**
 * One card payment attempt. The card number is never stored: only the brand
 * and the last four digits, as on any receipt.
 */
@Entity('payments')
// One pending or successful payment per booking: two tabs paying at once cannot both charge.
@Index('IDX_payments_one_per_booking', ['bookingId'], { unique: true, where: "status IN ('pending', 'succeeded')" })
// Same Idempotency-Key from the same traveller = same attempt.
@Index('IDX_payments_idempotency', ['customerId', 'idempotencyKey'], { unique: true })
@Index('IDX_payments_provider_reference', ['providerReference'])
export class Payment {
  @PrimaryColumn('varchar', { length: 40 })
  id: string;

  @Column('varchar', { length: 36 })
  bookingId: string;

  @Column('varchar', { length: 16 })
  bookingReference: string;

  @Column('varchar', { length: 64 })
  customerId: string;

  @Column('varchar', { length: 254 })
  customerEmail: string;

  /** Language for messages about this payment (fr, en, ar). */
  @Column('varchar', { length: 2, default: 'fr' })
  customerLocale: string;

  @Column('varchar', { length: 64 })
  idempotencyKey: string;

  /** Centimes. */
  @Column('integer')
  amount: number;

  @Column('varchar', { length: 3 })
  currency: string;

  @Column('varchar', { length: 20 })
  status: PaymentStatus;

  @Column('varchar', { length: 20 })
  provider: string;

  @Column('varchar', { length: 64, nullable: true })
  providerReference: string | null;

  @Column('varchar', { length: 16, nullable: true })
  cardBrand: string | null;

  @Column('varchar', { length: 4, nullable: true })
  cardLast4: string | null;

  @Column('varchar', { length: 40, nullable: true })
  failureCode: string | null;

  @Column('integer', { default: 0 })
  refundedAmount: number;

  @CreateDateColumn({ type: TIMESTAMP_TYPE })
  createdAt: Date;

  @Column({ type: TIMESTAMP_TYPE, nullable: true })
  completedAt: Date | null;
}
