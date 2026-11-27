/** One line per event, with the time and a topic: `14:02:11 [write] pricing for Dana in 840ms`. */
export function log(topic: string, message: string, details?: unknown) {
  const time = new Date().toISOString().slice(11, 19);
  const extra = details === undefined ? '' : ` ${JSON.stringify(details)}`;
  console.log(`${time} [${topic}] ${message}${extra}`);
}
