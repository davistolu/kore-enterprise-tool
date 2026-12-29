import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../common/decorators/access.decorators';
import { recordsController } from '../../common/records';
import type { Vendor } from '../../generated/prisma/client';
import { FinanceModule } from '../finance/finance.module';
import { BillDto, OrderQueryDto, PlaceOrderDto, PurchaseRequestDto, QuotationDto, ReasonTextDto, ReceiptDto, RequestQueryDto, VendorDto } from './procurement.dto';
import { ProcurementService } from './procurement.service';

@ApiTags('Purchase requests')
@Controller('purchase-requests')
export class PurchaseRequestsController {
  constructor(private readonly buying: ProcurementService) {}

  @Get()
  @RequirePermissions('purchases.view')
  list(@Query() q: RequestQueryDto) {
    return this.buying.requests(q);
  }
  @Get(':id')
  @RequirePermissions('purchases.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.buying.request(id);
  }
  @Post()
  @RequirePermissions('purchases.request')
  create(@Body() dto: PurchaseRequestDto) {
    return this.buying.createRequest(dto);
  }
  @Post(':id/cancel')
  @HttpCode(204)
  @RequirePermissions('purchases.view')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonTextDto) {
    return this.buying.cancelRequest(id, dto.reason);
  }
  @Post(':id/quotations')
  @HttpCode(204)
  @RequirePermissions('purchases.order')
  quote(@Param('id', ParseUUIDPipe) id: string, @Body() dto: QuotationDto) {
    return this.buying.addQuotation(id, dto);
  }
  @Post(':id/order')
  @RequirePermissions('purchases.order')
  order(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PlaceOrderDto) {
    return this.buying.placeOrder(id, dto);
  }
}

@ApiTags('Purchase orders')
@Controller('purchase-orders')
export class PurchaseOrdersController {
  constructor(private readonly buying: ProcurementService) {}

  @Get()
  @RequirePermissions('purchases.view')
  list(@Query() q: OrderQueryDto) {
    return this.buying.orders(q);
  }
  @Get(':id')
  @RequirePermissions('purchases.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.buying.order(id);
  }
  @Post(':id/receive')
  @HttpCode(204)
  @RequirePermissions('purchases.receive')
  receive(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReceiptDto) {
    return this.buying.receive(id, dto);
  }
  @Post(':id/bill')
  @RequirePermissions('purchases.order')
  bill(@Param('id', ParseUUIDPipe) id: string, @Body() dto: BillDto) {
    return this.buying.bill(id, dto);
  }
  @Post(':id/cancel')
  @HttpCode(204)
  @RequirePermissions('purchases.order')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonTextDto) {
    return this.buying.cancelOrder(id, dto.reason);
  }
}

const Vendors = recordsController({
  path: 'vendors', table: 'vendor', noun: 'supplier', view: 'vendors.view', manage: 'vendors.manage', Create: VendorDto, search: ['name', 'code', 'supplies', 'contactName'], sort: ['name', 'code'],
  // The account number is where fraud happens, so a change to it is recorded, showing only the last digits.
  describe: (v: Vendor) => ({ Name: v.name, Code: v.code, Supplies: v.supplies, Contact: v.contactName, Email: v.email, Phone: v.phone, Address: v.address, 'Tax number': v.taxNumber, Bank: v.bankName, 'Account number': v.bankAccount && `ending ${v.bankAccount.slice(-4)}` }),
  inUse: async (tx, id) => ({ 'open order': await tx.purchaseOrder.count({ where: { vendorId: id, status: { in: ['SENT', 'PART_RECEIVED'] } } }), 'unpaid bill': await tx.expense.count({ where: { vendorId: id, status: { in: ['WAITING', 'APPROVED'] } } }), 'regular payment': await tx.recurringExpense.count({ where: { vendorId: id, status: 'ACTIVE' } }) }),
});

@Module({ imports: [FinanceModule], controllers: [PurchaseRequestsController, PurchaseOrdersController, Vendors], providers: [ProcurementService] })
export class ProcurementModule {}
