import { Column, CreateDateColumn, Entity, Index, OneToMany, PrimaryColumn } from 'typeorm';
import type { Role } from '../security/keys.service';
import { RefreshToken } from './refresh-token.entity';
import { TIMESTAMP_TYPE } from './column-types';

@Entity('users')
export class User {
  @PrimaryColumn('varchar', { length: 36 })
  id: string;

  @Index({ unique: true })
  @Column('varchar', { length: 254 })
  email: string;

  @Column('varchar', { length: 120 })
  fullName: string;

  /** Argon2id hash (includes salt and parameters). Never serialized. */
  @Column('varchar', { length: 255, select: false })
  passwordHash: string;

  /** Stored as a comma-separated list for portability between PostgreSQL and SQLite. */
  @Column('simple-array')
  roles: Role[];

  /** Partner organisation the account manages (PARTNER only). */
  @Column('varchar', { length: 64, nullable: true })
  orgId: string | null;

  @Column('boolean', { default: true })
  active: boolean;

  @Column('int', { default: 0 })
  failedLogins: number;

  @Column({ type: TIMESTAMP_TYPE, nullable: true })
  lockedUntil: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @OneToMany(() => RefreshToken, (t) => t.user)
  refreshTokens: RefreshToken[];
}
