/** Invoices list with signed-URL PDF download. Desktop: table. Mobile: cards. Works for customers (own) and admins (all). */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Ban, CheckCircle2, Clock, Download, Receipt } from 'lucide-react';
import { EmptyState, ErrorState, PageHeader } from '@/components/common/PageHeader';
import { Badge, Card, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/misc';
import { errorMessage, get } from '@/services/api';
import { cn, formatDate, formatMoney } from '@/lib/utils';
import type { Invoice } from '@/types/api';
import { fetchPage, openSignedUrl, qk, refId } from '@/components/dashboard/lib';
import { Pagination } from '@/components/dashboard/ui';

const download = (inv: Invoice) => openSignedUrl(() => get<{ url: string }>(`/invoices/${inv._id}/download`), 'invoice');

function InvoiceStatus({ status }: { status: Invoice['status'] }) {
  if (status === 'paid')
    return (
      <Badge variant="forest">
        <CheckCircle2 className="h-3 w-3" /> Paid
      </Badge>
    );
  if (status === 'void')
    return (
      <Badge variant="danger">
        <Ban className="h-3 w-3" /> Void
      </Badge>
    );
  return (
    <Badge variant="muted">
      <Clock className="h-3 w-3" /> Draft
    </Badge>
  );
}

function orderInfo(inv: Invoice) {
  return { orderId: refId(inv.order), orderNumber: typeof inv.order === 'object' ? inv.order.orderNumber : undefined };
}

export default function InvoicesPage() {
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: [...qk.invoices, 'list', page], queryFn: () => fetchPage<Invoice>('/invoices', { page, limit: 20 }), placeholderData: keepPreviousData });

  return (
    <div>
      <PageHeader eyebrow="Billing" title="Invoices" description="Tax invoices are issued automatically when a payment is confirmed. Download links are secure and expire shortly after opening." />
      {q.isLoading ? (
        <InvoicesSkeleton />
      ) : q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.data.length ? (
        <EmptyState
          icon={<Receipt className="h-5 w-5" />}
          title="No invoices yet"
          description="Once an order is paid its tax invoice appears here, ready to download."
          action={
            <Button asChild variant="outline">
              <Link to="/dashboard/orders">View your orders</Link>
            </Button>
          }
        />
      ) : (
        <div className={cn('transition-opacity', q.isFetching && 'opacity-70')}>
          {/* Mobile: cards */}
          <ul className="space-y-3 md:hidden">
            {q.data.data.map((inv) => {
              const { orderId, orderNumber } = orderInfo(inv);
              return (
                <li key={inv._id} className="rounded-xl border bg-card p-4 shadow-card">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-mono text-sm font-semibold">{inv.invoiceNumber}</div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        Issued {formatDate(inv.issuedAt)}
                        {orderId && (
                          <>
                            {' · '}
                            <Link to={`/dashboard/orders/${orderId}`} className="font-mono text-copper-700 hover:underline">
                              {orderNumber ?? 'View order'}
                            </Link>
                          </>
                        )}
                      </div>
                    </div>
                    <InvoiceStatus status={inv.status} />
                  </div>
                  <div className="mt-3 flex items-end justify-between gap-3">
                    <div>
                      <div className="font-display text-lg font-bold tabular-nums">{formatMoney(inv.total, inv.currency)}</div>
                      <div className="font-mono text-[10px] text-muted-foreground">incl. {formatMoney(inv.tax, inv.currency)} {inv.taxLabel || 'tax'}</div>
                    </div>
                    <Button variant="outline" className="h-10" onClick={() => download(inv)} aria-label={`Download invoice ${inv.invoiceNumber} as PDF`}>
                      <Download /> PDF
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Desktop: table */}
          <Card className="hidden overflow-hidden md:block">
            <Table>
              <THead>
                <TR>
                  <TH>Invoice</TH>
                  <TH>Order</TH>
                  <TH>Issued</TH>
                  <TH>Status</TH>
                  <TH className="text-right">Tax</TH>
                  <TH className="text-right">Total</TH>
                  <TH className="text-right">
                    <span className="sr-only">Download</span>
                  </TH>
                </TR>
              </THead>
              <TBody>
                {q.data.data.map((inv) => {
                  const { orderId, orderNumber } = orderInfo(inv);
                  return (
                    <TR key={inv._id}>
                      <TD className="whitespace-nowrap font-mono text-sm font-semibold">{inv.invoiceNumber}</TD>
                      <TD className="whitespace-nowrap font-mono text-xs">
                        {orderId ? (
                          <Link to={`/dashboard/orders/${orderId}`} className="rounded hover:text-copper-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            {orderNumber ?? 'View order'}
                          </Link>
                        ) : (
                          '-'
                        )}
                      </TD>
                      <TD className="whitespace-nowrap font-mono text-xs">{formatDate(inv.issuedAt)}</TD>
                      <TD>
                        <InvoiceStatus status={inv.status} />
                      </TD>
                      <TD className="whitespace-nowrap text-right tabular-nums text-muted-foreground">{formatMoney(inv.tax, inv.currency)}</TD>
                      <TD className="whitespace-nowrap text-right font-semibold tabular-nums">{formatMoney(inv.total, inv.currency)}</TD>
                      <TD className="text-right">
                        <Button variant="outline" size="sm" onClick={() => download(inv)} aria-label={`Download invoice ${inv.invoiceNumber} as PDF`}>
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
        </div>
      )}
    </div>
  );
}

function InvoicesSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading invoices">
      <div className="space-y-3 md:hidden">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-[124px] rounded-xl" />
        ))}
      </div>
      <Card className="hidden overflow-hidden md:block">
        <div className="h-10 border-b bg-paper-50" />
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex items-center gap-6 border-b px-3 py-3.5 last:border-0">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-5 w-16 rounded-full" />
            <Skeleton className="ml-auto h-4 w-20" />
            <Skeleton className="h-8 w-16" />
          </div>
        ))}
      </Card>
    </div>
  );
}
