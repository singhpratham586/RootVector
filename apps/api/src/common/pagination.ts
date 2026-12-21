import { applyDecorators, type Type } from '@nestjs/common';
import { ApiExtraModels, ApiOkResponse, ApiPropertyOptional, getSchemaPath } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

// Reject repeated keys, hex strings and exponents instead of coercing them.
function decimal({ value }: { value: unknown }): number {
  return typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
}

export class PageQuery {
  @ApiPropertyOptional({ minimum: 1, maximum: 1_000_000, default: 1 })
  @Transform(decimal)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  page = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @Transform(decimal)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

export function windowFor({ page, limit }: PageQuery) {
  return { skip: (page - 1) * limit, take: limit };
}

export function pageOf<T>({ page, limit }: PageQuery, items: T[], total: number) {
  return { items, page, limit, total };
}

export function ApiPage(model: Type<unknown>) {
  return applyDecorators(
    ApiExtraModels(model),
    ApiOkResponse({
      schema: {
        type: 'object',
        required: ['items', 'page', 'limit', 'total'],
        properties: {
          items: { type: 'array', items: { $ref: getSchemaPath(model) } },
          page: { type: 'integer', minimum: 1 },
          limit: { type: 'integer', minimum: 1, maximum: 100 },
          total: { type: 'integer', minimum: 0 },
        },
      },
    }),
  );
}
