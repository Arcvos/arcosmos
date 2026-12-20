// An activity done for a class. A lab on its own keeps a student's answers in their browser
// and sends nothing. Opened through a professor's link (/a/<code>), the same activity also
// sends each answer to the class's results, under the sitting the link's page started: the
// student's name, where the class asks for one, went with that and no answer carries it. The
// page running the activity says which assignment it is here, and useAnswers does the rest, so
// no instrument knows whether it runs for a class.
import { createContext, useContext } from "react";
import type { Outcome } from "./engine";

/**
 * What sending an answer came to: it's `saved`; it may work if tried again (`retry`); or it
 * never will (`stopped`), since the professor closed or deleted the assignment.
 */
export type SaveResult = "saved" | "retry" | "stopped";

/** The assignment an activity is being done for. */
export interface AssignedRun {
  /** The link's code, which names its saved answers apart from the activity's own. */
  code: string;
  save: (sitting: string, step: string, outcome: Outcome) => Promise<SaveResult>;
}

const Assignment = createContext<AssignedRun | null>(null);

export const AssignmentProvider = Assignment.Provider;

/** The assignment the activity is being done for, or null. */
export const useAssignment = () => useContext(Assignment);
