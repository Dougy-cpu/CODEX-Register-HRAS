interface AttendeeDisplaySource {
  firstName?: string | null;
  lastName?: string | null;
  workEmail?: string | null;
  isTbc?: boolean;
}

export function getAttendeeDisplay(attendee: AttendeeDisplaySource, index: number) {
  const firstName = (attendee.firstName ?? "").trim();
  const lastName = (attendee.lastName ?? "").trim();
  const fullName = [firstName, lastName].filter(Boolean).join(" ");
  const fallbackName = attendee.isTbc ? `Attendee ${index + 1} (TBC)` : `Attendee ${index + 1}`;
  if (attendee.isTbc) {
    return { initials: String(index + 1), name: fallbackName, email: "Details to be confirmed" };
  }
  const initials = `${firstName.charAt(0)}${lastName.charAt(0)}`;

  return {
    initials: initials || String(index + 1),
    name: fullName || fallbackName,
    email: (attendee.workEmail ?? "").trim() || "Email not provided",
  };
}
