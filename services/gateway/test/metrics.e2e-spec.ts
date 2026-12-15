import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { registry, routeLabel } from '../src/metrics/metrics';
import { ADMIN, login, makeApp } from './helpers';

describe('Prometheus metrics', () => {
  let app: INestApplication;
  beforeEach(async () => {
    registry.resetMetrics();
    ({ app } = await makeApp());
  });
  afterEach(() => app.close());

  it('counts requests by low-cardinality route and logins by outcome', async () => {
    await login(app, ADMIN);
    await request(app.getHttpServer()).post('/auth/login').send({ ...ADMIN, password: 'wrong' }).expect(401);
    await request(app.getHttpServer()).get('/api/jobs/0193b6c2-6a1e-7c4e-9a51-3f0d0e8a5b21').expect(401);

    const text = await registry.metrics();
    expect(text).toContain('auth_logins_total{outcome="success"} 1');
    expect(text).toContain('auth_logins_total{outcome="invalid"} 1');
    expect(text).toMatch(/http_requests_total\{method="GET",route="api",status="401"\} 1/);
    expect(text).not.toContain('0193b6c2'); // no ids in labels
  });

  it('maps paths to a bounded set of labels', () => {
    expect(routeLabel('/api/public/jobs/abc')).toBe('api_public');
    expect(routeLabel('/api/applications/123/cv')).toBe('api');
    expect(routeLabel('/auth/login')).toBe('/auth/login');
    expect(routeLabel('/wp-admin/install.php')).toBe('other');
  });
});
