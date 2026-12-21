import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  Equals,
  IsEnum,
  IsIn,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateBy,
} from 'class-validator';
import { PageQuery } from '../../common/pagination';
import { IfProvided, OptionalTimestamp } from '../../common/validation';
import {
  AuditActorType,
  IncidentSeverity,
  IncidentSource,
  IncidentStatus,
  type Prisma,
} from '../../generated/prisma/client';

export class CreateIncidentDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  projectId!: string;

  @ApiProperty({ maxLength: 200, example: 'Checkout database pool exhausted' })
  @IsString()
  @Matches(/\S/)
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional({ maxLength: 10_000 })
  @IfProvided()
  @IsString()
  @MaxLength(10_000)
  description?: string;

  @ApiProperty({ enum: IncidentSeverity })
  @IsEnum(IncidentSeverity)
  severity!: IncidentSeverity;

  @ApiPropertyOptional({ enum: ['MANUAL'], default: 'MANUAL' })
  @IfProvided()
  @Equals('MANUAL')
  source?: 'MANUAL';

  @OptionalTimestamp()
  @ValidateBy({
    name: 'notInFuture',
    validator: {
      validate: (value: unknown) => typeof value === 'string' && Date.parse(value) <= Date.now(),
      defaultMessage: () => 'detectedAt must not be in the future',
    },
  })
  detectedAt?: string;
}

export class ChangeStatusDto {
  @ApiProperty({ enum: IncidentStatus })
  @IsEnum(IncidentStatus)
  status!: IncidentStatus;
}

export class IncidentQuery extends PageQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IfProvided()
  @IsUUID()
  projectId?: string;

  @ApiPropertyOptional({ enum: IncidentSeverity })
  @IfProvided()
  @IsEnum(IncidentSeverity)
  severity?: IncidentSeverity;

  @ApiPropertyOptional({ enum: IncidentStatus })
  @IfProvided()
  @IsEnum(IncidentStatus)
  status?: IncidentStatus;

  @ApiPropertyOptional({
    enum: ['asc', 'desc'],
    default: 'desc',
    description: 'Order by detection time, then UUID',
  })
  @IsIn(['asc', 'desc'])
  sort: 'asc' | 'desc' = 'desc';
}

export class IncidentResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  projectId!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ enum: IncidentSeverity })
  severity!: IncidentSeverity;

  @ApiProperty({ enum: IncidentStatus })
  status!: IncidentStatus;

  @ApiProperty({ enum: IncidentSource })
  source!: IncidentSource;

  @ApiProperty({ format: 'date-time' })
  detectedAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  resolvedAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class AuditResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  incidentId!: string;

  @ApiProperty({ example: 'STATUS_CHANGED' })
  action!: string;

  @ApiProperty({ enum: AuditActorType })
  actorType!: AuditActorType;

  @ApiProperty({ type: String, nullable: true })
  actorId!: string | null;

  @ApiProperty({ type: 'object', additionalProperties: true, nullable: true })
  metadata!: Prisma.JsonValue;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}
