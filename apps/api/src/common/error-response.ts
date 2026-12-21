import { ApiProperty } from '@nestjs/swagger';

export class ErrorResponse {
  @ApiProperty({ example: 404 })
  statusCode!: number;

  @ApiProperty({ example: 'INCIDENT_NOT_FOUND' })
  code!: string;

  @ApiProperty({ example: 'Incident not found' })
  message!: string;

  @ApiProperty({ format: 'uuid' })
  requestId!: string;

  @ApiProperty({ format: 'date-time' })
  timestamp!: string;
}
