import {
  hubLinkedIn,
  registrationEventLink,
  summitLinkedIn,
} from "../../../../lib/registration-community.mjs";

export function namedRegistrationRecipient(
  recipient: string,
  attendees: ReadonlyArray<{ workEmail: string; isTbc: boolean | null }>,
) {
  const address = recipient.trim().toLowerCase();
  return Boolean(
    address &&
    attendees.some(
      (attendee) => !attendee.isTbc && attendee.workEmail.trim().toLowerCase() === address,
    ),
  );
}

export function registrationCommunity(
  purpose: string,
  orderReference?: string | null,
  eventDate?: string | null,
) {
  if (purpose !== "welcome" && purpose !== "confirmation") return "";
  const link = (url: string, text: string) =>
    `<a href="${url}" style="color:#a73324;font-weight:bold;text-decoration:underline;">${text}</a>`;
  const event = registrationEventLink(orderReference, eventDate);
  const meet = event
    ? `${link(event, "Meet speakers and fellow attendees")} in the LinkedIn event. `
    : "";
  const programme = `${link(summitLinkedIn, "Follow HR Analytics Summit")} for new speakers and programme announcements. `;
  const hub = `${link(hubLinkedIn, "Follow People Strategy Hub")} for local meet-ups, other HR events and new talks from the Content Hub.`;
  const heading =
    purpose === "welcome" ? "Keep up with the programme" : "Stay connected on LinkedIn";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid #eaded9;padding:20px 24px;font-family:Arial,Helvetica,sans-serif;"><h2 style="margin:0 0 7px;color:#251b18;font-size:17px;">${heading}</h2><p style="margin:0;color:#49413e;font-size:14px;line-height:1.55;">${purpose === "welcome" ? programme + meet : meet + programme}${hub}</p></td></tr></table>`;
}
