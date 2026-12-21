import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import type { Logger } from 'pino';
import { Prisma } from '../../generated/prisma/client';

const defaults: Record<number, [string, string]> = {
  400: ['INVALID_REQUEST', 'Request validation failed'],
  404: ['NOT_FOUND', 'Resource not found'],
  409: ['CONFLICT', 'Resource conflict'],
  413: ['PAYLOAD_TOO_LARGE', 'Request body too large'],
  415: ['UNSUPPORTED_MEDIA_TYPE', 'Unsupported media type'],
  500: ['INTERNAL_ERROR', 'Internal server error'],
  503: ['DEPENDENCY_UNAVAILABLE', 'Required service unavailable'],
};

function errorDetails(error: unknown) {
  if (error instanceof HttpException) {
    const status = error.getStatus();
    const payload = error.getResponse();
    // Only domain exceptions provide these explicit codes. Do not reflect framework
    // messages such as unmatched URLs, invalid JSON fragments or submitted values.
    if (
      typeof payload === 'object' &&
      'code' in payload &&
      'message' in payload &&
      typeof payload.code === 'string' &&
      typeof payload.message === 'string' &&
      /^[A-Z_]+$/.test(payload.code)
    ) {
      return { status, code: payload.code, message: payload.message };
    }
    return { status };
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2025') return { status: 404 };
    if (['P2002', 'P2003', 'P2034'].includes(error.code)) return { status: 409 };
    if (['P2000', 'P2020', 'P2023'].includes(error.code)) return { status: 400 };
    if (['P1000', 'P1001', 'P1002', 'P1008', 'P1017', 'P2021', 'P2024'].includes(error.code))
      return { status: 503 };
  }
  if (error instanceof Prisma.PrismaClientInitializationError) return { status: 503 };
  return { status: 500 };
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  constructor(private readonly logger: Logger) {}

  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const details = errorDetails(error);
    const statusCode = details.status;
    const [defaultCode, defaultMessage] = defaults[statusCode] ?? ['HTTP_ERROR', 'Request failed'];
    const code = details.code ?? defaultCode;
    const message = details.message ?? defaultMessage;
    const { requestId, correlationId } = res.locals;
    const fields = { requestId, correlationId, statusCode, code };
    if (statusCode >= 500) this.logger.error(fields, 'Request failed');
    else this.logger.warn(fields, 'Request rejected');
    if (!res.headersSent)
      res.status(statusCode).json({
        statusCode,
        code,
        message,
        requestId,
        timestamp: new Date().toISOString(),
      });
  }
}
