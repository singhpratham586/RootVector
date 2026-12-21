import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601, Matches, ValidateIf } from 'class-validator';

// A missing field can take a default. Explicit null must still pass validation.
export const IfProvided = () => ValidateIf((_object, value: unknown) => value !== undefined);

export function OptionalTimestamp() {
  return applyDecorators(
    ApiPropertyOptional({
      type: String,
      format: 'date-time',
      description: 'ISO 8601 with a UTC offset. Defaults to the database time.',
    }),
    IfProvided(),
    IsISO8601({ strict: true, strictSeparator: true }),
    Matches(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/),
  );
}
