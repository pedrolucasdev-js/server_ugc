import { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { IErrorResponse } from '../interfaces/http.interface.js';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(message: string, statusCode = 400, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }

  public static badRequest(message: string, details?: unknown): AppError {
    return new AppError(message, 400, details);
  }

  public static unauthorized(message = 'Não autorizado'): AppError {
    return new AppError(message, 401);
  }

  public static forbidden(message = 'Acesso proibido'): AppError {
    return new AppError(message, 403);
  }

  public static notFound(message = 'Recurso não encontrado'): AppError {
    return new AppError(message, 404);
  }

  public static conflict(message: string): AppError {
    return new AppError(message, 409);
  }

  public static internal(message = 'Erro interno do servidor'): AppError {
    return new AppError(message, 500);
  }
}

/** Palavras que indicam detalhes internos (SQL, Prisma, segredos) que não podem vazar ao cliente. */
const SENSITIVE_MESSAGE =
  /prisma|sql|mssql|select|insert|update|delete|table|database|password|token/i;

export function errorHandler(
  error: FastifyError | AppError | Error,
  request: FastifyRequest,
  reply: FastifyReply,
): void {
  const timestamp = new Date().toISOString();

  if (error instanceof AppError) {
    if (error.statusCode >= 500)
      request.log.error({ err: error }, error.message);
    const response: IErrorResponse = {
      success: false,
      error: error.name,
      message: error.message,
      statusCode: error.statusCode,
      timestamp,
      details: error.details,
    };
    reply.status(error.statusCode).send(response);
    return;
  }

  // Erros de validação do Fastify / Swagger / Schema
  if ('validation' in error && error.validation) {
    const response: IErrorResponse = {
      success: false,
      error: 'ValidationError',
      message: 'Dados enviados na requisição são inválidos',
      statusCode: 400,
      timestamp,
      details: error.validation,
    };
    reply.status(400).send(response);
    return;
  }

  const fastifyError = error as FastifyError;
  const statusCode = fastifyError.statusCode || 500;
  // Erros inesperados são registrados com stack completa; o cliente recebe só uma mensagem genérica.
  if (statusCode >= 500)
    request.log.error({ err: error }, 'Erro não tratado na requisição');
  if (statusCode === 401 && fastifyError.code?.startsWith('FST_JWT_')) {
    const response: IErrorResponse = {
      success: false,
      error: 'Unauthorized',
      message: 'Sua sessão expirou ou é inválida. Entre novamente.',
      statusCode,
      timestamp,
    };
    reply.status(statusCode).send(response);
    return;
  }

  // Sanitização estrita para não expor queries SQL, detalhes do Prisma, senhas ou tokens na web
  const rawMessage = error.message || '';
  const isSensitiveLeak =
    statusCode >= 500 || SENSITIVE_MESSAGE.test(rawMessage);

  const safeMessage = isSensitiveLeak
    ? 'Ocorreu um erro ao processar sua requisição no servidor.'
    : rawMessage;

  const response: IErrorResponse = {
    success: false,
    error: statusCode >= 500 ? 'InternalServerError' : error.name,
    message: safeMessage,
    statusCode,
    timestamp,
  };

  reply.status(statusCode).send(response);
}
