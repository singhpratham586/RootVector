import { createHash, timingSafeEqual } from 'node:crypto';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { RequestHandler, Response } from 'express';
import type { AppConfig } from '../../config/environment';

const publicReads = new Set([
  '/',
  '/index.html',
  '/favicon.svg',
  '/api/v1/health/live',
  '/api/v1/health/ready',
  '/api/v1/demo',
  '/api/v1/session',
]);
const asset = /^\/assets\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/;
const review =
  /^\/api\/v1\/recommendations\/[\da-fA-F]{8}(?:-[\da-fA-F]{4}){3}-[\da-fA-F]{12}\/review$/;
const unauthorized = { code: 'UNAUTHORIZED', message: 'A valid bearer token is required' };
const forbidden = { code: 'FORBIDDEN', message: 'This role cannot perform that action' };

function digest(token: string) {
  return createHash('sha256').update(token).digest();
}

function deny(res: Response, statusCode: 401 | 403) {
  if (statusCode === 401) res.set('WWW-Authenticate', 'Bearer realm="RootVector"');
  res.status(statusCode).json({
    statusCode,
    ...(statusCode === 401 ? unauthorized : forbidden),
    requestId: res.locals.requestId,
    timestamp: new Date().toISOString(),
  });
}

export function access(config: AppConfig): RequestHandler {
  const { OPERATOR_TOKEN, REVIEWER_TOKEN, NODE_ENV } = config.values;
  const local = NODE_ENV !== 'production' && !OPERATOR_TOKEN && !REVIEWER_TOKEN;
  const operator = OPERATOR_TOKEN && digest(OPERATOR_TOKEN);
  const reviewer = REVIEWER_TOKEN && digest(REVIEWER_TOKEN);

  function identify(headers: string[] | undefined) {
    if (local) return 'local';
    // Distinct headers let us reject ambiguous requests before Node merges them.
    if (!operator || !reviewer || headers?.length !== 1) return 'guest';
    const token = /^Bearer +([A-Za-z0-9._~+/-]+=*)$/i.exec(headers[0] ?? '')?.[1];
    if (!token) return 'guest';
    const supplied = digest(token);
    const isOperator = timingSafeEqual(supplied, operator);
    const isReviewer = timingSafeEqual(supplied, reviewer);
    if (isOperator === isReviewer) return 'guest';
    return isOperator ? 'operator' : 'reviewer';
  }

  return (req, res, next) => {
    const role = identify(req.headersDistinct.authorization);
    res.locals.role = role;
    // Compare the raw path so decoding or resolving dot segments cannot grant access.
    const path = req.originalUrl.split('?', 1)[0] ?? '';
    const read = req.method === 'GET';
    const decision = req.method === 'POST' && review.test(path);
    if (path === '/api/v1/session') res.set('Cache-Control', 'no-store');
    if (read && (publicReads.has(path) || asset.test(path))) return next();
    if (req.method === 'POST' && path === '/api/v1/webhooks/gitlab') return next();
    if (role === 'guest') return deny(res, 401);
    if (role === 'reviewer' && !read && req.method !== 'HEAD' && !decision) return deny(res, 403);
    if (role === 'operator' && decision) return deny(res, 403);
    next();
  };
}

function requireRole(res: Response, expected: 'operator' | 'reviewer') {
  const role = res.locals.role;
  if (role !== 'operator' && role !== 'reviewer') throw new UnauthorizedException(unauthorized);
  if (role !== expected) throw new ForbiddenException(forbidden);
  return role;
}

export function requireOperator(res: Response): string {
  return requireRole(res, 'operator');
}

export function requireReviewer(res: Response): string {
  return requireRole(res, 'reviewer');
}
