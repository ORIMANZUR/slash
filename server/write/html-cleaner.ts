/**
 * Cleans the AI's reply while it streams, so only HTML reaches the page. It removes:
 *   - code fences (```html … ```)
 *   - <think>…</think> blocks some models write before answering
 *   - any words before the first tag
 * A few characters at the end of each piece are held back when they could be the start of a
 * fence or a <think> tag that the next piece completes.
 */
const MARKERS = ['```', '<think>'];

export function createHtmlCleaner() {
  let pending = '';
  let htmlStarted = false;

  function takeClean(isLastPiece: boolean): string {
    pending = pending.replace(/<think>[\s\S]*?<\/think>/g, '');

    let end = pending.length;
    const openThink = pending.indexOf('<think>');
    if (openThink >= 0) end = openThink; // a think block that hasn't closed yet: hold it (dropped at the end)
    else if (!isLastPiece) end = endBeforePossibleMarker(pending);

    let ready = pending.slice(0, end).replace(/```[a-zA-Z]*\n?/g, '');
    pending = isLastPiece ? '' : pending.slice(end);

    if (!htmlStarted) {
      const firstTag = ready.indexOf('<');
      if (firstTag < 0) return '';
      ready = ready.slice(firstTag);
      htmlStarted = true;
    }
    return isLastPiece ? ready.replace(/\s+$/, '') : ready;
  }

  return {
    /** Add the next piece of the reply; returns the part that is safe to send now. */
    push(piece: string): string {
      pending += piece;
      return takeClean(false);
    },
    /** The reply is complete; returns whatever was held back. */
    flush(): string {
      return takeClean(true);
    },
  };
}

/** Where to stop sending: before a fence that may still be receiving its language, or a partial marker. */
function endBeforePossibleMarker(text: string): number {
  const openFence = text.match(/```[a-zA-Z]*$/);
  if (openFence) return openFence.index!;
  return text.length - longestPartialMarkerAtEnd(text);
}

/** How many characters at the end of `text` could be the beginning of a marker ("``", "<thi", …). */
function longestPartialMarkerAtEnd(text: string): number {
  let longest = 0;
  for (const marker of MARKERS) {
    for (let length = Math.min(marker.length - 1, text.length); length > longest; length--) {
      if (text.endsWith(marker.slice(0, length))) {
        longest = length;
        break;
      }
    }
  }
  return longest;
}
