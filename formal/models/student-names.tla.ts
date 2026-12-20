// A class whose professor has stopped asking for names holds none, however many students are
// starting as they stop. A student starting reads whether the class asks for a name, then
// inserts it with their sitting; the professor's change turns names off, then clears those kept.
// Both read committed, so neither sees what the other hasn't committed yet.
//
// Not here: the daily deletion, which only ever clears a name.
//
// @models api/src/classroom/student.ts student
// @models api/src/classroom/professor.ts professor
// @control LOCKS_THE_CLASS=false breaks noNameOutlivesTheSwitch
// @control CLEARS_AFTER_TURNING_OFF=false breaks noNameOutlivesTheSwitch
/** A student starting reads the class's row `for share`, which waits for a change to it, and makes one wait. */
const LOCKS_THE_CLASS = true;
/** The class's row is changed first, then the names are cleared, in one transaction. */
const CLEARS_AFTER_TURNING_OFF = true;

type N = 0 | 1;
/** `asked` and `inserted` are inside the transaction; `named` and `nameless` are committed. */
type Student = "none" | "asked" | "inserted" | "named" | "nameless";
let students: Student[] = ["none", "none"];
/** The class's row as committed. */
let names = true;
/** The professor's transaction: how many of its two statements have run. */
let professor: "none" | "one" | "two" | "off" = "none";

const set = (n: N, next: Student) => {
  students = students.map((student, i) => (i === n ? next : student));
};
/** Whether a student's transaction holds the class's row. */
const shared = () =>
  LOCKS_THE_CLASS && students.some((student) => student === "asked" || student === "inserted");
/** Whether the professor's does: from its update of the row until it commits. */
const changing = () => professor === "two" || (CLEARS_AFTER_TURNING_OFF && professor === "one");

export function starts(n: N): void {
  if (students[n] !== "none" || (LOCKS_THE_CLASS && changing())) return;
  set(n, names ? "asked" : "nameless");
}
export function inserts(n: N): void {
  if (students[n] === "asked") set(n, "inserted");
}
export function hasStarted(n: N): void {
  if (students[n] === "inserted") set(n, "named");
}

/** The statement that clears the names committed so far. The other, which changes the class, shows once committed. */
const clears = () => {
  students = students.map((student) => (student === "named" ? "nameless" : student));
};
export function turnsOff(): void {
  if (professor !== "none" || !names) return;
  if (CLEARS_AFTER_TURNING_OFF && shared()) return;
  if (!CLEARS_AFTER_TURNING_OFF) clears();
  professor = "one";
}
export function runsTheOther(): void {
  if (professor !== "one") return;
  if (!CLEARS_AFTER_TURNING_OFF && shared()) return;
  if (CLEARS_AFTER_TURNING_OFF) clears();
  professor = "two";
}
export function hasTurnedOff(): void {
  if (professor !== "two") return;
  professor = "off";
  names = false;
}
export function asksAgain(): void {
  if (professor !== "off") return;
  professor = "none";
  names = true;
}

export function noNameOutlivesTheSwitch(): boolean {
  return professor !== "off" || !students.includes("named");
}
