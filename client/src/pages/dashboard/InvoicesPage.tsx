/** Invoices list with signed-URL PDF download. Works for customers (own) and admins (all). */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download, Receipt } from 'lucide-react';
import { EmptyState, ErrorState, PageHeader } from '@/components/common/PageHeader';
import { Badge, Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/misc';
import { errorMessage, get } from '@/services/api';
import { formatDate, formatMoney } from '@/lib/utils';
import type { Invoice } from '@/types/api';
import { fetchPage, openSignedUrl, qk, refId } from '@/components/dashboard/lib';
import { Pagination, TableSkeleton } from '@/components/dashboard/ui';

export default function InvoicesPage() {
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: [...qk.invoices, 'list', page], queryFn: () => fetchPage<Invoice>('/invoices', { page, limit: 20 }), placeholderData: keepPreviousData });

  return (
    <div>
      <PageHeader eyebrow="Billing" title="Invoices" description="Tax invoices are issued automatically when a payment is confirmed. Download links are secure and expire shortly after opening." />
      {q.isLoading ? (
        <Card>
          <TableSkeleton />
        </Card>
      ) : q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState icon={<Receipt className="h-5 w-5" />} title="No invoices yet" description="Once an order is paid its invoice appears here." />
      ) : (
        <>
          <Card className={q.isFetching ? 'opacity-70' : ''}>
            <Table>
              <THead>
                <TR>
                  <TH>Invoice</TH>
                  <TH>Order</TH>
                  <TH>Issued</TH>
                  <TH>Status</TH>
                  <TH className="text-right">Tax</TH>
                  <TH className="text-right">Total</TH>
                  <TH className="text-right">PDF</TH>
                </TR>
              </THead>
              <TBody>
                {q.data.data.map((inv) => {
                  const orderId = refId(inv.order);
                  const orderNumber = typeof inv.order === 'object' ? inv.order.orderNumber : undefined;
                  return (
                    <TR key={inv._id}>
                      <TD className="whitespace-nowrap font-mono text-sm font-semibold">{inv.invoiceNumber}</TD>
                      <TD className="whitespace-nowrap font-mono text-xs">
                        {orderId ? (
                          <Link to={`/dashboard/orders/${orderId}`} className="hover:text-copper-700">
                            {orderNumber ?? 'View order'}
                          </Link>
                        ) : (
                          '-'
                        )}
                      </TD>
                      <TD className="whitespace-nowrap font-mono text-xs">{formatDate(inv.issuedAt)}</TD>
                      <TD>
                        <Badge variant={inv.status === 'paid' ? 'forest' : inv.status === 'void' ? 'danger' : 'muted'}>{inv.status}</Badge>
                      </TD>
                      <TD className="whitespace-nowrap text-right tabular-nums text-muted-foreground">{formatMoney(inv.tax, inv.currency)}</TD>
                      <TD className="whitespace-nowrap text-right font-semibold tabular-nums">{formatMoney(inv.total, inv.currency)}</TD>
                      <TD className="text-right">
                        <Button variant="outline" size="sm" onClick={() => openSignedUrl(() => get<{ url: string }>(`/invoices/${inv._id}/download`), 'invoice')}>
                          <Download /> PDF
                        </Button>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </Card>
          <Pagination meta={q.data.meta} onPage={setPage} />
        </>
      )}
    </div>
  );
}
