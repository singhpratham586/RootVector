import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsObject, IsString, Matches, MaxLength } from 'class-validator';
import { IfProvided, OptionalTimestamp } from '../../common/validation';
import { EvidenceType, type Prisma } from '../../generated/prisma/client';

export class CreateEvidenceDto {
  @ApiProperty({ enum: EvidenceType })
  @IsEnum(EvidenceType)
  type!: EvidenceType;

  @ApiProperty({ maxLength: 200, example: 'Checkout worker timeout' })
  @IsString()
  @Matches(/\S/)
  @MaxLength(200)
  title!: string;

  @ApiProperty({ maxLength: 50_000, example: 'Connection acquisition exceeded 2 seconds' })
  @IsString()
  @Matches(/\S/)
  @MaxLength(50_000)
  content!: string;

  @ApiProperty({
    maxLength: 120,
    description: 'User-supplied origin label',
    example: 'checkout-worker',
  })
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  source!: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IfProvided()
  @IsString()
  @Matches(/\S/)
  @MaxLength(500)
  externalReference?: string;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  @IfProvided()
  @IsObject()
  metadata?: Prisma.InputJsonObject;

  @OptionalTimestamp()
  observedAt?: string;
}

export class EvidenceResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  incidentId!: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Verified GitLab delivery collected by the worker',
  })
  gitLabEventId!: string | null;

  @ApiProperty({ enum: EvidenceType })
  type!: EvidenceType;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  content!: string;

  @ApiProperty()
  source!: string;

  @ApiProperty({ type: String, nullable: true })
  externalReference!: string | null;

  @ApiProperty({ type: 'object', additionalProperties: true, nullable: true })
  metadata!: Prisma.JsonValue;

  @ApiProperty({ format: 'date-time' })
  observedAt!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}
