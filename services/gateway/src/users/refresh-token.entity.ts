import { Column, CreateDateColumn, Entity, Index, ManyToOne, PrimaryColumn } from 'typeorm';
import { TIMESTAMP_TYPE } from './column-types';
import { User } from './user.entity';

/**
 * Refresh tokens are opaque random strings. Only their SHA-256 hash is stored,
 * so a database leak does not expose usable tokens.
 *
 * Rotation with reuse detection: every refresh issues a new token in the same
 * `family` and marks the old one as used. If a used token is presented again,
 * it has been stolen (or replayed), so the whole family is revoked.
 */
@Entity('refresh_tokens')
export class RefreshToken {
  @PrimaryColumn('varchar', { length: 36 })
  id: string;

  @Index({ unique: true })
  @Column('varchar', { length: 64 })
  tokenHash: string;

  @Index()
  @Column('varchar', { length: 36 })
  family: string;

  @ManyToOne(() => User, (u) => u.refreshTokens, { onDelete: 'CASCADE', nullable: false })
  user: User;

  @Column({ type: TIMESTAMP_TYPE })
  expiresAt: Date;

  @Column({ type: TIMESTAMP_TYPE, nullable: true })
  usedAt: Date | null;

  @Column({ type: TIMESTAMP_TYPE, nullable: true })
  revokedAt: Date | null;

  @Column('varchar', { length: 255, nullable: true })
  userAgent: string | null;

  @CreateDateColumn()
  createdAt: Date;
}
