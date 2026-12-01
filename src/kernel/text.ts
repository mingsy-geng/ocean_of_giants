// Text helpers every layer uses (the sim's log lines, the panels' sentences).

/** A sentence's first letter in lower case ("Waiting on weather" → "waiting on weather"), to run on after a comma. */
export const lower = (s: string | undefined): string => (s ? s[0].toLowerCase() + s.slice(1) : '');
