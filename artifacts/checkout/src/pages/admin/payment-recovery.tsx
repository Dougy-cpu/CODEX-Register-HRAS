import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import AdminLayout from "@/components/layout/AdminLayout";
import { Button, EmptyBlock, ErrorBlock, LoadingBlock, Notice, Panel, Status } from "@/components/sponsor/Ui";
import { getGetAdminPaymentRecoveryQueryKey, useGetAdminPaymentRecovery, useRetryAdminBookingPayment } from "@workspace/api-client-react";

export default function AdminPaymentRecovery() {
  const client = useQueryClient();
  const rows = useGetAdminPaymentRecovery({ query: { queryKey: getGetAdminPaymentRecoveryQueryKey() } });
  const retry = useRetryAdminBookingPayment();
  const [result, setResult] = useState<{ bookingId: number; state: string; url?: string | null; reused?: boolean } | null>(null);
  const [error, setError] = useState("");
  const run = (bookingId: number, operation: "resume_card" | "reconcile_invoice") => {
    if (!window.confirm(operation === "resume_card" ? "Resume the latest eligible card checkout for this booking?" : "Reconcile the invoice state for this booking?")) return;
    setError(""); setResult(null);
    retry.mutate({ id: bookingId, data: { operation, requestId: crypto.randomUUID() } }, {
      onSuccess: (response) => {
        setResult({ bookingId, state: response.state, url: response.url, reused: response.reusedExisting });
        void client.invalidateQueries({ queryKey: getGetAdminPaymentRecoveryQueryKey() });
      },
      onError: () => setError("The payment attempt could not be completed. No payment state was changed by this screen."),
    });
  };
  return <AdminLayout title="Payment recovery">
    <div className="hras-admin-page">
      <div className="hras-page-heading"><div><div className="hras-kicker">HRAS 2026 · ORGANISER TOOLS</div><h1>Payment recovery</h1><p>Review existing payment attempts and take a deliberate next step.</p></div></div>
      {error && <Notice kind="error">{error}</Notice>}
      {result && <Notice kind="success"><div>Booking {result.bookingId}: <strong>{result.state.replaceAll("_", " ")}</strong>{result.reused ? " · Existing provider action reused." : ""}{result.url && <a className="hras-result-link" data-testid={`link-secure-checkout-${result.bookingId}`} href={result.url} target="_blank" rel="noreferrer">Continue secure card checkout <ArrowUpRight size={14}/></a>}</div></Notice>}
      <Panel title="Bookings needing attention" eyebrow="PAYMENT ATTEMPTS" action={<Button quiet className="small" testId="button-refresh-recovery" onClick={() => void rows.refetch()}><RefreshCw size={13}/>Refresh</Button>}>
        {rows.isLoading ? <LoadingBlock label="Loading payment attempts"/> : rows.isError ? <ErrorBlock message="Payment recovery records are unavailable." retry={() => void rows.refetch()}/> : !rows.data?.length ? <EmptyBlock title="No payment recovery actions" detail="Bookings that need a payment retry or invoice reconciliation will appear here."/> :
          <div className="hras-table-wrap"><table className="hras-table"><thead><tr><th>Booking</th><th>Status</th><th>Method</th><th>Amount</th><th>Latest attempt</th><th>Updated</th><th>Actions</th></tr></thead><tbody>
            {rows.data.map((row) => <tr key={row.bookingId} data-testid={`recovery-row-${row.bookingId}`}><td><strong>{row.orderReference || `#${row.bookingId}`}</strong><div className="hras-subtext">Booking {row.bookingId}</div></td><td><Status>{row.status}</Status></td><td>{row.paymentMethod || "Not set"}</td><td className="hras-count">{new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(row.totalAmount / 100)}</td><td>{row.latestAttemptStatus || "No attempt"}{row.latestOperation && <div className="hras-subtext">{row.latestOperation.replaceAll("_", " ")}</div>}</td><td>{new Date(row.updatedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</td><td><div className="hras-button-row">{row.paymentMethod === "card" && <Button className="small" testId={`button-resume-card-${row.bookingId}`} disabled={retry.isPending} onClick={() => run(row.bookingId, "resume_card")}>Resume card</Button>}{row.paymentMethod === "invoice" && <Button quiet className="small" testId={`button-reconcile-invoice-${row.bookingId}`} disabled={retry.isPending} onClick={() => run(row.bookingId, "reconcile_invoice")}>Reconcile invoice</Button>}{!["card", "invoice"].includes(row.paymentMethod || "") && <span className="hras-subtext">No supported action</span>}</div></td></tr>)}
          </tbody></table></div>}
      </Panel>
    </div>
  </AdminLayout>;
}
