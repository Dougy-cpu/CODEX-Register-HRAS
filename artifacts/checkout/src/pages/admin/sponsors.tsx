import { FormEvent, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Copy, Download, Plus, Send } from "lucide-react";
import AdminLayout from "@/components/layout/AdminLayout";
import { Button, EmptyBlock, ErrorBlock, Field, LoadingBlock, Notice, Panel, Status } from "@/components/sponsor/Ui";
import {
  getExportScannerBadgesQueryKey, getGetScannerReadinessQueryKey, getListSponsorsQueryKey, getListSponsorPackagesQueryKey,
  useCreateSponsor, useCreateSponsorInvite, useCreateSponsorPackage, useCreateSponsorTask, useDecideSponsorPassRequest,
  useExportScannerBadges, useGetScannerReadiness, useListSponsors, useListSponsorPackages,
  useReviewSponsorAsset, useUpdateSponsor, useUpdateSponsorPackage,
} from "@workspace/api-client-react";
import type { SponsorPackageInput } from "@workspace/api-client-react";

function parseLines(value: string, key: "passLabel"): SponsorPackageInput["passEntitlements"];
function parseLines(value: string, key: "sessionType"): SponsorPackageInput["sessionEntitlements"];
function parseLines(value: string, key: "passLabel" | "sessionType") {
  return value.split("\n").map((line) => line.trim()).filter(Boolean).map((line) => {
    const [label, quantity] = line.split("|");
    return { [key]: label.trim(), quantity: Number(quantity) };
  }).filter((row) => row[key] && Number.isInteger(row.quantity) && row.quantity >= 0) as SponsorPackageInput["passEntitlements"] & SponsorPackageInput["sessionEntitlements"];
}

