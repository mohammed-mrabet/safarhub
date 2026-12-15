import { ConflictException, Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { hash, verify, Algorithm } from '@node-rs/argon2';
import { QueryFailedError, Repository } from 'typeorm';
import { GATEWAY_CONFIG, GatewayConfig } from '../config';
import type { Role } from '../security/keys.service';
import { RefreshToken } from './refresh-token.entity';
import { User } from './user.entity';

/** OWASP-recommended Argon2id parameters (19 MiB, 2 iterations, 1 lane). */
export const ARGON2_OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

/**
 * A real hash of a random password, verified when the e-mail is unknown so that
 * "unknown user" and "wrong password" take the same time (no user enumeration
 * through response timing).
 */
let dummyHash: Promise<string> | undefined;
function getDummyHash(): Promise<string> {
  dummyHash ??= hash(crypto.randomUUID(), ARGON2_OPTIONS);
  return dummyHash;
}

export interface PublicUser {
  id: string;
  email: string;
  fullName: string;
  roles: Role[];
  orgId: string | null;
}

export function toPublicUser(u: User): PublicUser {
  return { id: u.id, email: u.email, fullName: u.fullName, roles: u.roles, orgId: u.orgId ?? null };
}

/** Demo accounts, matching the organisations of the booking API's demo catalogue (all fictitious). */
export const DEMO_USERS: { email: string; fullName: string; roles: Role[]; orgId: string | null }[] = [
  { email: 'riads@safarhub.local', fullName: 'Nadia (Riads Bab Saffron & Zellige)', roles: ['PARTNER'], orgId: 'org-demo-riads' },
  { email: 'hotels@safarhub.local', fullName: 'Karim (Atlas Sky, Alizés, Dunes d\'Or)', roles: ['PARTNER'], orgId: 'org-demo-hotels' },
  { email: 'tours@safarhub.local', fullName: 'Hassan (Sahara & Atlas Tours)', roles: ['PARTNER'], orgId: 'org-demo-tours' },
  { email: 'voyageur@safarhub.local', fullName: 'Camille Voyageuse', roles: ['CUSTOMER'], orgId: null },
];

@Injectable()
export class UsersService implements OnApplicationBootstrap {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @Inject(GATEWAY_CONFIG) private readonly config: GatewayConfig,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const seed = this.config.seedAdmin;
    if (seed && (await this.seedOnce({ email: seed.email, fullName: 'Administrator', password: seed.password, roles: ['ADMIN'] }))) {
      this.logger.log(`Seeded administrator ${seed.email}`);
    }
    const demoPassword = this.config.seedDemoPassword;
    if (demoPassword) {
      for (const demo of DEMO_USERS) await this.seedOnce({ ...demo, password: demoPassword });
    }
  }

  /** Several gateway replicas start together: the first one creates the account, the others skip it. */
  private async seedOnce(input: Parameters<UsersService['create']>[0]): Promise<boolean> {
    if (await this.findByEmail(input.email)) return false;
    try {
      await this.create(input);
      return true;
    } catch (err) {
      if (err instanceof ConflictException || (err instanceof QueryFailedError && /unique|23505/i.test(`${(err.driverError as { code?: string })?.code ?? ''} ${err.message}`))) {
        return false;
      }
      throw err;
    }
  }

  normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  findByEmail(email: string): Promise<User | null> {
    return this.users.findOne({ where: { email: this.normalizeEmail(email) } });
  }

  findById(id: string): Promise<User | null> {
    return this.users.findOne({ where: { id } });
  }

  async create(input: { email: string; fullName: string; password: string; roles: Role[]; orgId?: string | null }): Promise<User> {
    const email = this.normalizeEmail(input.email);
    if (await this.findByEmail(email)) throw new ConflictException('A user with this e-mail already exists');
    const user = this.users.create({
      id: crypto.randomUUID(),
      email,
      fullName: input.fullName.trim(),
      passwordHash: await hash(input.password, ARGON2_OPTIONS),
      roles: input.roles,
      orgId: input.orgId ?? null,
      active: true,
      failedLogins: 0,
      lockedUntil: null,
    });
    return this.users.save(user);
  }

  /** GDPR erasure of the account itself (sessions go with it). */
  async remove(id: string): Promise<void> {
    await this.users.manager.transaction(async (tx) => {
      await tx.delete(RefreshToken, { user: { id } });
      await tx.delete(User, { id });
    });
  }

  list(): Promise<User[]> {
    return this.users.find({ order: { createdAt: 'ASC' } });
  }

  /**
   * Checks credentials with constant-time behaviour and account lockout.
   * Returns the user on success, or a reason the caller must NOT reveal in detail.
   */
  async verifyCredentials(
    email: string,
    password: string,
    now = new Date(),
  ): Promise<{ ok: true; user: User } | { ok: false; reason: 'invalid' | 'locked' }> {
    const user = await this.users
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .where('u.email = :email', { email: this.normalizeEmail(email) })
      .getOne();

    if (!user || !user.active) {
      await verify(await getDummyHash(), password).catch(() => false);
      return { ok: false, reason: 'invalid' };
    }
    if (user.lockedUntil && user.lockedUntil > now) {
      await verify(await getDummyHash(), password).catch(() => false);
      return { ok: false, reason: 'locked' };
    }

    const valid = await verify(user.passwordHash, password).catch(() => false);
    if (!valid) {
      user.failedLogins += 1;
      if (user.failedLogins >= this.config.lockout.maxFailures) {
        user.lockedUntil = new Date(now.getTime() + this.config.lockout.lockMinutes * 60_000);
        user.failedLogins = 0;
        this.logger.warn(`Account locked after repeated failures: ${user.id}`);
      }
      await this.users.save(user);
      return { ok: false, reason: 'invalid' };
    }

    if (user.failedLogins !== 0 || user.lockedUntil) {
      user.failedLogins = 0;
      user.lockedUntil = null;
      await this.users.save(user);
    }
    return { ok: true, user };
  }
}
