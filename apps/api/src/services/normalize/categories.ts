export interface CategoryDefault {
  category: string;
  minutes: number;
  keywords: RegExp;
}

export const CATEGORY_DEFAULTS: CategoryDefault[] = [
  { category: "cinema", minutes: 150, keywords: /\b(screening|cinema|movie|film|showtime|matinee)\b/i },
  { category: "concert", minutes: 150, keywords: /\b(concert|gig|show|live music|performance)\b/i },
  { category: "party", minutes: 180, keywords: /\b(party|mixer|social|celebration|reception)\b/i },
  { category: "conference", minutes: 480, keywords: /\b(conference|summit|symposium)\b/i },
  { category: "workshop", minutes: 180, keywords: /\b(workshop|hands-on|bootcamp)\b/i },
  { category: "meal", minutes: 90, keywords: /\b(dinner|lunch|brunch|breakfast|meal)\b/i },
  { category: "talk", minutes: 60, keywords: /\b(talk|lecture|seminar|panel|q&a|keynote)\b/i },
  { category: "meeting", minutes: 60, keywords: /\b(meeting|standup|sync|1:1|office hours)\b/i },
];

export const DEFAULT_DURATION_MINUTES = 60;

export function inferDurationMinutes(haystack: string): { minutes: number; category: string } {
  for (const c of CATEGORY_DEFAULTS) {
    if (c.keywords.test(haystack)) return { minutes: c.minutes, category: c.category };
  }
  return { minutes: DEFAULT_DURATION_MINUTES, category: "default" };
}
