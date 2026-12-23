import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { PageQuery } from '../../common/pagination';
import { IfProvided } from '../../common/validation';
import { GitLabEventKind } from '../../generated/prisma/client';

export class EventQuery extends PageQuery {
  @ApiPropertyOptional({ enum: GitLabEventKind })
  @IfProvided()
  @IsEnum(GitLabEventKind)
  kind?: GitLabEventKind;
}

export class Receipt {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() duplicate!: boolean;
}

export class EventResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: GitLabEventKind }) kind!: GitLabEventKind;
  @ApiProperty() pipelineId!: string;
  @ApiProperty({ type: String, nullable: true }) jobId!: string | null;
  @ApiProperty({ type: String, nullable: true }) jobName!: string | null;
  @ApiProperty({ type: String, nullable: true }) stage!: string | null;
  @ApiProperty() status!: string;
  @ApiProperty() ref!: string;
  @ApiProperty() sha!: string;
  @ApiProperty({ format: 'date-time' }) signedAt!: Date;
  @ApiProperty({ format: 'date-time' }) receivedAt!: Date;
}
