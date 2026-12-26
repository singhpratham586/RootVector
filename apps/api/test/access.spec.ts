import { randomBytes, randomUUID } from 'node:crypto';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Request, Response } from 'express';
import request from 'supertest';
import type { AppConfig } from '../src/config/environment';
import { access, requireOperator, requireReviewer } from '../src/modules/access/access';

const operator = randomBytes(32).toString('base64url');
const reviewer = randomBytes(32).toString('base64url');
const credentials = { OPERATOR_TOKEN: operator, REVIEWER_TOKEN: reviewer };
const decision = '/api/v1/recommendations/' + randomUUID() + '/review';

function middleware(settings: Record<string, string> = credentials) {
  return access({ values: { NODE_ENV: 'test', ...settings } } as AppConfig);
}

// Preserve raw paths and duplicate header fields that a client might normalize.
function check(
  method: string,
  originalUrl: string,
  authorization?: string[],
  handler = middleware(),
) {
  const req = { method, originalUrl, headersDistinct: { authorization } } as unknown as Request;
  const res = {
    locals: { requestId: randomUUID(), role: '' },
    status: jest.fn().mockReturnThis(),
    json: jest.fn(),
    set: jest.fn(),
  };
  const next = jest.fn();
  handler(req, res as unknown as Response, next);
  return { ...res, next };
}

it('allows only exact public routes and safe static filenames without a bearer token', () => {
  for (const path of [
    '/',
    '/index.html',
    '/assets/app-1.ABC.js?v=2',
    '/favicon.svg',
    '/api/v1/demo',
    '/api/v1/session',
    '/api/v1/health/live',
    '/api/v1/health/ready',
  ]) {
    expect(check('GET', path).next).toHaveBeenCalledTimes(1);
    expect(check('POST', path).status).toHaveBeenCalledWith(401);
  }
  expect(check('POST', '/api/v1/webhooks/gitlab').next).toHaveBeenCalledTimes(1);
  expect(check('GET', '/api/v1/webhooks/gitlab').status).toHaveBeenCalledWith(401);
  expect(check('HEAD', '/api/v1/demo').status).toHaveBeenCalledWith(401);
  for (const path of [
    '/docs',
    '/docs-json',
    '/api/v1/metrics',
    '/api/v1/session/',
    '/api/v1/DEMO',
    '/assets/',
    '/assets/.env',
    '/assets/../docs',
    '/assets/%2e%2e%2fdocs',
    '/assets/..\\docs',
    '/assets/x.js/../docs',
    '/api/v1/health/live%2fadmin',
    '//api/v1/demo',
  ]) {
    const result = check('GET', path);
    expect(result.status).toHaveBeenCalledWith(401);
    expect(result.next).not.toHaveBeenCalled();
  }
});

it('accepts one valid bearer token and keeps credentials out of errors', () => {
  for (const auth of [
    undefined,
    ['Basic ' + operator],
    ['Bearer ' + operator + 'x'],
    ['Bearer ' + operator + ',bad'],
    ['Bearer ' + operator, 'Bearer ' + reviewer],
    ['Bearer short'],
  ]) {
    const result = check('GET', '/api/v1/incidents?token=' + operator, auth);
    expect(result.json).toHaveBeenCalledWith({
      statusCode: 401,
      code: 'UNAUTHORIZED',
      message: expect.any(String),
      requestId: result.locals.requestId,
      timestamp: expect.any(String),
    });
    expect(JSON.stringify(result.json.mock.calls)).not.toContain(operator);
    expect(result.next).not.toHaveBeenCalled();
  }
  const write = check('POST', '/api/v1/incidents', ['bearer ' + operator]);
  expect(write.next).toHaveBeenCalledTimes(1);
  expect(write.locals.role).toBe('operator');
});

it('allows reviewers to read and decide, and keeps operator and reviewer writes separate', () => {
  const auth = ['Bearer ' + reviewer];
  expect(check('GET', '/docs', auth).next).toHaveBeenCalledTimes(1);
  expect(check('POST', decision, auth).next).toHaveBeenCalledTimes(1);
  expect(check('POST', decision, ['Bearer ' + operator]).status).toHaveBeenCalledWith(403);
  for (const [method, path] of [
    ['POST', '/api/v1/incidents'],
    ['PATCH', decision],
    ['DELETE', decision],
    ['POST', decision + '/'],
    ['POST', decision + '/other'],
    ['POST', decision.replace('/review', '%2freview')],
  ] as const) {
    const result = check(method, path, auth);
    expect(result.locals.role).toBe('reviewer');
    expect(result.status).toHaveBeenCalledWith(403);
    expect(result.next).not.toHaveBeenCalled();
  }
});

it('preserves local management while requiring explicit roles for proposals and decisions', () => {
  const local = check('POST', '/api/v1/incidents', undefined, middleware({}));
  expect(local.next).toHaveBeenCalledTimes(1);
  expect(local.locals.role).toBe('local');
  const response = (role: string) => ({ locals: { role } }) as unknown as Response;
  for (const role of ['local', 'guest', 'unknown']) {
    expect(() => requireOperator(response(role))).toThrow(UnauthorizedException);
    expect(() => requireReviewer(response(role))).toThrow(UnauthorizedException);
  }
  expect(requireOperator(response('operator'))).toBe('operator');
  expect(requireReviewer(response('reviewer'))).toBe('reviewer');
  expect(() => requireOperator(response('reviewer'))).toThrow(ForbiddenException);
  expect(() => requireReviewer(response('operator'))).toThrow(ForbiddenException);
  for (const invalid of [
    middleware({ NODE_ENV: 'production' }),
    middleware({ OPERATOR_TOKEN: operator }),
    middleware({ OPERATOR_TOKEN: operator, REVIEWER_TOKEN: operator }),
  ]) {
    expect(check('GET', '/docs', ['Bearer ' + operator], invalid).status).toHaveBeenCalledWith(401);
  }
});

it('exposes the session role through Express and rejects query or cookie credentials', async () => {
  const moduleRef = await Test.createTestingModule({}).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  app.use(middleware());
  app.use((_req: Request, res: Response) => res.json({ role: res.locals.role }));
  await app.init();
  try {
    const api = request(app.getHttpServer());
    await api
      .get('/api/v1/session')
      .expect('Cache-Control', 'no-store')
      .expect(200, { role: 'guest' });
    await api
      .get('/api/v1/session')
      .set('Authorization', 'Bearer ' + reviewer)
      .expect(200, { role: 'reviewer' });
    await api
      .get('/docs')
      .query({ token: operator })
      .set('Cookie', 'token=' + operator)
      .expect('WWW-Authenticate', /Bearer/)
      .expect(401);
    await api
      .get('/docs')
      .set('Authorization', 'Bearer ' + operator)
      .expect(200, { role: 'operator' });
  } finally {
    await app.close();
  }
});
