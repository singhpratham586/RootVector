import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, Matches, MaxLength } from 'class-validator';
import { IfProvided } from '../../common/validation';

export class CreateProjectDto {
  @ApiProperty({ maxLength: 120, example: 'Checkout' })
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ maxLength: 5_000 })
  @IfProvided()
  @IsString()
  @MaxLength(5_000)
  description?: string;
}

export class ProjectResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}
