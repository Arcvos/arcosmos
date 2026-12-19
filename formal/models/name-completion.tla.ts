// In a search box, Enter picks a name only if the reader chose it, by an arrow key or by
// moving the pointer, since they last typed. Otherwise it submits the text.
// @models frontend/src/components/apps/NameCompletion.tsx useCompletions setActive onMouseMove
// @control TYPING_CLEARS_THE_CHOICE=false breaks enterPicksOnlyANameChosenSinceTyping
// @control CHOSEN_WHEN_THE_POINTER_ENTERS=true breaks enterPicksOnlyANameChosenSinceTyping
//
// The last text's list stays open until the next one's comes, and kept its choice; and a list
// that opened under a resting pointer chose the name beneath it.
//
// Not held: that the name picked is from the list for the text typed. A reader who types on
// and goes down the old list before the new one comes picks what they see.
const TYPING_CLEARS_THE_CHOICE = true; // onChange: setActive(-1)
const CHOSEN_WHEN_THE_POINTER_ENTERS = false; // onMouseEnter; onMouseMove needs a real move

type Text = "bet" | "betx" | "betxy";

let typed: Text = "bet";
let listFor: Text | null = null;
let active = -1;
/** What was typed when the reader last chose a name; null if they haven't. */
let chosenWhile: Text | null = null;
let pointerRests = false;
let picked: { typed: Text; chosenWhile: Text | null } | null = null;

export function pointerComesToRestUnderTheBox(): void {
  if (picked === null && listFor === null) pointerRests = true;
}
/** useCompletions(): the answer for what's typed now. An older one is dropped as stale. */
export function listArrives(): void {
  if (picked !== null || listFor === typed) return;
  listFor = typed;
  active = -1;
  chosenWhile = null;
  if (pointerRests && CHOSEN_WHEN_THE_POINTER_ENTERS) active = 0;
}
/** An arrow key, or the pointer moving over a name. */
export function readerChooses(): void {
  if (picked !== null || listFor === null || active >= 0) return;
  active = 0;
  chosenWhile = typed;
}
export function types(): void {
  if (picked !== null || typed === "betxy") return;
  if (TYPING_CLEARS_THE_CHOICE) {
    active = -1;
    chosenWhile = null;
  }
  typed = typed === "bet" ? "betx" : "betxy";
}
export function enter(): void {
  if (picked === null && listFor !== null && active >= 0) picked = { typed, chosenWhile };
}

export function enterPicksOnlyANameChosenSinceTyping(): boolean {
  return picked === null || picked.chosenWhile === picked.typed;
}
