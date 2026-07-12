// The daily ask — one small question a day that turns "I love them" into one
// concrete act. Picked deterministically from the date so both partners (and
// every device) see the same question on the same day, no server involved.

export const PROMPTS = [
  "What do they need from you today that they won't ask for?",
  "What's one thing you said you'd do that you haven't yet?",
  "What would make their evening a little softer tonight?",
  "What's something small they always do for you — what's your version of it?",
  "What have they been carrying alone this week?",
  "What's one way you can give them your full attention today?",
  "What did they mention wanting, weeks ago, that you could quietly remember today?",
  "What's a worry of theirs you could take off their plate today?",
  "When did they last hear you say what they mean to you — out loud?",
  "What's one thing you'd want done for you today? Do it for them instead.",
  "What part of their day do you usually miss? Show up for it today.",
  "What's something you owe an apology for — even a small one?",
  "What would delight them today for no reason at all?",
  "What's one promise you can make today small enough to be certain of?",
  "What do they love that you've been too busy to join lately?",
  "What's the kindest thing you could do in the first five minutes of seeing them?",
  "What's been hard for them lately that you haven't asked about twice?",
  "What could you take care of today so they never even see it?",
  "What made you fall for them? Tell them tonight.",
  "What's one way to make tomorrow morning easier for them?",
  "Where have you been half-listening? Give that your whole ear today.",
  "What's a tiny tradition you two have let slip? Bring it back today.",
];

// FNV-1a over the day key — stable everywhere, no Math.random.
export function promptForDay(dateKey) {
  let h = 0x811c9dc5;
  for (let i = 0; i < dateKey.length; i++) {
    h ^= dateKey.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return PROMPTS[(h >>> 0) % PROMPTS.length];
}
