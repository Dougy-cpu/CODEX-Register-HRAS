export const summitLinkedIn = "https://www.linkedin.com/showcase/hr-analytics-summmit/";
export const hubLinkedIn = "https://www.linkedin.com/company/people-strategy-hub";

// Add the organiser-confirmed HRAS event URL under its four-digit edition.
const eventsByYear = {};

export function registrationEventLink(orderReference, eventDate) {
  const referenceYear = /^HRAS(\d{2})-/i.exec(orderReference ?? "")?.[1];
  const year = referenceYear ? "20" + referenceYear : /\b(20\d{2})\b/.exec(eventDate ?? "")?.[1];
  return year ? eventsByYear[year] : undefined;
}
