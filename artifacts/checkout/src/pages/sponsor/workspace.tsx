import { FormEvent, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Copy, FileUp, Plus, Trash2, UserPlus } from "lucide-react";
import { SponsorShell } from "@/components/sponsor/SponsorShell";
import { Button, EmptyBlock, ErrorBlock, Field, LoadingBlock, Notice, Panel, Status } from "@/components/sponsor/Ui";
import {
  getGetSponsorWorkspaceQueryKey, getListSponsorAssetsQueryKey,
  useAddSponsorPresenter, useAddSponsorStaff, useCreateSponsorMemberInvite, useCreateSponsorSession,
  useGetSponsorWorkspace, useListSponsorAssets, useRequestSponsorPasses, useUpdateSponsorContacts,
  useUpdateSponsorSession, useUpdateSponsorStaff, useUploadSponsorAsset, useAcknowledgeSponsorTask,
  useEndSponsorSession,
} from "@workspace/api-client-react";
import type { SponsorContact, SponsorSession } from "@workspace/api-client-react";

export default function SponsorWorkspacePage() {
  const client = useQueryClient();
  const workspace = useGetSponsorWorkspace({ query: { queryKey: getGetSponsorWorkspaceQueryKey() } });
  const assets = useListSponsorAssets({ query: { queryKey: getListSponsorAssetsQueryKey() } });
  const addStaff = useAddSponsorStaff();
  const updateStaff = useUpdateSponsorStaff();
  const requestPasses = useRequestSponsorPasses();
  const updateContacts = useUpdateSponsorContacts();
  const createSession = useCreateSponsorSession();
  const updateSession = useUpdateSponsorSession();
  const addPresenter = useAddSponsorPresenter();
  const uploadAsset = useUploadSponsorAsset();
  const acknowledgeTask = useAcknowledgeSponsorTask();
  const invite = useCreateSponsorMemberInvite();
  const endSession = useEndSponsorSession();
  const [, setLocation] = useLocation();
  const [notice, setNotice] = useState("");
  const [staffName, setStaffName] = useState("");
  const [staffLast, setStaffLast] = useState("");
  const [staffEmail, setStaffEmail] = useState("");
  const [staffJob, setStaffJob] = useState("");
  const [staffDietary, setStaffDietary] = useState("");
  const [staffEntitlement, setStaffEntitlement] = useState("");
  const [requestLabel, setRequestLabel] = useState("");
  const [requestQuantity, setRequestQuantity] = useState("1");
  const [requestReason, setRequestReason] = useState("");
  const [sessionEntitlement, setSessionEntitlement] = useState("");
  const [sessionTitle, setSessionTitle] = useState("");
  const [sessionType, setSessionType] = useState("");
  const [sessionFormat, setSessionFormat] = useState("");
  const [sessionDescription, setSessionDescription] = useState("");
  const [presenterSessionId, setPresenterSessionId] = useState("");
  const [presenterName, setPresenterName] = useState("");
  const [presenterEmail, setPresenterEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteCredit, setInviteCredit] = useState("100");
  const [inviteLink, setInviteLink] = useState("");
  const [contactList, setContactList] = useState<Array<{ role: "primary" | "onsite" | "billing" | "other"; name: string; email: string; phone: string; jobTitle: string }>>([]);
  const [contactInit, setContactInit] = useState(false);
  useEffect(() => {
    if (workspace.data && !contactInit) {
      setContactList(workspace.data.contacts.map((contact: SponsorContact) => ({ role: contact.role, name: contact.name, email: contact.email, phone: contact.phone ?? "", jobTitle: contact.jobTitle ?? "" })));
      setContactInit(true);
    }
  }, [workspace.data, contactInit]);
  const refresh = () => {
    void client.invalidateQueries({ queryKey: getGetSponsorWorkspaceQueryKey() });
    void client.invalidateQueries({ queryKey: getListSponsorAssetsQueryKey() });
  };
  const showMutation = (message: string) => { setNotice(message); refresh(); };
  const assignStaff = (event: FormEvent) => {
    event.preventDefault();
    if (!staffEntitlement || !staffName.trim() || !staffLast.trim() || !staffEmail.trim()) return;
    addStaff.mutate({ data: { entitlementId: Number(staffEntitlement), firstName: staffName.trim(), lastName: staffLast.trim(), email: staffEmail.trim(), company: workspace.data?.sponsor.company, jobTitle: staffJob.trim() || null, dietaryRequirements: staffDietary.trim() || null, status: "confirmed" } }, {
      onSuccess: () => { setStaffName(""); setStaffLast(""); setStaffEmail(""); setStaffJob(""); setStaffDietary(""); showMutation("Pass details saved."); },
      onError: () => setNotice("Pass details could not be saved."),
    });
  };
  const requestExtra = (event: FormEvent) => {
    event.preventDefault();
    if (!requestLabel || requestReason.trim().length < 5) return;
    requestPasses.mutate({ data: { passLabel: requestLabel, quantity: Number(requestQuantity), reason: requestReason.trim() } }, {
      onSuccess: () => { setRequestReason(""); showMutation("Extra pass request submitted for organiser review."); },
      onError: () => setNotice("Extra pass request could not be submitted."),
    });
  };
  const saveContacts = (event: FormEvent) => {
    event.preventDefault();
    if (!contactList.length || contactList.some((contact) => !contact.name.trim() || !contact.email.trim())) return;
    updateContacts.mutate({ data: { contacts: contactList.map((contact) => ({ ...contact, name: contact.name.trim(), email: contact.email.trim(), phone: contact.phone.trim() || null, jobTitle: contact.jobTitle.trim() || null })) } }, {
      onSuccess: () => showMutation("Sponsor contacts updated."),
      onError: () => setNotice("Contacts could not be updated."),
    });
  };
  const saveSession = (event: FormEvent) => {
    event.preventDefault();
    if (!sessionEntitlement || !sessionTitle.trim() || !sessionType.trim()) return;
    createSession.mutate({ data: { entitlementId: Number(sessionEntitlement), title: sessionTitle.trim(), sessionType: sessionType.trim(), format: sessionFormat.trim() || null, description: sessionDescription.trim() || null } }, {
      onSuccess: () => { setSessionTitle(""); setSessionType(""); setSessionFormat(""); setSessionDescription(""); showMutation("Session draft created."); },
      onError: () => setNotice("Session could not be created."),
    });
  };
  const addPresenterToSession = (event: FormEvent) => {
    event.preventDefault();
    if (!presenterSessionId || !presenterName.trim()) return;
    addPresenter.mutate({ sessionId: Number(presenterSessionId), data: { name: presenterName.trim(), email: presenterEmail.trim() || null } }, {
      onSuccess: () => { setPresenterName(""); setPresenterEmail(""); showMutation("Presenter added."); },
      onError: () => setNotice("Presenter could not be added."),
    });
  };
  const upload = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const file = (form.elements.namedItem("asset-file") as HTMLInputElement).files?.[0];
    const category = (form.elements.namedItem("asset-category") as HTMLSelectElement).value as "logo" | "slides" | "handout" | "other";
    if (!file) { setNotice("Choose a file to upload."); return; }
    uploadAsset.mutate({ data: { file, category } }, {
      onSuccess: () => { form.reset(); showMutation("Private file uploaded for review."); },
      onError: () => setNotice("File upload failed. The file has not been added."),
    });
  };
  const createRepInvite = (event: FormEvent) => {
    event.preventDefault();
    if (!inviteName.trim() || !inviteEmail.trim()) return;
    invite.mutate({ data: { name: inviteName.trim(), email: inviteEmail.trim(), role: "rep", scannerCredit: Number(inviteCredit) } }, {
      onSuccess: (response) => { setInviteLink(response.inviteUrl); setInviteName(""); setInviteEmail(""); setNotice("One-time rep invitation created."); },
      onError: () => setNotice("Rep invitation could not be created."),
    });
  };
  const signOut = () => {
    if (!window.confirm("Sign out of your private sponsor workspace?")) return;
    endSession.mutate(undefined, { onSuccess: () => setLocation("/"), onError: () => setNotice("You could not be signed out. Please try again.") });
  };
  const copyInvite = async () => {
    try { await navigator.clipboard.writeText(new URL(inviteLink, window.location.origin).toString()); setNotice("Invitation copied."); }
    catch { setNotice("Clipboard is unavailable. Select and copy the link."); }
  };
  const submitSession = (session: SponsorSession) => {
    if (!window.confirm(`Submit “${session.title}” for HRAS review?`)) return;
    updateSession.mutate({ sessionId: session.id, data: { entitlementId: session.entitlementId, title: session.title, sessionType: session.sessionType, format: session.format ?? null, description: session.description ?? null, submitForReview: true } }, { onSuccess: () => showMutation("Session submitted for review."), onError: () => setNotice("Session could not be submitted.") });
  };
  if (workspace.isLoading) return <SponsorShell title="Sponsor workspace" onSignOut={signOut} signingOut={endSession.isPending}><LoadingBlock/></SponsorShell>;
  if (workspace.isError || !workspace.data) return <SponsorShell title="Sponsor workspace" onSignOut={signOut} signingOut={endSession.isPending}><ErrorBlock message="Your sponsor workspace could not be loaded." retry={() => void workspace.refetch()}/></SponsorShell>;
  const data = workspace.data;
  if (data.member.role !== "coordinator") return <SponsorShell title="Sponsor workspace" onSignOut={signOut} signingOut={endSession.isPending}><Notice kind="warning">This area is for sponsor coordinators. Your representative tools are available in the lead scanner.</Notice></SponsorShell>;
  const assignablePasses = data.passEntitlements.map((entitlement) => ({
    ...entitlement,
    entitlementId: data.staff.find((person) => person.passLabel === entitlement.passLabel)?.entitlementId,
  })).filter((entitlement) => entitlement.available > 0 && entitlement.entitlementId !== undefined);
  const addressableSessions = data.sessionEntitlements.map((entitlement) => ({
    ...entitlement,
    entitlementId: data.sessions.find((session) => session.sessionType === entitlement.sessionType)?.entitlementId,
  })).filter((entitlement) => entitlement.available > 0 && entitlement.entitlementId !== undefined);
  return <SponsorShell title="Sponsor workspace" onSignOut={signOut} signingOut={endSession.isPending}>
    {notice && <Notice kind={notice.includes("could not") || notice.includes("failed") ? "error" : "success"}>{notice}</Notice>}
    <div className="hras-notice info"><strong>{data.sponsor.company}</strong>{data.sponsor.packageName && <> · {data.sponsor.packageName}</>}<span className="hras-subtext"> Manage team places, separate sessions and event logistics in one private space.</span></div>
    <div className="hras-metrics">
      {data.passEntitlements.map((item) => <div className="hras-metric" key={item.passLabel} data-testid={`metric-pass-${item.passLabel}`}><span>{item.passLabel}</span><strong>{item.assigned}<small> / {item.quantity}</small></strong><span>{item.available} available</span></div>)}
      {data.sessionEntitlements.map((item) => <div className="hras-metric" key={item.sessionType} data-testid={`metric-session-${item.sessionType}`}><span>{item.sessionType} sessions</span><strong>{item.assigned}<small> / {item.quantity}</small></strong><span>{item.available} available</span></div>)}
      {!data.passEntitlements.length && !data.sessionEntitlements.length && <div className="hras-metric"><span>Entitlements</span><strong>—</strong><span>Organiser settings determine available places.</span></div>}
    </div>
    <div className="hras-grid">
      <div className="hras-col-7"><Panel title="Assign team passes" eyebrow="NAMED ATTENDEES">
        <form className="hras-form" onSubmit={assignStaff}><div className="hras-form-row"><Field label="Available pass"><select required value={staffEntitlement} onChange={(e) => setStaffEntitlement(e.target.value)} data-testid="select-staff-entitlement"><option value="">Choose pass</option>{assignablePasses.map((item) => <option key={item.passLabel} value={item.entitlementId}>{item.passLabel} · {item.available} left</option>)}</select></Field><div className="hras-subtext">{assignablePasses.length ? "Select an organiser-provided available pass." : "Pass entitlements are visible, but this response does not expose their assignment identifiers. Ask an organiser to confirm the entitlement before assigning a place."}</div></div>
          <div className="hras-form-row"><Field label="First name"><input required value={staffName} onChange={(e) => setStaffName(e.target.value)} data-testid="input-staff-first-name"/></Field><Field label="Last name"><input required value={staffLast} onChange={(e) => setStaffLast(e.target.value)} data-testid="input-staff-last-name"/></Field></div>
          <div className="hras-form-row"><Field label="Work email"><input required type="email" value={staffEmail} onChange={(e) => setStaffEmail(e.target.value)} data-testid="input-staff-email"/></Field><Field label="Job title"><input value={staffJob} onChange={(e) => setStaffJob(e.target.value)} data-testid="input-staff-job-title"/></Field></div>
          <Field label="Dietary or accessibility requirements"><input value={staffDietary} onChange={(e) => setStaffDietary(e.target.value)} data-testid="input-staff-dietary"/></Field>
          <Button type="submit" testId="button-assign-staff" disabled={addStaff.isPending || !assignablePasses.length}><UserPlus size={15}/>Save attendee details</Button>
        </form>
        <div className="hras-divider"/>
        {data.staff.length ? <div className="hras-list">{data.staff.map((person) => <div className="hras-list-row" key={person.id} data-testid={`staff-${person.id}`}><div><div className="hras-row-title">{person.firstName || "Details needed"} {person.lastName || ""}</div><div className="hras-subtext">{person.passLabel} · {person.email || "No email yet"}{person.dietaryRequirements ? ` · ${person.dietaryRequirements}` : ""}</div></div><div className="hras-button-row"><Status>{person.status}</Status>{person.status !== "confirmed" && <Button quiet className="small" testId={`button-confirm-staff-${person.id}`} onClick={() => updateStaff.mutate({ staffId: person.id, data: { entitlementId: person.entitlementId, firstName: person.firstName ?? "", lastName: person.lastName ?? "", email: person.email ?? "", company: person.company ?? data.sponsor.company, jobTitle: person.jobTitle ?? "", dietaryRequirements: person.dietaryRequirements ?? "", status: "confirmed" } }, { onSuccess: showMutation.bind(null, "Attendee confirmed."), onError: () => setNotice("Attendee could not be updated.") })}>Confirm</Button>}</div></div>)}</div> : <EmptyBlock title="No team members assigned" detail="Assign an available pass by adding the attendee’s details."/>}
      </Panel></div>
      <div className="hras-col-5"><Panel title="Request extra passes" eyebrow="ORGANISER REVIEW">
        <form className="hras-form" onSubmit={requestExtra}><Field label="Pass type"><select required value={requestLabel} onChange={(e) => setRequestLabel(e.target.value)} data-testid="select-request-pass">{data.passEntitlements.map((item) => <option key={item.passLabel} value={item.passLabel}>{item.passLabel}</option>)}</select></Field>
          <Field label="Quantity"><input type="number" min="1" max="100" required value={requestQuantity} onChange={(e) => setRequestQuantity(e.target.value)} data-testid="input-request-quantity"/></Field>
          <Field label="Reason"><textarea minLength={5} required value={requestReason} onChange={(e) => setRequestReason(e.target.value)} data-testid="input-request-reason"/></Field><Button type="submit" testId="button-request-passes" disabled={requestPasses.isPending}>Submit request</Button></form>
        <div className="hras-divider"/>{data.passRequests.length ? <div className="hras-list">{data.passRequests.map((request) => <div className="hras-list-row" key={request.id} data-testid={`request-${request.id}`}><div><div className="hras-row-title">{request.quantity} × {request.passLabel}</div><div className="hras-subtext">{request.reason}{request.decisionNote ? ` · ${request.decisionNote}` : ""}</div></div><Status>{request.status}</Status></div>)}</div> : <EmptyBlock title="No pass requests" detail="Your requests and organiser decisions will appear here."/>}
      </Panel></div>
      <div className="hras-col-6"><Panel title="Sponsor contacts" eyebrow="CONTACT DETAILS">
        <form className="hras-form" onSubmit={saveContacts}>{contactList.map((contact, index) => <div className="hras-contact-row" key={`${contact.role}-${index}`}>
          <select aria-label={`Contact role ${index + 1}`} value={contact.role} onChange={(e) => setContactList((list) => list.map((c, i) => i === index ? { ...c, role: e.target.value as typeof c.role } : c))} data-testid={`select-contact-role-${index}`}><option value="primary">Primary</option><option value="onsite">On-site</option><option value="billing">Billing</option><option value="other">Other</option></select>
          <input aria-label="Contact name" required value={contact.name} onChange={(e) => setContactList((list) => list.map((c, i) => i === index ? { ...c, name: e.target.value } : c))} data-testid={`input-contact-name-${index}`}/>
          <input aria-label="Contact email" required type="email" value={contact.email} onChange={(e) => setContactList((list) => list.map((c, i) => i === index ? { ...c, email: e.target.value } : c))} data-testid={`input-contact-email-${index}`}/>
          <input aria-label="Contact phone" value={contact.phone} onChange={(e) => setContactList((list) => list.map((c, i) => i === index ? { ...c, phone: e.target.value } : c))} placeholder="Phone" data-testid={`input-contact-phone-${index}`}/>
          <input aria-label="Contact job title" value={contact.jobTitle} onChange={(e) => setContactList((list) => list.map((c, i) => i === index ? { ...c, jobTitle: e.target.value } : c))} placeholder="Job title" data-testid={`input-contact-title-${index}`}/>
          <Button quiet className="small" testId={`button-remove-contact-${index}`} onClick={() => setContactList((list) => list.filter((_, i) => i !== index))}><Trash2 size={13}/>Remove</Button>
        </div>)}<div className="hras-button-row"><Button quiet testId="button-add-contact" disabled={contactList.length >= 10} onClick={() => setContactList((list) => [...list, { role: "other", name: "", email: "", phone: "", jobTitle: "" }])}><Plus size={14}/>Add contact</Button><Button type="submit" testId="button-save-contacts" disabled={updateContacts.isPending}>Save contacts</Button></div></form>
      </Panel></div>
      <div className="hras-col-6"><Panel title="Separate sessions" eyebrow="SESSION ENTITLEMENTS">
        <form className="hras-form" onSubmit={saveSession}><Field label="Session entitlement"><select required value={sessionEntitlement} onChange={(e) => { const item = addressableSessions.find((session) => String(session.entitlementId) === e.target.value); setSessionEntitlement(item ? String(item.entitlementId) : ""); setSessionType(item?.sessionType ?? ""); }} data-testid="select-session-entitlement"><option value="">Choose available session</option>{addressableSessions.map((item) => <option key={item.sessionType} value={item.entitlementId}>{item.sessionType} · {item.available} left</option>)}</select></Field>{!addressableSessions.length && data.sessionEntitlements.some((item) => item.available > 0) && <Notice kind="warning">Session entitlements are configured, but their assignment identifiers are not present in the workspace response. A session cannot be created safely until that identifier is provided.</Notice>}
          <Field label="Session title"><input required value={sessionTitle} onChange={(e) => setSessionTitle(e.target.value)} data-testid="input-session-title"/></Field><div className="hras-form-row"><Field label="Session type"><input required value={sessionType} onChange={(e) => setSessionType(e.target.value)} data-testid="input-session-type"/></Field><Field label="Format"><input value={sessionFormat} onChange={(e) => setSessionFormat(e.target.value)} data-testid="input-session-format"/></Field></div><Field label="Description"><textarea value={sessionDescription} onChange={(e) => setSessionDescription(e.target.value)} data-testid="input-session-description"/></Field><Button type="submit" testId="button-create-session" disabled={createSession.isPending || !addressableSessions.length}>Save session draft</Button></form>
        <div className="hras-divider"/>{data.sessions.length ? <div className="hras-list">{data.sessions.map((session) => <div className="hras-list-row" key={session.id} data-testid={`session-${session.id}`}><div><div className="hras-row-title">{session.title}</div><div className="hras-subtext">{session.sessionType} · {session.format || "Format not set"} · {session.presenters.length} presenters</div>{session.reviewNote && <div className="hras-subtext">Review: {session.reviewNote}</div>}</div><div className="hras-button-row"><Status>{session.status}</Status>{session.status !== "submitted" && session.status !== "approved" && <Button quiet className="small" testId={`button-submit-session-${session.id}`} onClick={() => submitSession(session)}>Submit for review</Button>}</div></div>)}</div> : <EmptyBlock title="No sessions drafted" detail="Session places are separate from your attendee passes."/>}
        {data.sessions.length > 0 && <form className="hras-presenter-form" onSubmit={addPresenterToSession}><select aria-label="Session for presenter" required value={presenterSessionId} onChange={(e) => setPresenterSessionId(e.target.value)} data-testid="select-presenter-session"><option value="">Choose session</option>{data.sessions.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select><input required aria-label="Presenter name" value={presenterName} onChange={(e) => setPresenterName(e.target.value)} placeholder="Presenter name" data-testid="input-presenter-name"/><input type="email" aria-label="Presenter email" value={presenterEmail} onChange={(e) => setPresenterEmail(e.target.value)} placeholder="Presenter email" data-testid="input-presenter-email"/><Button type="submit" className="small" testId="button-add-presenter" disabled={addPresenter.isPending}>Add presenter</Button></form>}
      </Panel></div>
      <div className="hras-col-6"><Panel title="Private files" eyebrow="SUBMIT FOR REVIEW">
        <form className="hras-form" onSubmit={upload}><div className="hras-form-row"><Field label="File category"><select name="asset-category" data-testid="select-asset-category"><option value="logo">Logo</option><option value="slides">Slides</option><option value="handout">Handout</option><option value="other">Other</option></select></Field><Field label="Choose file"><input name="asset-file" type="file" required data-testid="input-private-asset-file"/></Field></div><Button type="submit" testId="button-upload-asset" disabled={uploadAsset.isPending}><FileUp size={14}/>{uploadAsset.isPending ? "Uploading…" : "Upload private file"}</Button></form>
        {assets.isLoading ? <LoadingBlock label="Loading private files"/> : assets.isError ? <ErrorBlock message="Private files could not be loaded." retry={() => void assets.refetch()}/> : assets.data?.length ? <div className="hras-list">{assets.data.map((asset) => <div className="hras-list-row" key={asset.id} data-testid={`asset-${asset.id}`}><div><div className="hras-row-title">{asset.filename}</div><div className="hras-subtext">{asset.category} · {(asset.sizeBytes / 1024).toFixed(0)} KB · v{asset.version}</div>{asset.reviewNote && <div className="hras-subtext">Review note: {asset.reviewNote}</div>}</div><Status>{asset.status}</Status></div>)}</div> : <EmptyBlock title="No files uploaded" detail="Private files are visible only to your sponsor team and authorised HRAS reviewers."/>}
      </Panel></div>
      <div className="hras-col-6"><Panel title="Logistics tasks" eyebrow="SUMMIT PREPARATION">
        {data.tasks.length ? <div className="hras-list">{data.tasks.map((task) => <div className="hras-list-row" key={task.id} data-testid={`task-${task.id}`}><div><div className="hras-row-title">{task.label}</div><div className="hras-subtext">{task.dueAt ? `Due ${new Date(task.dueAt).toLocaleDateString("en-GB")}` : "No deadline set"}</div></div><div className="hras-button-row"><Status>{task.status}</Status>{task.status !== "complete" && <Button quiet className="small" testId={`button-acknowledge-task-${task.id}`} onClick={() => acknowledgeTask.mutate({ taskId: task.id, data: { status: task.status === "not_started" ? "in_progress" : "complete" } }, { onSuccess: showMutation.bind(null, "Task updated."), onError: () => setNotice("Task could not be updated.") })}>{task.status === "not_started" ? "Start" : "Mark complete"}</Button>}</div></div>)}</div> : <EmptyBlock title="No logistics tasks" detail="Organiser tasks and deadlines will show here when assigned."/>}
        <div className="hras-divider"/><form className="hras-form" onSubmit={createRepInvite}><div className="hras-kicker">INVITE A REPRESENTATIVE</div><div className="hras-form-row"><Field label="Name"><input required value={inviteName} onChange={(e) => setInviteName(e.target.value)} data-testid="input-rep-name"/></Field><Field label="Email"><input required type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} data-testid="input-rep-email"/></Field></div><Field label="Scanner credit"><input type="number" min="1" max="10000" value={inviteCredit} onChange={(e) => setInviteCredit(e.target.value)} data-testid="input-rep-credit"/></Field><Button type="submit" testId="button-invite-rep" disabled={invite.isPending}>Create one-time invitation</Button></form>
        {inviteLink && <div className="hras-invite-copy"><code>{inviteLink}</code><Button quiet testId="button-copy-rep-invite" onClick={copyInvite}><Copy size={14}/>Copy link</Button></div>}
      </Panel></div>
    </div>
  </SponsorShell>;
}
