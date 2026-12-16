interface Speech { readonly instructionId: string; readonly utterance: SpeechSynthesisUtterance }

/**
 * Speech for this page, oldest first. Only the first is handed to the browser, because
 * speechSynthesis.cancel() drops everything the page has queued there, not one alert's speech.
 */
let queue: readonly Speech[] = [];

/** Does nothing when the browser has no speech support. */
export function speak(instructionId: string, text: string): void {
  if (typeof window.speechSynthesis === "undefined") return;
  const utterance = new SpeechSynthesisUtterance(text);
  const finished = () => {
    if (queue[0]?.utterance !== utterance) return;
    queue = queue.slice(1);
    speakFirst();
  };
  utterance.addEventListener("end", finished);
  utterance.addEventListener("error", finished);
  queue = [...queue, { instructionId, utterance }];
  if (queue.length === 1) speakFirst();
}

/** Stops these instructions' speech and lets every other one be heard. */
export function stopSpeech(instructionIds: readonly string[]): void {
  const speaking = queue[0];
  queue = queue.filter(speech => !instructionIds.includes(speech.instructionId));
  if (queue[0] === speaking) return;
  window.speechSynthesis.cancel();
  speakFirst();
}

export function cancelSpeech(): void {
  queue = [];
  if (typeof window.speechSynthesis !== "undefined") window.speechSynthesis.cancel();
}

function speakFirst(): void {
  if (queue[0] !== undefined) window.speechSynthesis.speak(queue[0].utterance);
}
