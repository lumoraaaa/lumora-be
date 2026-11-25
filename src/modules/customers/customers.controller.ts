import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import {
  CustomerNoteDto,
  CustomerQueryDto,
  CustomerStatusDto,
  UpdateCustomerDto,
  UpdateCustomerNoteDto,
} from './customers.dto.js';
import { CustomersService } from './customers.service.js';

@ApiTags('admin-customers')
@Controller('admin/customers')
@Roles('ADMIN')
export class AdminCustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get() list(@Query() query: CustomerQueryDto) {
    return this.customers.list(query);
  }

  @Get('export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="khach-hang-lumora.csv"')
  @Header('Cache-Control', 'no-store')
  export(@Query() query: CustomerQueryDto) {
    return this.customers.exportCsv(query);
  }

  @Get(':id') detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.customers.detail(id);
  }

  @Patch(':id') update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCustomerDto,
  ) {
    return this.customers.update(id, dto);
  }

  @Patch(':id/status') status(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CustomerStatusDto,
  ) {
    return this.customers.setStatus(admin, id, dto.status, dto.reason);
  }

  @Post(':id/notes') addNote(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CustomerNoteDto,
  ) {
    return this.customers.addNote(admin, id, dto);
  }

  @Patch(':id/notes/:noteId') updateNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('noteId', ParseUUIDPipe) noteId: string,
    @Body() dto: UpdateCustomerNoteDto,
  ) {
    return this.customers.updateNote(id, noteId, dto);
  }

  @Delete(':id/notes/:noteId') removeNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('noteId', ParseUUIDPipe) noteId: string,
  ) {
    return this.customers.removeNote(id, noteId);
  }
}
