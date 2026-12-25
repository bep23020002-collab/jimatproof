/** The claims on the buttons of /try. Each has a recorded AI answer (data/try-ai-recorded.json). The first is what the plug in the game promises. */
export const EXAMPLES = [
  { label: "A plug saves 30%", q: "The seller says the plug-in saver I fitted on 14 Dec cuts my electricity by 30%.", madeUp: true },
  { label: "A timer cut the bill", q: "My landlord says a timer I set on 5 Dec at 6 pm cut the bill by 40%.", madeUp: true },
  { label: "It's off from 9 to 5", q: "Nobody runs it during office hours, 9 to 5.", madeUp: false },
];

/** Where the game leads: /try, with the seller's promise already being checked. */
export const HELP_HER = `/try?claim=${encodeURIComponent(EXAMPLES[0].q)}`;
