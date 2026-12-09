import { z } from 'zod';
import { AppError } from './domain.js';
import { shopeeRequest, type Credentials } from './discovery/official.js';
import { dayOffset, localDay, saleSchema, type Sale } from './workspace-state.js';

const amount = z.union([z.number(), z.string().regex(/^\d+(?:\.\d+)?$/)]).transform(Number).pipe(z.number().finite().nonnegative());
const reportSchema = z.object({
  data: z.object({
    conversionReport: z.object({
      nodes: z.array(z.object({
        purchaseTime: z.number().int().positive(),
        orders: z.array(z.object({
          orderId: z.string().min(1).max(100), orderStatus: z.string(),
          items: z.array(z.object({ itemName: z.string().min(1), itemPrice: amount, qty: z.number().int().positive(), itemTotalCommission: amount })),
        })),
      })),
      pageInfo: z.object({ hasNextPage: z.boolean(), scrollId: z.string().max(4096).nullish() }),
    }),
  }),
});

export async function shopeeConversions(credentials: Credentials, from: string, to: string): Promise<Sale[]> {
  const start = Date.parse(`${from}T00:00:00-03:00`) / 1000;
  const end = Date.parse(`${dayOffset(to, 1)}T00:00:00-03:00`) / 1000 - 1;
  const sales = new Map<string, Sale>();
  let cursor: string | null = null;
  for (let page = 0; page < 5; page++) {
    const response = reportSchema.safeParse(await shopeeRequest(credentials, `{
      conversionReport(purchaseTimeStart:${start},purchaseTimeEnd:${end},orderStatus:"COMPLETED",limit:50${cursor ? `,scrollId:${JSON.stringify(cursor)}` : ''}) {
        nodes { purchaseTime orders { orderId orderStatus items { itemName itemPrice qty itemTotalCommission } } }
        pageInfo { hasNextPage scrollId }
      }
    }`));
    if (!response.success) throw new AppError(422, 'O relatório da Shopee retornou um formato incompatível. Use o CSV exportado pelo programa.');
    const { nodes, pageInfo } = response.data.data.conversionReport;
    for (const { purchaseTime, orders } of nodes) {
      if (purchaseTime < start || purchaseTime > end) continue;
      for (const order of orders) {
        if (order.orderStatus !== 'COMPLETED' || !order.items.length) continue;
        const sale = saleSchema.parse({ store: 'shopee', reference: order.orderId, date: localDay(new Date(purchaseTime * 1000)),
          product: order.items.map((item) => item.itemName).join(' · ').slice(0, 240),
          gross: order.items.reduce((sum, item) => sum + item.itemPrice * item.qty, 0),
          commission: order.items.reduce((sum, item) => sum + item.itemTotalCommission, 0), source: 'shopee_estimated' });
        sales.set(sale.reference, sale);
      }
    }
    if (!pageInfo.hasNextPage) return [...sales.values()];
    if (!pageInfo.scrollId || pageInfo.scrollId === cursor) break;
    cursor = pageInfo.scrollId;
  }
  throw new AppError(422, 'O relatório precisa de mais páginas. Selecione um período menor e sincronize novamente.');
}
