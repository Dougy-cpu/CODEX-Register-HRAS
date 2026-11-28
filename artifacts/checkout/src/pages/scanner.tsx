import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { BrowserMultiFormatReader, IScannerControls } from "@zxing/browser";
import { openDB, DBSchema } from "idb";
import { useAddSponsorLeadNote, getGetScannerBootstrapQueryKey, getListSponsorLeadsQueryKey, useEndSponsorSession, useGetScannerBootstrap, useListSponsorLeads, useSyncScannerEvents } from "@workspace/api-client-react";
import type { ScannerSyncBody, SponsorLead } from "@workspace/api-client-react";
import { SponsorShell } from "@/components/sponsor/SponsorShell";
import { Button, EmptyBlock, ErrorBlock, Field, LoadingBlock, Notice, Panel } from "@/components/sponsor/Ui";

type QueueRecord = ScannerSyncBody["scans"][number] | ScannerSyncBody["notes"][number];
interface ScannerDb extends DBSchema {
  queue: { key: string; value: QueueRecord };
}
const openQueue = () => openDB<ScannerDb>("hras-scanner-offline-v1", 1, {
  upgrade(db) { if (!db.objectStoreNames.contains("queue")) db.createObjectStore("queue", { keyPath: "id" }); },
});

export default function ScannerPage() {
  const client = useQueryClient();
  const bootstrap = useGetScannerBootstrap({ query: { queryKey: getGetScannerBootstrapQueryKey(), refetchInterval: 30000 } });
  const leads = useListSponsorLeads({ query: { queryKey: getListSponsorLeadsQueryKey() } });
  const sync = useSyncScannerEvents();
  const addLeadNote = useAddSponsorLeadNote();
  const endSession = useEndSponsorSession();
  const [, setLocation] = useLocation();
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const syncingRef = useRef(false);
  const syncMutateRef = useRef(sync.mutate);
  syncMutateRef.current = sync.mutate;
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [manualCode, setManualCode] = useState("");
  const [noteCode, setNoteCode] = useState("");
  const [noteText, setNoteText] = useState("");
  const [pendingCount, setPendingCount] = useState(0);
  const [message, setMessage] = useState("");
  const [lastScan, setLastScan] = useState<{ code: string; rehearsal: boolean } | null>(null);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [leadNote, setLeadNote] = useState("");
  const [selectedLead, setSelectedLead] = useState<number | null>(null);
  const [syncError, setSyncError] = useState("");
  const recentCodes = useRef(new Map<string, number>());
  const readQueue = useCallback(async () => {
    const db = await openQueue();
    const items = await db.getAll("queue");
    setPendingCount(items.length);
    return items;
  }, []);
  useEffect(() => { void readQueue(); }, [readQueue]);
  useEffect(() => {
    const refreshLeads = () => { setIsOnline(true); void client.invalidateQueries({ queryKey: getListSponsorLeadsQueryKey() }); };
    const offline = () => setIsOnline(false);
    window.addEventListener("online", refreshLeads);
    window.addEventListener("offline", offline);
    return () => { window.removeEventListener("online", refreshLeads); window.removeEventListener("offline", offline); };
  }, [client]);
  const queueScan = useCallback(async (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    const now = Date.now();
    const last = recentCodes.current.get(clean) ?? 0;
    if (now - last < 3500) return;
    recentCodes.current.set(clean, now);
    if (clean === bootstrap.data?.practiceBadgeCode) {
      setLastScan({ code: clean, rehearsal: true });
      setMessage("Isolated practice badge scanned. No attendee record was created.");
      return;
    }
    if ((bootstrap.data?.creditsRemaining ?? 0) < 1) {
      setMessage("No scanner credits remain. Contact your coordinator before scanning more badges.");
      return;
    }
    const record = { id: crypto.randomUUID(), badgeCode: clean, occurredAt: new Date().toISOString() };
    const db = await openQueue();
    await db.put("queue", record);
    await readQueue();
    setLastScan({ code: clean, rehearsal: false });
    setMessage(navigator.onLine ? "Badge saved to your device queue." : "Offline: badge saved on this device and will sync when connected.");
    setManualCode("");
  }, [bootstrap.data?.practiceBadgeCode, readQueue]);
  const stopCamera = useCallback(() => {
    controlsRef.current?.stop();
    controlsRef.current = null;
    setCameraActive(false);
  }, []);
  const startCamera = async () => {
    setCameraError("");
    try {
      const reader = new BrowserMultiFormatReader();
      const controls = await reader.decodeFromVideoDevice(undefined, videoRef.current!, (result) => {
        if (result) void queueScan(result.getText());
      });
      controlsRef.current = controls;
      setCameraActive(true);
    } catch {
      setCameraError("Camera access is unavailable. Check browser permissions or enter a badge code manually.");
    }
  };
  useEffect(() => () => controlsRef.current?.stop(), []);
  const syncQueue = useCallback(async () => {
    if (syncingRef.current || !navigator.onLine || !bootstrap.data) return;
    const items = await readQueue();
    if (!items.length) return;
    syncingRef.current = true;
    setSyncError("");
    const scans = items.filter((item): item is ScannerSyncBody["scans"][number] => "badgeCode" in item && !("note" in item)).slice(0, 100);
    const notes = items.filter((item): item is ScannerSyncBody["notes"][number] => "note" in item).slice(0, Math.max(0, 100 - scans.length));
    if (!scans.length && !notes.length) { syncingRef.current = false; return; }
    syncMutateRef.current({ data: { scans, notes } }, {
      onSuccess: async (result) => {
        const finished = new Set([...result.acceptedIds, ...result.duplicateIds, ...result.rejected.map((item) => item.id)]);
        const db = await openQueue();
        const tx = db.transaction("queue", "readwrite");
        for (const id of finished) await tx.store.delete(id);
        await tx.done;
        await readQueue();
        setMessage(result.rehearsalOnly ? "Sync completed in rehearsal-only mode. No production leads were changed." : `${result.acceptedIds.length} new · ${result.duplicateIds.length} repeated · ${result.rejected.length} needs attention.`);
        if (result.rejected.length) setSyncError(`${result.rejected.length} queued item${result.rejected.length === 1 ? "" : "s"} could not be accepted. Review your badge codes and notes.`);
        void client.invalidateQueries({ queryKey: getGetScannerBootstrapQueryKey() });
        void client.invalidateQueries({ queryKey: getListSponsorLeadsQueryKey() });
        syncingRef.current = false;
      },
      onError: () => { setSyncError("Sync did not complete. Your offline queue is still saved on this device."); syncingRef.current = false; },
    });
  }, [bootstrap.data, client, readQueue]);
  useEffect(() => {
    const online = () => { void syncQueue(); };
    window.addEventListener("online", online);
    const timer = window.setInterval(() => { if (navigator.onLine) void syncQueue(); }, 30000);
    return () => { window.removeEventListener("online", online); window.clearInterval(timer); };
  }, [syncQueue]);
  const addOfflineNote = async (event: FormEvent) => {
    event.preventDefault();
    if (noteCode.trim().length < 8 || !noteText.trim()) return;
    const db = await openQueue();
    await db.put("queue", { id: crypto.randomUUID(), badgeCode: noteCode.trim(), note: noteText.trim(), occurredAt: new Date().toISOString() });
    await readQueue();
    setNoteCode(""); setNoteText("");
    setMessage(isOnline ? "Follow-up note added to the sync queue." : "Offline: note saved on this device.");
  };
  const saveLeadNote = (event: FormEvent) => {
    event.preventDefault();
    if (selectedLead === null || !leadNote.trim()) return;
    addLeadNote.mutate({ leadId: selectedLead, data: { id: crypto.randomUUID(), note: leadNote.trim() } }, {
      onSuccess: () => { setLeadNote(""); setMessage("Lead follow-up note saved."); void client.invalidateQueries({ queryKey: getListSponsorLeadsQueryKey() }); },
      onError: () => setMessage(navigator.onLine ? "Lead note could not be saved." : "You are offline. Add a badge-code note above to queue it for sync."),
    });
  };
  const signOut = async () => {
    if (pendingCount && !window.confirm("There are unsynced badge events on this device. Signing out will remove this local queue. Continue?")) return;
    if (pendingCount) {
      const db = await openQueue();
      await db.clear("queue");
      setPendingCount(0);
    }
    endSession.mutate(undefined, { onSuccess: () => setLocation("/"), onError: () => setSyncError("Sign out failed. Your session is still active.") });
  };
  if (bootstrap.isLoading) return <SponsorShell title="Lead scanner" onSignOut={signOut} signingOut={endSession.isPending}><LoadingBlock label="Preparing scanner"/></SponsorShell>;
  if (bootstrap.isError || !bootstrap.data) return <SponsorShell title="Lead scanner" onSignOut={signOut} signingOut={endSession.isPending}><ErrorBlock message="Scanner setup could not be loaded." retry={() => void bootstrap.refetch()}/></SponsorShell>;
  const data = bootstrap.data;
  const leadRows: SponsorLead[] = leads.data ?? [];
  return <SponsorShell title="Lead scanner" eyebrow="HRAS 2026 · Representative scanning" onSignOut={signOut} signingOut={endSession.isPending}>
    {!isOnline && <Notice kind="warning">You are offline. New scans and badge-code notes are kept in this device’s private queue.</Notice>}
    {message && <Notice kind="success">{message}</Notice>}
    {syncError && <Notice kind="error">{syncError}</Notice>}
    {cameraError && <Notice kind="error">{cameraError}</Notice>}
    <div className="hras-metrics">
      <div className="hras-metric"><span>Scanner credits remaining</span><strong>{data.creditsRemaining}</strong></div>
      <div className="hras-metric"><span>Pending on this device</span><strong data-testid="pending-scan-count">{pendingCount}</strong></div>
      <div className="hras-metric"><span>Lead visibility</span><strong className="hras-metric-word">{data.teamSharingEnabled ? "Team permitted" : "Personal"}</strong></div>
      <div className="hras-metric"><span>Connection</span><strong className="hras-metric-word"><i className={`hras-connection-dot ${isOnline ? "online" : "offline"}`}/>{isOnline ? "Online" : "Offline"}</strong></div>
    </div>
    <div className="hras-grid">
      <div className="hras-col-7"><Panel title="Scan a badge" eyebrow="REPRESENTATIVE CAMERA">
        <div className="hras-scanner-frame">{!cameraActive && <div className="hras-scan-box"><div className="hras-kicker">CAMERA SCANNING</div><p>Point the camera at an attendee badge. Scans remain attributed to your representative account.</p><Button testId="button-start-camera" onClick={startCamera}>Start camera</Button></div>}<video ref={videoRef} className="hras-video" style={{ display: cameraActive ? "block" : "none" }} muted playsInline data-testid="scanner-camera"/></div>
        {cameraActive && <Button quiet testId="button-stop-camera" onClick={stopCamera}>Stop camera</Button>}
        <form className="hras-manual-scan" onSubmit={(e) => { e.preventDefault(); void queueScan(manualCode); }}><Field label="Enter badge code manually"><input value={manualCode} onChange={(e) => setManualCode(e.target.value)} autoComplete="off" data-testid="input-manual-badge-code"/></Field><Button type="submit" testId="button-save-manual-scan" disabled={!manualCode.trim()}>Record scan</Button></form>
        {lastScan && <div className={`hras-scan-result ${lastScan.rehearsal ? "practice" : ""}`} data-testid="last-scan-result"><span>{lastScan.rehearsal ? "Practice scan · isolated" : "Scan recorded"}</span><code>{lastScan.code}</code></div>}
        <div className="hras-divider"/><div className="hras-practice"><span className="hras-kicker">ISOLATED PRACTICE BADGE</span><code data-testid="practice-badge-code">{data.practiceBadgeCode}</code><small>Practice scans never create attendee records.</small></div>
      </Panel></div>
      <div className="hras-col-5"><Panel title="Offline sync" eyebrow="RETRY SAFE QUEUE">
        <p className="hras-subtext">Sync sends queued badge scans and notes. Repeated sync is safe; accepted and duplicate events are reconciled by the server.</p>
        <div className="hras-button-row"><Button testId="button-sync-queue" onClick={() => void syncQueue()} disabled={sync.isPending || !pendingCount || !isOnline}>{sync.isPending ? "Syncing…" : "Sync now"}</Button><span className="hras-subtext">{pendingCount} pending item{pendingCount === 1 ? "" : "s"}</span></div>
        <div className="hras-divider"/>
        <form className="hras-form" onSubmit={addOfflineNote}><div className="hras-kicker">QUEUE A BADGE NOTE</div><Field label="Badge code"><input required minLength={8} value={noteCode} onChange={(e) => setNoteCode(e.target.value)} data-testid="input-note-badge-code"/></Field><Field label="Follow-up note"><textarea required value={noteText} onChange={(e) => setNoteText(e.target.value)} data-testid="input-offline-note"/></Field><Button type="submit" testId="button-queue-note">Save note to queue</Button></form>
      </Panel></div>
      <div className="hras-col-12"><Panel title="Attendees to follow up" eyebrow={data.teamSharingEnabled ? "PERSONAL & PERMITTED TEAM LEADS" : "YOUR PERSONAL LEADS"} action={<Button quiet className="small" testId="button-refresh-leads" onClick={() => void leads.refetch()}>Refresh</Button>}>
        {leads.isLoading ? <LoadingBlock label="Loading permitted leads"/> : leads.isError ? <ErrorBlock message="Lead list could not be loaded." retry={() => void leads.refetch()}/> : !leadRows.length ? <EmptyBlock title="No leads yet" detail="Scanned attendees will appear here after their badge events sync."/> :
          <div className="hras-lead-grid">{leadRows.map((lead) => <LeadCard key={lead.id} lead={lead} onChoose={() => setSelectedLead(lead.id)} selected={selectedLead === lead.id}/>)}</div>}
        {selectedLead !== null && <form className="hras-lead-note" onSubmit={saveLeadNote}><Field label="Follow-up note for selected attendee"><textarea required value={leadNote} onChange={(e) => setLeadNote(e.target.value)} data-testid="input-lead-followup-note"/></Field><Button type="submit" testId="button-save-lead-note" disabled={addLeadNote.isPending}>Save to lead</Button></form>}
      </Panel></div>
    </div>
  </SponsorShell>;
}

function LeadCard({ lead, onChoose, selected }: { lead: SponsorLead; onChoose: () => void; selected: boolean }) {
  return <article className={`hras-lead-card ${selected ? "selected" : ""}`} data-testid={`lead-card-${lead.id}`}><div className="hras-lead-card-head"><div><strong>{lead.name}</strong><span>{lead.jobTitle}{lead.jobTitle && lead.company ? " · " : ""}{lead.company}</span></div><span className="hras-lead-count">{lead.scanCount} scans</span></div><div className="hras-lead-meta"><span>First scan · {lead.firstScannedBy}</span><span>{new Date(lead.lastScannedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</span></div>{lead.notes.length > 0 && <div className="hras-lead-notes">{lead.notes.slice(-2).map((note) => <p key={note.id}><b>{note.authorName}</b> · {note.note}</p>)}</div>}<Button quiet className="small" testId={`button-select-lead-${lead.id}`} onClick={onChoose}>{selected ? "Selected" : "Add follow-up"}</Button></article>;
}
