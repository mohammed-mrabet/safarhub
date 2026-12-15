import {
  BadGatewayException,
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { GATEWAY_CONFIG, GatewayConfig } from '../config';
import { toPublicUser, UsersService } from '../users/users.service';
import { AuthService, TokenPair } from './auth.service';
import { CreateUserDto, DeleteAccountDto, isCommonPassword, LoginDto, RegisterDto } from './dto';
import { AuthenticatedRequest, Public, Roles } from './guards';

export const REFRESH_COOKIE = 'sh_refresh';
/** Custom header required on cookie-authenticated calls: a cross-site form cannot set it. */
export const CSRF_HEADER = 'x-safarhub-csrf';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
    @Inject(GATEWAY_CONFIG) private readonly config: GatewayConfig,
  ) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const pair = await this.auth.login(dto.email, dto.password, req.headers['user-agent']);
    return this.respond(pair, res);
  }

  /**
   * Traveller sign-up, then signed in straight away. The role is always
   * CUSTOMER: nobody can register as a partner or an administrator.
   */
  @Public()
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @Post('register')
  @HttpCode(201)
  async register(@Body() dto: RegisterDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (isCommonPassword(dto.password)) throw new BadRequestException('This password is too common');
    await this.users.create({ email: dto.email, fullName: dto.fullName, password: dto.password, roles: ['CUSTOMER'] });
    const pair = await this.auth.login(dto.email, dto.password, req.headers['user-agent']);
    return this.respond(pair, res);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.requireCsrfHeader(req);
    const pair = await this.auth.refresh(req.cookies?.[REFRESH_COOKIE], req.headers['user-agent']);
    return this.respond(pair, res);
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    this.requireCsrfHeader(req);
    await this.auth.logout(req.cookies?.[REFRESH_COOKIE]);
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
  }

  @Get('me')
  async me(@Req() req: AuthenticatedRequest) {
    const user = await this.users.findById(req.user!.sub);
    if (!user || !user.active) throw new ForbiddenException('Account disabled');
    return toPublicUser(user);
  }

  /**
   * GDPR erasure, for travellers. The password is asked again (a stolen access
   * token alone cannot delete an account). The booking API anonymises the
   * bookings first, with the traveller's own token, and refuses while a stay is
   * still to come; then the account and its sessions are deleted.
   */
  @Roles('CUSTOMER')
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @Delete('me')
  @HttpCode(204)
  async deleteMe(@Req() req: AuthenticatedRequest, @Body() dto: DeleteAccountDto, @Res({ passthrough: true }) res: Response): Promise<void> {
    const user = await this.users.findById(req.user!.sub);
    if (!user || !user.active) throw new ForbiddenException('Account disabled');
    if (user.roles.some((r) => r !== 'CUSTOMER')) throw new ForbiddenException('Staff and partner accounts are closed by an administrator');
    const check = await this.users.verifyCredentials(user.email, dto.password);
    if (!check.ok) throw new UnauthorizedException('Wrong password');

    let upstream: globalThis.Response;
    try {
      upstream = await fetch(`${this.config.bookingApiUrl}/api/account`, {
        method: 'DELETE',
        headers: { Authorization: req.headers.authorization!, Accept: 'application/json' },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new BadGatewayException('Booking service unavailable, nothing was deleted');
    }
    if (upstream.status === 409) {
      const body = (await upstream.json().catch(() => ({}))) as { detail?: string; bookings?: string[] };
      throw new ConflictException({ message: body.detail ?? 'Cancel your upcoming bookings first', bookings: body.bookings ?? [] });
    }
    if (!upstream.ok) throw new BadGatewayException('Booking service error, nothing was deleted');

    await this.users.remove(user.id);
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
  }

  @Roles('ADMIN')
  @Get('users')
  async listUsers() {
    return (await this.users.list()).map(toPublicUser);
  }

  @Roles('ADMIN')
  @Post('users')
  async createUser(@Body() dto: CreateUserDto) {
    if (isCommonPassword(dto.password)) throw new BadRequestException('This password is too common');
    const partner = dto.roles.includes('PARTNER');
    if (partner && !dto.orgId) throw new BadRequestException('A partner account needs an organisation (orgId)');
    return toPublicUser(await this.users.create({ ...dto, orgId: partner ? dto.orgId : null }));
  }

  private respond(pair: TokenPair, res: Response) {
    res.cookie(REFRESH_COOKIE, pair.refreshToken, { ...this.cookieOptions(), expires: pair.refreshTokenExpiresAt });
    // The refresh token never reaches JavaScript: it lives only in the HttpOnly cookie.
    return { accessToken: pair.accessToken, expiresIn: pair.accessTokenExpiresIn, user: pair.user };
  }

  private cookieOptions() {
    return {
      httpOnly: true,
      secure: this.config.env === 'production',
      sameSite: 'strict' as const,
      path: '/auth',
    };
  }

  private requireCsrfHeader(req: Request): void {
    if (req.headers[CSRF_HEADER] !== '1') throw new ForbiddenException('Missing CSRF header');
  }
}