export default function AdminSponsors() {
  const client = useQueryClient();
  const sponsors = useListSponsors({ query: { queryKey: getListSponsorsQueryKey() } });
  const packages = useListSponsorPackages({ query: { queryKey: getListSponsorPackagesQueryKey() } });
  const readiness = useGetScannerReadiness({ query: { queryKey: getGetScannerReadinessQueryKey() } });
  const exportQuery = useExportScannerBadges({ query: { queryKey: getExportScannerBadgesQueryKey(), enabled: false } });
  const createSponsor = useCreateSponsor();
  const createPackage = useCreateSponsorPackage();
  const updatePackage = useUpdateSponsorPackage();
  const createInvite = useCreateSponsorInvite();
  const updateSponsor = useUpdateSponsor();
  const createTask = useCreateSponsorTask();
  const decideRequest = useDecideSponsorPassRequest();
  const reviewAsset = useReviewSponsorAsset();
  const [company, setCompany] = useState("");
  const [packageId, setPackageId] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [packageName, setPackageName] = useState("");
  const [packageDescription, setPackageDescription] = useState("");
  const [passRows, setPassRows] = useState("");
  const [sessionRows, setSessionRows] = useState("");
  const [packageActive, setPackageActive] = useState(true);
  const [invitation, setInvitation] = useState("");
  const [notice, setNotice] = useState("");
  const [assetId, setAssetId] = useState("");
  const [assetSponsorId, setAssetSponsorId] = useState("");
  const [assetNote, setAssetNote] = useState("");
  const [editingPackage, setEditingPackage] = useState<number | null>(null);
  const [reviewStatus, setReviewStatus] = useState<"approved" | "changes_requested" | "rejected">("approved");
  const sponsorRows = useMemo(() => sponsors.data ?? [], [sponsors.data]);
  const packageRows = useMemo(() => packages.data ?? [], [packages.data]);
  const refresh = () => {
    void client.invalidateQueries({ queryKey: getListSponsorsQueryKey() });
    void client.invalidateQueries({ queryKey: getListSponsorPackagesQueryKey() });
  };
  const submitSponsor = (event: FormEvent) => {
    event.preventDefault();
    const selected = Number(packageId);
    if (!company.trim() || !contactName.trim() || !contactEmail.trim() || !Number.isFinite(selected)) return;
    createSponsor.mutate({ data: { company: company.trim(), packageId: selected, contacts: [{ role: "primary", name: contactName.trim(), email: contactEmail.trim() }] } }, {
      onSuccess: () => { setCompany(""); setContactName(""); setContactEmail(""); setNotice("Sponsor record created."); refresh(); },
      onError: () => setNotice("Sponsor could not be created. Check the details and try again."),
    });
  };
  const submitPackage = (event: FormEvent) => {
    event.preventDefault();
    const input: SponsorPackageInput = {
      name: packageName.trim(),
      description: packageDescription.trim() || null,
      passEntitlements: parseLines(passRows, "passLabel"),
      sessionEntitlements: parseLines(sessionRows, "sessionType"),
      isActive: packageActive,
    };
    if (!input.name) return;
    const hasInvalidRow = (value: string) => value.split("\n").map((line) => line.trim()).filter(Boolean).some((line) => {
      const [label, quantity] = line.split("|");
      return !label?.trim() || !quantity?.trim() || !Number.isInteger(Number(quantity)) || Number(quantity) < 0;
    });
    if (hasInvalidRow(passRows) || hasInvalidRow(sessionRows)) { setNotice("Each entitlement must use a label and a whole-number quantity separated by |."); return; }
    const options = { onSuccess: () => { setPackageName(""); setPackageDescription(""); setPassRows(""); setSessionRows(""); setPackageActive(true); setEditingPackage(null); setNotice("Package settings saved."); refresh(); }, onError: () => setNotice("Package settings could not be saved.") };
    if (editingPackage !== null) updatePackage.mutate({ packageId: editingPackage, data: input }, options);
    else createPackage.mutate({ data: input }, options);
  };
  const sendInvite = (id: number, role: "coordinator" | "rep", name: string, email: string) => {
    if (!name.trim() || !email.trim()) { setNotice("Enter a name and email before creating an invitation."); return; }
    createInvite.mutate({ sponsorId: id, data: { name: name.trim(), email: email.trim(), role } }, {
      onSuccess: (result) => { setInvitation(result.inviteUrl); setNotice("One-time invitation created. Copy it to share securely."); },
      onError: () => setNotice("Invitation could not be created."),
    });
  };
  const downloadBadges = async () => {
    const result = await exportQuery.refetch();
    if (result.data) {
      const blob = new Blob([result.data], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url; link.download = "hras-2026-named-badges.csv"; link.click(); URL.revokeObjectURL(url);
    }
  };
  const copyInvite = async () => {
    try { await navigator.clipboard.writeText(new URL(invitation, window.location.origin).toString()); setNotice("Invitation link copied."); }
    catch { setNotice("Copy is unavailable in this browser. Select and copy the invitation URL."); }
  };
  const decide = (sponsorId: number, requestId: number, decision: "approved" | "declined") => {
    if (!window.confirm(`Confirm ${decision === "approved" ? "approval" : "declining"} this pass request?`)) return;
    decideRequest.mutate({ sponsorId, requestId, data: { decision } }, { onSuccess: refresh, onError: () => setNotice("Decision was not saved. Try again.") });
  };
  const reviewAssetAction = (event: FormEvent) => {
    event.preventDefault();
    if (!assetSponsorId || !assetId.trim()) return;
    if (!window.confirm(`Confirm asset review: ${reviewStatus.replaceAll("_", " ")}?`)) return;
    reviewAsset.mutate({ sponsorId: Number(assetSponsorId), assetId: assetId.trim(), data: { status: reviewStatus, reviewNote: assetNote.trim() || null } }, { onSuccess: () => { setAssetId(""); setAssetNote(""); setNotice("Asset review saved."); }, onError: () => setNotice("Asset review could not be saved.") });
  };
  return <AdminLayout title="Sponsors & representatives">
    <div className="hras-admin-page">
      <div className="hras-page-heading"><div><div className="hras-kicker">HRAS 2026 · PARTNERS</div><h1>Sponsors &amp; representatives</h1><p>Set up partner packages, coordinate passes and keep event readiness in view.</p></div></div>
      {notice && <Notice kind={notice.includes("could not") || notice.includes("not saved") ? "error" : "success"}>{notice}</Notice>}
      {invitation && <Panel title="Invitation ready" eyebrow="PRIVATE LINK"><div className="hras-invite-copy"><code>{invitation}</code><Button testId="button-copy-invite" onClick={copyInvite}><Copy size={14}/>Copy invitation</Button></div><p className="hras-muted">This is a one-time link. Share it directly with the invited person.</p></Panel>}
      <div className="hras-metrics">
        <div className="hras-metric"><span>Sponsors</span><strong>{sponsors.isLoading ? "—" : sponsorRows.length}</strong></div>
        <div className="hras-metric"><span>Named attendees</span><strong>{readiness.data?.namedAttendees ?? (readiness.isLoading ? "—" : "0")}</strong></div>
        <div className="hras-metric"><span>Awaiting details</span><strong>{readiness.data?.awaitingDetails ?? "—"}</strong></div>
        <div className="hras-metric"><span>Scanner reps</span><strong>{readiness.data?.sponsorReps ?? "—"}</strong></div>
      </div>
      <div className="hras-grid">
        <div className="hras-col-5"><Panel title={editingPackage ? "Edit package" : "Package setup"} eyebrow="ORGANISER DEFINED">
          <form className="hras-form" onSubmit={submitPackage}>
            <Field label="Package name"><input required value={packageName} onChange={(e) => setPackageName(e.target.value)} data-testid="input-package-name" /></Field>
            <Field label="Description"><textarea value={packageDescription} onChange={(e) => setPackageDescription(e.target.value)} data-testid="input-package-description" /></Field>
            <Field label="Pass entitlements" hint="One per line: pass label | quantity. Enter only organiser-approved entitlements."><textarea placeholder="Pass label | quantity" value={passRows} onChange={(e) => setPassRows(e.target.value)} data-testid="input-package-passes" /></Field>
            <Field label="Session entitlements" hint="One per line: session type | quantity."><textarea placeholder="Session type | quantity" value={sessionRows} onChange={(e) => setSessionRows(e.target.value)} data-testid="input-package-sessions" /></Field>
            <label className="hras-checkbox"><input type="checkbox" checked={packageActive} onChange={(e) => setPackageActive(e.target.checked)} data-testid="checkbox-package-active"/><span>Available for new sponsor records</span></label>
            <div className="hras-button-row"><Button type="submit" testId="button-save-package" disabled={createPackage.isPending || updatePackage.isPending}>{editingPackage ? "Save package" : "Add package"}</Button>{editingPackage !== null && <Button quiet testId="button-cancel-package-edit" onClick={() => { setEditingPackage(null); setPackageName(""); setPackageDescription(""); setPassRows(""); setSessionRows(""); }}>Cancel</Button>}</div>
          </form>
          <div className="hras-divider"/>
          <div className="hras-list">
            {packages.isLoading ? <LoadingBlock label="Loading packages"/> : packages.isError ? <ErrorBlock message="Packages are unavailable." retry={() => void packages.refetch()}/> : packageRows.length === 0 ? <EmptyBlock title="No packages yet" detail="Add organiser-defined package settings to begin."/> : packageRows.map((item) => <div className="hras-list-row" key={item.id} data-testid={`package-${item.id}`}><div><div className="hras-row-title">{item.name} {!item.isActive && <Status>paused</Status>}</div><div className="hras-subtext">{item.passEntitlements.map((x) => `${x.passLabel} · ${x.quantity}`).join(" / ") || "No pass entitlement"}{item.sessionEntitlements.length > 0 ? ` · ${item.sessionEntitlements.map((x) => `${x.sessionType} · ${x.quantity}`).join(" / ")}` : ""}</div></div><Button quiet className="small" testId={`button-edit-package-${item.id}`} onClick={() => { setEditingPackage(item.id); setPackageName(item.name); setPackageDescription(item.description ?? ""); setPassRows(item.passEntitlements.map((x) => `${x.passLabel} | ${x.quantity}`).join("\n")); setSessionRows(item.sessionEntitlements.map((x) => `${x.sessionType} | ${x.quantity}`).join("\n")); setPackageActive(item.isActive); }}>Edit</Button></div>)}
          </div>
        </Panel></div>
        <div className="hras-col-7"><Panel title="Add a sponsor" eyebrow="SPONSOR DIRECTORY">
          <form className="hras-form" onSubmit={submitSponsor}>
            <div className="hras-form-row"><Field label="Company"><input required value={company} onChange={(e) => setCompany(e.target.value)} data-testid="input-sponsor-company"/></Field><Field label="Package"><select required value={packageId} onChange={(e) => setPackageId(e.target.value)} data-testid="select-sponsor-package"><option value="">Select a configured package</option>{packageRows.filter((p) => p.isActive).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field></div>
            <div className="hras-form-row"><Field label="Primary contact"><input required value={contactName} onChange={(e) => setContactName(e.target.value)} data-testid="input-contact-name"/></Field><Field label="Contact email"><input required type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} data-testid="input-contact-email"/></Field></div>
            <Button type="submit" testId="button-create-sponsor" disabled={createSponsor.isPending || !packageRows.some((p) => p.isActive)}><Plus size={15}/>Create sponsor record</Button>
          </form>
          <div className="hras-divider"/>
          {sponsors.isLoading ? <LoadingBlock label="Loading sponsors"/> : sponsors.isError ? <ErrorBlock message="Sponsor records are unavailable." retry={() => void sponsors.refetch()}/> : sponsorRows.length === 0 ? <EmptyBlock title="No sponsors in the directory" detail="Create a sponsor record once an organiser package is configured."/> : <div className="hras-list">{sponsorRows.map((sponsor) => <SponsorRecord key={sponsor.id} sponsor={sponsor} sendInvite={sendInvite} decide={decide}
            updateStatus={(status) => updateSponsor.mutate({ sponsorId: sponsor.id, data: { status } }, { onSuccess: refresh, onError: () => setNotice("Sponsor status could not be updated.") })}
            addTask={(taskKey, label, dueAt) => createTask.mutate({ sponsorId: sponsor.id, data: { taskKey: taskKey || `task-${crypto.randomUUID()}`, label, dueAt: dueAt ? new Date(`${dueAt}T23:59:59`).toISOString() : null } }, { onSuccess: () => { setNotice("Logistics task added."); refresh(); }, onError: () => setNotice("Logistics task could not be added.") })}
          />)}</div>}
        </Panel></div>
        <div className="hras-col-7"><Panel title="Pass request decisions" eyebrow="REVIEW QUEUE">
          {sponsors.isLoading ? <LoadingBlock/> : sponsorRows.flatMap((sponsor) => sponsor.passRequests.filter((request) => request.status === "pending").map((request) => ({ sponsor, request }))).length === 0 ? <EmptyBlock title="No pass requests to review" detail="Pending requests will appear here for organiser decision."/> :
            <div className="hras-list">{sponsorRows.flatMap((sponsor) => sponsor.passRequests.filter((r) => r.status === "pending").map((request) => <div className="hras-list-row" key={`${sponsor.id}-${request.id}`} data-testid={`pass-request-${request.id}`}><div><div className="hras-row-title">{sponsor.company} · {request.quantity} {request.passLabel}</div><div className="hras-subtext">{request.reason}</div></div><div className="hras-button-row"><Button className="small" testId={`button-approve-request-${request.id}`} onClick={() => decide(sponsor.id, request.id, "approved")}>Approve</Button><Button quiet className="small" testId={`button-decline-request-${request.id}`} onClick={() => decide(sponsor.id, request.id, "declined")}>Decline</Button></div></div>))}</div>}
        </Panel></div>
        <div className="hras-col-5"><Panel title="Scanner & badge readiness" eyebrow="ON-SITE CHECK">
          {readiness.isLoading ? <LoadingBlock label="Checking scanner readiness"/> : readiness.isError ? <ErrorBlock message="Readiness could not be checked." retry={() => void readiness.refetch()}/> : <><div className="hras-notice info">Event key <strong>{readiness.data?.eventKey}</strong>. Named attendee records are ready for the scanner when badge codes are issued.</div><div className="hras-list">{[["Active registrations",readiness.data?.activeRegistrations],["Named attendees",readiness.data?.namedAttendees],["Awaiting details",readiness.data?.awaitingDetails],["Badge codes",readiness.data?.badgeCodes],["Sponsor reps",readiness.data?.sponsorReps]].map(([label,value]) => <div className="hras-list-row" key={String(label)}><span className="hras-subtext">{label}</span><strong className="hras-count">{value ?? 0}</strong></div>)}</div></>}
          <div className="hras-divider"/><Button quiet testId="button-export-named-badges" onClick={downloadBadges} disabled={exportQuery.isFetching}><Download size={14}/>{exportQuery.isFetching ? "Preparing export…" : "Export named badges"}</Button>
          {exportQuery.isError && <div className="hras-subtext" role="alert">The named badge export could not be prepared. Try again.</div>}
        </Panel></div>
        <div className="hras-col-5"><Panel title="Asset review" eyebrow="SPONSOR FILES">
          <p className="hras-subtext">Review a submitted sponsor asset by its sponsor and asset reference. Asset identifiers are available in the sponsor workspace.</p>
          <form className="hras-form" onSubmit={reviewAssetAction}>
            <Field label="Sponsor"><select required value={assetSponsorId} onChange={(e) => setAssetSponsorId(e.target.value)} data-testid="select-asset-sponsor"><option value="">Choose sponsor</option>{sponsorRows.map((s) => <option key={s.id} value={s.id}>{s.company}</option>)}</select></Field>
            <Field label="Asset ID"><input required value={assetId} onChange={(e) => setAssetId(e.target.value)} data-testid="input-asset-id"/></Field>
            <Field label="Review outcome"><select value={reviewStatus} onChange={(e) => setReviewStatus(e.target.value as typeof reviewStatus)} data-testid="select-asset-review-status"><option value="approved">Approved</option><option value="changes_requested">Changes requested</option><option value="rejected">Rejected</option></select></Field>
            <Field label="Review note"><textarea value={assetNote} onChange={(e) => setAssetNote(e.target.value)} data-testid="input-asset-review-note"/></Field>
            <Button type="submit" testId="button-submit-asset-review" disabled={reviewAsset.isPending}>Save review</Button>
          </form>
        </Panel></div>
      </div>
    </div>
  </AdminLayout>;
}

function SponsorRecord({ sponsor, sendInvite, decide, updateStatus, addTask }: { sponsor: import("@workspace/api-client-react").AdminSponsor; sendInvite: (id: number, role: "coordinator" | "rep", name: string, email: string) => void; decide: (sponsorId: number, requestId: number, decision: "approved" | "declined") => void; updateStatus: (status: "draft" | "active" | "paused" | "archived") => void; addTask: (taskKey: string, label: string, dueAt?: string) => void }) {
  const [name, setName] = useState(sponsor.contacts[0]?.name ?? "");
  const [email, setEmail] = useState(sponsor.contacts[0]?.email ?? "");
  const [role, setRole] = useState<"coordinator" | "rep">("coordinator");
  const [taskLabel, setTaskLabel] = useState("");
  const [taskDue, setTaskDue] = useState("");
  return <div className="hras-sponsor-card" data-testid={`sponsor-record-${sponsor.id}`}>
    <div className="hras-sponsor-title"><div><div className="hras-row-title">{sponsor.company}</div><div className="hras-subtext">{sponsor.packageName ?? "No package"} · {sponsor.staff.length} named passes · {sponsor.sessions.length} sessions</div></div><Status>{sponsor.status}</Status></div>
    <div className="hras-admin-sponsor-tools"><label>Status<select aria-label={`Sponsor status for ${sponsor.company}`} value={sponsor.status} onChange={(e) => { const status = e.target.value as "draft" | "active" | "paused" | "archived"; if (status === sponsor.status || window.confirm(`Change ${sponsor.company} to ${status}?`)) updateStatus(status); }} data-testid={`select-sponsor-status-${sponsor.id}`}><option value="draft">Draft</option><option value="active">Active</option><option value="paused">Paused</option><option value="archived">Archived</option></select></label></div>
    <div className="hras-sponsor-entitlements">{sponsor.passEntitlements.map((item) => <span key={item.passLabel}>{item.passLabel} <b>{item.assigned}/{item.quantity}</b></span>)}</div>
    {sponsor.sessions.map((session) => <div className="hras-subtext" key={session.id}>Session · {session.title} <Status>{session.status}</Status></div>)}
    {sponsor.passRequests.filter((r) => r.status !== "pending").map((r) => <div className="hras-subtext" key={r.id}>Request #{r.id}: {r.status} — {r.decisionNote || "No organiser note"}</div>)}
    <form className="hras-invite-form" onSubmit={(e) => { e.preventDefault(); if (!taskLabel.trim()) return; addTask(taskLabel.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 100), taskLabel.trim(), taskDue); setTaskLabel(""); setTaskDue(""); }}>
      <input aria-label={`Logistics task for ${sponsor.company}`} value={taskLabel} onChange={(e) => setTaskLabel(e.target.value)} placeholder="Add logistics task" data-testid={`input-sponsor-task-${sponsor.id}`}/>
      <input aria-label={`Task deadline for ${sponsor.company}`} type="date" value={taskDue} onChange={(e) => setTaskDue(e.target.value)} data-testid={`input-sponsor-task-due-${sponsor.id}`}/>
      <Button type="submit" className="small" testId={`button-add-sponsor-task-${sponsor.id}`}>Add task</Button>
    </form>
    <form className="hras-invite-form" onSubmit={(e) => { e.preventDefault(); sendInvite(sponsor.id, role, name, email); }}>
      <input aria-label={`Invite name for ${sponsor.company}`} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" data-testid={`input-invite-name-${sponsor.id}`}/>
      <input aria-label={`Invite email for ${sponsor.company}`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" data-testid={`input-invite-email-${sponsor.id}`}/>
      <select aria-label="Invitation role" value={role} onChange={(e) => setRole(e.target.value as typeof role)} data-testid={`select-invite-role-${sponsor.id}`}><option value="coordinator">Coordinator</option><option value="rep">Rep</option></select>
      <Button type="submit" className="small" testId={`button-create-invite-${sponsor.id}`}><Send size={13}/>Invite</Button>
    </form>
  </div>;
}
