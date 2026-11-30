import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { RagStatus } from '../../types/database';

const RAG_STATUS_VALUES: RagStatus[] = [
  'Not started',
  'In progress',
  'Completed',
  'Delayed/at risk',
];

/**
 * The update a workstream lead (or admin/smo) files for one initiative. It
 * covers the initiative as a whole, and is dated by the server (the day it
 * comes in), so there is no date or per-milestone field to send.
 */
export class SubmitUpdateDto {
  @ApiProperty({ enum: RAG_STATUS_VALUES, description: 'Current RAG status as of this update.' })
  @IsIn(RAG_STATUS_VALUES)
  status!: RagStatus;

  @ApiPropertyOptional({ description: 'Updated target narrative, if it has changed.' })
  @IsOptional()
  @IsString()
  target?: string;

  @ApiPropertyOptional({ description: 'Updated actual-progress narrative, if it has changed.' })
  @IsOptional()
  @IsString()
  actual?: string;

  @ApiProperty({ description: 'The fortnightly progress narrative for this initiative.' })
  @IsString()
  @IsNotEmpty()
  latest_update!: string;

  @ApiPropertyOptional({ description: 'Any decision the TWG needs to make on this initiative.' })
  @IsOptional()
  @IsString()
  decisions_needed?: string;
}
