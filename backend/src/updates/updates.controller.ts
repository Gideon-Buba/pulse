import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AccessToken } from '../auth/access-token.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { InitiativeUpdateDto } from './dto/initiative-update.dto';
import { SubmitUpdateDto } from './dto/submit-update.dto';
import { UpdatesService } from './updates.service';
import { WorkstreamScopeGuard } from './workstream-scope.guard';

@ApiTags('updates')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('initiatives/:id/updates')
export class UpdatesController {
  constructor(private readonly updatesService: UpdatesService) {}

  @Get()
  @ApiOperation({
    summary:
      'List the update history for an initiative, newest first. Each update includes the day ' +
      'it came in, who submitted it, and the status it moved from. The full audit trail is ' +
      'readable by every approved user.',
  })
  @ApiParam({ name: 'id', description: 'Initiative id (uuid).' })
  @ApiResponse({ status: 200, type: [InitiativeUpdateDto] })
  @ApiResponse({ status: 404, description: 'No initiative with that id.' })
  findAll(@AccessToken() token: string, @Param('id') id: string): Promise<InitiativeUpdateDto[]> {
    return this.updatesService.findAllForInitiative(token, id);
  }

  @Post()
  @UseGuards(WorkstreamScopeGuard)
  @ApiOperation({
    summary:
      'Submit an update on an initiative as a whole: its status, progress narrative and any ' +
      'decision needed. It is dated automatically with the day it comes in (Lagos time), so no ' +
      'date is sent. This is the append-only path leads use instead of editing the initiative ' +
      "directly: the newest update becomes the initiative's current status and narrative.",
  })
  @ApiParam({ name: 'id', description: 'Initiative id (uuid).' })
  @ApiResponse({ status: 201, type: InitiativeUpdateDto })
  @ApiResponse({
    status: 400,
    description:
      'Invalid body: e.g. a missing latest_update, an unknown status, or an unexpected field ' +
      '(meeting_date and milestones are no longer accepted).',
  })
  @ApiResponse({
    status: 403,
    description:
      'Caller is a workstream_lead submitting for an initiative outside their workstream.',
  })
  @ApiResponse({ status: 404, description: 'No initiative with that id.' })
  submit(
    @AccessToken() token: string,
    @Param('id') id: string,
    @Body() dto: SubmitUpdateDto,
  ): Promise<InitiativeUpdateDto> {
    return this.updatesService.submit(token, id, dto);
  }
}
