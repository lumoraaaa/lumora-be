import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const request = host.switchToHttp().getRequest<Request>();
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;
    if (status >= 500) this.logger.error(exception);
    const body =
      exception instanceof HttpException ? exception.getResponse() : undefined;
    const bodyObject =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : {};
    const details = Array.isArray(bodyObject.message)
      ? bodyObject.message
      : undefined;

    response.status(status).json({
      code:
        typeof bodyObject.error === 'string'
          ? bodyObject.error.toUpperCase().replaceAll(' ', '_')
          : status === 500
            ? 'INTERNAL_ERROR'
            : 'HTTP_ERROR',
      message:
        status === 500
          ? 'Internal server error'
          : typeof bodyObject.message === 'string'
            ? bodyObject.message
            : exception instanceof HttpException
              ? exception.message
              : 'Request failed',
      ...(details ? { details } : {}),
      requestId: response.getHeader('x-request-id'),
      path: request.url,
    });
  }
}
