import type { ApprovalChartId } from "@/lib/approval-charts/tabs";
import type { ChartStep } from "@/lib/workflow-control/chart";

/**
 * How every approval in Phoenix goes, one route for each kind of request or requester, in the words the chart shows.
 *
 * EACH ROUTE WAS READ FROM THE CODE THAT DECIDES IT (25 Dec 2026), and `source` names that file. When a route changes
 * there, change it here in the same PR: nothing derives one from the other, because most routes depend on the live
 * reporting line and no single table holds them. Workflow Control's own map (`workflow-control/definitions.ts`) was
 * wrong or missing for most of these, so it is never the source.
 *
 * In `outcomes` the first one carries on to the next step and every other one leaves the path.
 *
 * 🔴 NEVER ON A SCREEN A MEDICAL REP OPENS IN PHOENIX CRM: the reps' Plan, List and Visits, or their own coaching record.
 */

export type ApprovalRoute = {
  id: string;
  /** What the route is for, on its button. */
  label: string;
  /** Short rules the chart cannot draw: what happens after a return, who may answer in whose place. */
  notes: readonly string[];
  steps: readonly ChartStep[];
};

export type ApprovalChart = {
  routes: readonly ApprovalRoute[];
  /** The code each route was read from. */
  source: readonly string[];
  title: string;
};

const HR = "HR Manager";
const PHOENIX = "Phoenix, by itself";
const APPROVE_RETURN_REFUSE = ["Approved", "Returned to edit", "Refused"] as const;

const step = (name: string, actor: string, outcomes: readonly string[]): ChartStep => ({ actor, name, outcomes });

/** On the marketing and direct-order charts, which every approver reads: that it can be held, never why. */
const HELD_NOTE = "The administrator can hold a request. Nobody answers it until it is released, and it goes on from the step it stood at.";

const LEAVE_NOTES = [
  "A returned request starts again from the first step when its dates change. When they do not, it goes back to the step that returned it.",
  "HR can refuse or return at any step, and approves only after every manager has.",
  "When a manager has not answered for 2 days, HR can answer in that manager's place.",
  "Compensatory leave: HR accepts its evidence first.",
] as const;

const vacation: ApprovalChart = {
  routes: [
    {
      id: "rep",
      label: "Medical Representative",
      notes: LEAVE_NOTES,
      steps: [
        step("Send the request", "Medical Representative", ["Sent"]),
        step("First approval", "District Manager", APPROVE_RETURN_REFUSE),
        step("Second approval", "Regional Sales Manager, where there is one", APPROVE_RETURN_REFUSE),
        step("Third approval", "National Sales Manager", APPROVE_RETURN_REFUSE),
        step("Final approval", HR, APPROVE_RETURN_REFUSE),
      ],
    },
    {
      id: "district_manager",
      label: "District Manager",
      notes: LEAVE_NOTES,
      steps: [
        step("Send the request", "District Manager", ["Sent"]),
        step("First approval", "Regional Sales Manager, where there is one", APPROVE_RETURN_REFUSE),
        step("Second approval", "National Sales Manager", APPROVE_RETURN_REFUSE),
        step("Final approval", HR, APPROVE_RETURN_REFUSE),
      ],
    },
    {
      id: "everyone_else",
      label: "Everyone else",
      notes: LEAVE_NOTES,
      steps: [
        step("Send the request", "The employee", ["Sent"]),
        step("First approval", "Direct manager", APPROVE_RETURN_REFUSE),
        step("Second approval", "The manager above, where there is one", APPROVE_RETURN_REFUSE),
        step("Final approval", HR, APPROVE_RETURN_REFUSE),
      ],
    },
    {
      id: "hr_team",
      label: "HR team",
      notes: ["The HR team reports to the HR Manager, so one approval is the first and the last, for every kind of leave."],
      steps: [step("Send the request", "A member of the HR team", ["Sent"]), step("Only approval", HR, APPROVE_RETURN_REFUSE)],
    },
    {
      id: "sick",
      label: "Sick leave",
      notes: [
        "Nobody waits for anybody: every manager and HR can answer in any order, and one refusal ends it.",
        "HR accepts the medical evidence before approving.",
        "Nobody answers a sick request in a manager's place.",
      ],
      steps: [
        step("Send the request with its evidence", "The employee", ["Sent"]),
        step("Everyone answers at the same time", "The same managers as other leave, and the HR Manager", [
          "Approved by all",
          "Returned to edit",
          "Refused by any one",
        ]),
      ],
    },
  ],
  source: ["src/lib/vacation/approval-flow.ts", "src/lib/vacation/service.ts"],
  title: "How a vacation is approved",
};

const excuses: ApprovalChart = {
  routes: [
    {
      id: "excuse",
      label: "Excuse",
      notes: [
        "For head office, National Sales Managers, Product, Training and Marketing. Two a month at most.",
        "A returned excuse is edited and goes back to the same manager.",
        "There is no HR step.",
      ],
      steps: [step("Send the excuse", "The employee", ["Sent"]), step("Only approval", "Direct manager", APPROVE_RETURN_REFUSE)],
    },
  ],
  source: ["src/lib/excuses/service.ts"],
  title: "How an excuse is approved",
};

const EXPENSE_NOTES = [
  "Managers get a copy. They do not approve.",
  "A reduced amount or a refusal always carries its reason. There is no return: a refused claim can still be approved in full later.",
  "An approved claim can still be refused until it is in a payroll.",
] as const;

const EXPENSE_END = [
  step("Check the photos and the field work", PHOENIX, ["Complete", "Held until complete"]),
  step("Pay", "The next payroll", ["Paid"]),
] as const;

const expenses: ApprovalChart = {
  routes: [
    {
      id: "employee",
      label: "Most employees",
      notes: EXPENSE_NOTES,
      steps: [
        step("Send the claim", "The employee", ["Sent"]),
        step("Check the claim", PHOENIX, ["Checked"]),
        step("Only approval", HR, ["Approved in full or reduced", "Refused"]),
        ...EXPENSE_END,
      ],
    },
    {
      id: "district_manager",
      label: "District Manager",
      notes: EXPENSE_NOTES,
      steps: [
        step("Send the claim", "District Manager", ["Sent"]),
        step("Price the trip", PHOENIX, ["Priced"]),
        step("Only approval", HR, ["Approved in full or reduced", "Refused"]),
        ...EXPENSE_END,
      ],
    },
    {
      id: "nsm",
      label: "National Sales Manager",
      notes: ["Accepted as soon as it is sent, and never held."],
      steps: [
        step("Send the claim", "National Sales Manager", ["Sent"]),
        step("Accept the claim", PHOENIX, ["Accepted"]),
        step("Pay", "The next payroll", ["Paid"]),
      ],
    },
  ],
  source: ["src/lib/outstation/service.ts", "src/lib/outstation/expense-gate.ts", "src/lib/outstation/approvals/decided-change.ts"],
  title: "How an expense is approved",
};

const DISPUTE_NOTES = [
  "The person who confirms gives information. The decision is the HR Manager's, and it can be taken before that answer.",
  "When the month is already paid, the money comes back in the next open payroll.",
  "After the decision the employee can ask for another look. A decided case never disappears.",
] as const;

const DISPUTE_START = [
  step("Explain the day", "The employee", ["Sent"]),
  step("Confirm it, when a name is given", "Direct manager, the manager above, or the Training Manager", ["Answered"]),
] as const;

const WEEKLY_DISPUTE = {
  id: "weekly",
  label: "Weekly attendance day",
  notes: [
    "Nobody decides a dispute about their own pay.",
    "A refused dispute is taken from what the employee chose, or from salary when the balance no longer covers it.",
  ],
  steps: [
    step("Dispute the day with a reason", "The employee", ["Sent"]),
    step("Decide", "HR Manager, or a reviewer named in the settings", ["Accepted, nothing taken", "Refused, the day is taken"]),
  ],
} as const satisfies ApprovalRoute;

const disputes: ApprovalChart = {
  routes: [
    {
      id: "calendar",
      label: "Calendar day",
      notes: ["Visits that were not logged are decided one by one, and the day is accepted when one of them is approved.", ...DISPUTE_NOTES],
      steps: [...DISPUTE_START, step("Decide", HR, ["Accepted", "Refused"])],
    },
    {
      id: "month_end",
      label: "Month-end deduction",
      notes: DISPUTE_NOTES,
      steps: [...DISPUTE_START, step("Decide", HR, ["Deduction cancelled", "Reduced", "Refused, it stands"])],
    },
    {
      id: "daily",
      label: "Daily deduction",
      notes: DISPUTE_NOTES,
      steps: [...DISPUTE_START, step("Decide", HR, ["Deduction withdrawn", "Refused, it stands"])],
    },
    WEEKLY_DISPUTE,
  ],
  source: ["src/lib/dispute-center/participants.ts", "src/lib/dispute-center/daily.ts", "src/lib/dispute-center/deduction.ts", "src/lib/private-calendar/disputes.ts"],
  title: "How a dispute is decided",
};

const attendanceReview: ApprovalChart = {
  routes: [
    {
      id: "week",
      label: "Flagged day",
      notes: [
        "Only the HR Manager releases days.",
        "No answer in time: the day is taken from salary. Leave days do not count in the time to answer.",
        "The time to answer is a setting, 2 working days today.",
      ],
      steps: [
        step("List the flagged days", PHOENIX, ["Listed"]),
        step("Release the days", HR, ["Released to the employee", "Not released"]),
        step("Choose salary or annual balance", "The employee", ["Taken from that choice", "Disputed"]),
      ],
    },
    WEEKLY_DISPUTE,
  ],
  source: ["src/lib/attendance/digest-service.ts"],
  title: "How a flagged attendance day is settled",
};

const attendanceExceptions: ApprovalChart = {
  routes: [
    {
      id: "exception",
      label: "Attendance exception",
      notes: ["HR can also file it for the employee.", "Sending the same day again opens it again, even after a decision."],
      steps: [
        step("Send a reason for the day", "The employee", ["Sent"]),
        step("Only approval", HR, ["Approved, the day is not an absence", "Refused"]),
      ],
    },
  ],
  source: ["src/lib/attendance/exceptions.ts"],
  title: "How an attendance exception is approved",
};

const hrReports: ApprovalChart = {
  routes: [
    {
      id: "report",
      label: "Daily and weekly report",
      notes: [
        "A submitted report can no longer be changed by HR Operations.",
        "A report with nothing flagged closes by itself.",
        "One person's day is approved once, across all the reports.",
      ],
      steps: [
        step("Answer every flagged row", "HR Operations Specialist", ["Submitted"]),
        step("Decide each row", HR, ["Approved with its days", "Refused"]),
        step("Carry the approved office days", "Weekly attendance review", ["Carried on"]),
      ],
    },
  ],
  source: ["src/lib/hr-ops-reports/review.ts", "src/lib/hr-ops-reports/decide.ts"],
  title: "How a report's flagged days are approved",
};

const MONTH_END_DEDUCTION: ApprovalRoute = {
  id: "month_end",
  label: "Month end",
  notes: ["Only the HR Manager decides. The CEO and HR Operations read.", "The employee can dispute it, before or after payroll."],
  steps: [
    step("Raise the deduction", "Phoenix, or the HR Manager by hand", ["Waiting for a decision"]),
    step("Decide", HR, ["Approved for payroll", "No action", "Needs follow-up"]),
    step("Charge", "That month's payroll", ["Deducted"]),
  ],
};

const DAILY_DEDUCTION: ApprovalRoute = {
  id: "daily",
  label: "Daily",
  notes: [
    "Lines are released one by one, by employee or together, and the employee is told.",
    "This feeds no salary by itself: payroll takes its figures from the month-end Deductions screen.",
  ],
  steps: [
    step("Work out the days", HR, ["Ready"]),
    step("Release a line", HR, ["Released to the employee", "Withdrawn"]),
    step("Read it", "The employee", ["Stands", "Disputed"]),
  ],
};

const MONTHLY_RUN: ApprovalRoute = {
  id: "run",
  label: "Monthly run",
  notes: [
    "The CEO, the Financial Advisor and the Finance Manager are told after each part and at publishing. They approve nothing.",
    "It can be cancelled at any time before it is published.",
  ],
  steps: [
    step("Confirm every Part 1 step", HR, ["All confirmed"]),
    step("Confirm Part 1", HR, ["Part 1 confirmed", "Cancelled"]),
    step("Confirm every Part 2 step", HR, ["All confirmed", "Part 1 opened again"]),
    step("Confirm Part 2", HR, ["Ready to publish", "Cancelled"]),
    step("Publish to payslips", HR, ["Published", "Part 2 opened again"]),
  ],
};

const OLD_BATCH: ApprovalRoute = {
  id: "batch",
  label: "Uploaded sheet",
  notes: ["A rejected sheet carries its reason and opens for adjustments again.", "The Finance Manager reads and decides nothing."],
  steps: [
    step("Upload the salary sheet", HR, ["Uploaded"]),
    step("Pay Part 1", HR, ["Part 1 paid"]),
    step("Enter the adjustments", HR, ["Part 2 ready"]),
    step("Review", HR, ["Approved", "Sent back to adjustments"]),
    step("Lock", HR, ["Locked"]),
  ],
};

const PAYROLL_SOURCE = ["src/lib/automated-payroll/run-transitions.ts", "src/lib/payroll/workflow.ts"] as const;

const probation: ApprovalChart = {
  routes: [
    {
      id: "probation",
      label: "Probation",
      notes: ["The managers' feedback is advice.", "A decision taken before the case is complete also carries its reason."],
      steps: [
        step("Give feedback and scores", "The managers of the employee", ["Recorded"]),
        step("Decide, with a comment", "CEO, HR Manager, or the National Sales Manager of the line", ["Passed", "Employment ended"]),
      ],
    },
  ],
  source: ["src/lib/probation/intelligence/decision.ts"],
  title: "How a probation is decided",
};

const CONTRACT_RENEWAL: ApprovalRoute = {
  id: "contract",
  label: "Contract renewal",
  notes: ["The managers' recommendation is advice.", "Not renewed carries a reason, ends the employment and opens the vacancy. The CEO reads."],
  steps: [
    step("Remind", "Phoenix, 75, 60, 30 and 15 days before", ["Reminded"]),
    step("Recommend", "The managers above the employee", ["Recommended"]),
    step("Decide", HR, ["Renewed", "Not renewed"]),
  ],
};

const RESIGNATION: ApprovalRoute = {
  id: "resignation",
  label: "Resignation",
  notes: ["The employee does not file it in Phoenix: HR records the letter.", "Refusing or cancelling gives the person the job back."],
  steps: [
    step("Record the resignation", "HR Operations or the HR Manager", ["Submitted"]),
    step("Decide", HR, ["Approved", "Refused"]),
    step("Complete the exit", HR, ["Completed, the seat is free", "Cancelled"]),
  ],
};

const offers: ApprovalChart = {
  routes: [
    {
      id: "offer",
      label: "Job offer",
      notes: ["An offer the HR Manager writes goes straight out.", "Changing a sent offer repeats the approval.", "A decline is recorded by hand."],
      steps: [
        step("Write the offer and send it for approval", "Talent Acquisition", ["Waiting for approval"]),
        step("Only approval", HR, ["Sent to the candidate", "Back to draft with a note"]),
        step("Fill the joining form", "The candidate", ["Accepted", "Declined", "Withdrawn"]),
      ],
    },
  ],
  source: ["src/lib/offers/approval-rules.ts"],
  title: "How a job offer is approved",
};

const INTERVIEW = ["Pass", "Backup", "Rejected"] as const;

const hiringSteps = (pedia: boolean): ChartStep[] => [
  step("Screen the CV", "HR", INTERVIEW),
  step("1st interview", "HR", INTERVIEW),
  step("2nd interview", "District Manager", INTERVIEW),
  ...(pedia ? [step("Regional interview", "Regional Sales Manager", INTERVIEW)] : []),
  step("3rd interview", HR, INTERVIEW),
  step("Final interview", "National Sales Manager", INTERVIEW),
  step("Recommend", "National Sales Manager", ["Recommended"]),
  step("Final decision", HR, INTERVIEW),
  step("Offer", "Talent Acquisition, then the HR Manager", ["Offer sent"]),
];

const HIRING_NOTES = [
  "The HR Manager and the National Sales Manager can hold one joint final interview, which replaces the 3rd and the final.",
  "A missed interview decides nothing: a new time is booked.",
  "HR can record any step, and can decide without the District Manager's feedback.",
] as const;

const hiring: ApprovalChart = {
  routes: [
    { id: "pedia", label: "Pedia line", notes: HIRING_NOTES, steps: hiringSteps(true) },
    { id: "other_lines", label: "Other lines", notes: HIRING_NOTES, steps: hiringSteps(false) },
  ],
  source: ["src/lib/recruitment/mr-hiring/vocabulary.ts", "src/lib/recruitment/mr-hiring/stage.ts"],
  title: "How a Medical Representative is hired",
};

const MARKETING_NOTES = [
  "A return or a refusal always carries its reason.",
  "A corrected request goes back to the step that returned it. It starts from the first step when the cost, the customer or the targets changed.",
  "Nobody approves their own request: that step is skipped.",
  "The Finance Manager carries it out and cannot return or refuse it. The invoice is due within 7 days.",
  HELD_NOTE,
] as const;

const marketingSteps = (reviewer: string): ChartStep[] => [
  step("Send the request", "The requester", ["Sent"]),
  step("Manager approval", "Each manager above, up to the National Sales Manager", APPROVE_RETURN_REFUSE),
  step("SFE validation", "SFE Manager", ["Validated", "Returned to edit", "Refused"]),
  step("Marketing review", reviewer, APPROVE_RETURN_REFUSE),
  step("CEO approval", "CEO", APPROVE_RETURN_REFUSE),
  step("Carry it out", "Finance Manager", ["Active"]),
];

const marketing: ApprovalChart = {
  routes: [
    { id: "pedia", label: "Pedia line", notes: MARKETING_NOTES, steps: marketingSteps("Group Product Manager") },
    { id: "other_lines", label: "Other lines", notes: MARKETING_NOTES, steps: marketingSteps("Marketing Manager") },
  ],
  source: ["src/lib/marketing-requests/service.ts", "marketing_workflow_steps and marketing_review_routing on production"],
  title: "How a marketing request is approved",
};

const marketAwareness: ApprovalChart = {
  routes: [
    {
      id: "activity",
      label: "Awareness activity",
      notes: [
        "A return or a hold always carries a comment. A hold is released by whoever placed it, or by the CEO.",
        "A corrected activity goes to every approver of the group again.",
        "The CEO can change the amount.",
        "Finance marks it paid. That is not an approval.",
      ],
      steps: [
        step("Send the activity", "Product, Group Product or Marketing Manager", ["Sent"]),
        step("Group approval, all at the same time", "Marketing Manager and the National Sales Manager of every line in it", [
          "Approved by all",
          "Returned to edit",
          "On hold",
          "Refused",
        ]),
        step("Final approval", "CEO", APPROVE_RETURN_REFUSE),
        step("Carry it out and close it", "The requester", ["Closed"]),
      ],
    },
  ],
  source: ["src/lib/market-awareness/approvers.ts", "src/lib/market-awareness/workflow.ts"],
  title: "How an awareness activity is approved",
};

const DIRECT_ORDER_NOTES = [
  "A corrected order goes back to the step that returned it. A refusal is final.",
  "An order over a bonus or discount limit is flagged, not stopped.",
  "A pharmacy that paid nothing on a product gets no second order of it. One that paid in part or pays late needs the CEO in person.",
  "Taking an approved order back goes through the same steps.",
  HELD_NOTE,
] as const;

const ORDER = ["Approved", "Returned to correct", "Refused"] as const;

const directOrders: ApprovalChart = {
  routes: [
    {
      id: "field",
      label: "District or Regional Manager",
      notes: DIRECT_ORDER_NOTES,
      steps: [
        step("Send the order", "District or Regional Sales Manager", ["Sent"]),
        step("Validate the order and the pharmacy", "SFE Manager", ORDER),
        step("Manager approval", "Each manager above, in turn, below the CEO", ORDER),
        step("Final approval", "CEO", ["Approved, the sale is booked", "Returned to correct", "Refused"]),
      ],
    },
    {
      id: "office",
      label: "National Sales, Product or Group Product Manager",
      notes: DIRECT_ORDER_NOTES,
      steps: [
        step("Send the order", "National Sales, Product or Group Product Manager", ["Sent"]),
        step("Validate the order and the pharmacy", "SFE Manager", ORDER),
        step("Final approval", "CEO", ["Approved, the sale is booked", "Returned to correct", "Refused"]),
      ],
    },
    {
      id: "held",
      label: "Order on hold",
      notes: ["An order on hold closes by itself after 14 days."],
      steps: [
        step("Hold the order", "Phoenix, when a check does not pass", ["On hold"]),
        step("Look at the pharmacy", "System administrator", ["Released to the approvals", "Kept on hold", "Cancelled"]),
      ],
    },
  ],
  source: ["src/lib/direct-orders/approval-flow.ts", "src/lib/direct-orders/service.ts", "src/lib/direct-orders/hold-decision.ts"],
  title: "How a direct order is approved",
};

const PLAN = ["Approved", "Returned to edit"] as const;

const plans: ApprovalChart = {
  routes: [
    {
      id: "dm_under_rsm",
      label: "District Manager under a Regional Manager",
      notes: [
        "An approver returns the whole week or one day, with a note.",
        "When the National Sales Manager's seat is empty, the CEO answers.",
        "The same two steps answer a request to edit an approved week, to take a customer off the manager's own list, and a 2nd or 3rd single-visit day.",
      ],
      steps: [
        step("Send the week", "District Manager", ["Sent"]),
        step("First approval", "Regional Sales Manager", PLAN),
        step("Final approval", "National Sales Manager", PLAN),
      ],
    },
    {
      id: "dm",
      label: "District Manager",
      notes: ["For a District Manager who reports to the National Sales Manager.", "An approver returns the whole week or one day, with a note."],
      steps: [step("Send the week", "District Manager", ["Sent"]), step("Only approval", "National Sales Manager", PLAN)],
    },
    {
      id: "other_managers",
      label: "Other managers",
      notes: [
        "Regional and National Sales Managers, Product and Group Product Managers and the Training Manager.",
        "The CEO decides alone when that manager is the CEO.",
      ],
      steps: [
        step("Send the week", "The manager", ["Sent"]),
        step("First approval", "Direct manager", PLAN),
        step("Final approval", "CEO", PLAN),
        step("Record it for HR", PHOENIX, ["Recorded"]),
      ],
    },
  ],
  source: ["src/lib/phoenix-crm/manager-plan-rules.ts", "src/lib/phoenix-crm/server/manager-plans.ts"],
  title: "How a manager's plan is approved",
};

const REP = "Medical Representative";
const DM = "District Manager, or the nearest manager above";
const SFE = "SFE Manager";
const YES_NO = ["Approved", "Refused"] as const;

const crmRoutes: readonly ApprovalRoute[] = [
  {
    id: "week",
    label: "Weekly plan",
    notes: ["The manager returns the whole week or one day. The SFE Manager can return it too.", "When every manager's seat above is empty, the system administrator approves."],
    steps: [step("Send the week", REP, ["Sent"]), step("Only approval", DM, PLAN)],
  },
  {
    id: "edit",
    label: "Edit an approved week",
    notes: ["Two requests a week at most, and a refused one counts.", "A request nobody answers closes by itself."],
    steps: [
      step("Ask to edit the week", REP, ["Sent"]),
      step("First approval", DM, YES_NO),
      step("Final approval", SFE, ["Approved, the week opens again", "Refused"]),
    ],
  },
  {
    id: "off_plan",
    label: "Off-plan visit",
    notes: ["It starts with the SFE Manager when no manager's seat above is filled, or when that manager was on the visit."],
    steps: [
      step("Save the visit with its reason", REP, ["Sent"]),
      step("First approval", DM, YES_NO),
      step("Final approval", SFE, ["Approved, the visit counts", "Refused"]),
    ],
  },
  {
    id: "add",
    label: "Add a customer",
    notes: ["It waits while the customer's place is being checked.", "With no manager on the territory, the SFE Manager sets the class and the potential."],
    steps: [
      step("Ask to add the customer", REP, ["Sent"]),
      step("Set the class and the potential", DM, YES_NO),
      step("Final approval", SFE, ["Approved, on the list", "Asked for a comment", "Refused"]),
    ],
  },
  {
    id: "drop",
    label: "Drop or bring back a customer",
    notes: ["With no manager on the territory, it starts with the SFE Manager."],
    steps: [
      step("Ask, with the reason", REP, ["Sent"]),
      step("First approval", DM, YES_NO),
      step("Final approval", SFE, ["Approved", "Asked for a comment", "Refused"]),
    ],
  },
  {
    id: "class",
    label: "Change a class",
    notes: ["With no manager on the territory, the SFE Manager answers."],
    steps: [step("Ask to change the class", REP, ["Sent"]), step("Only approval", DM, YES_NO)],
  },
];

const placeChecks: ApprovalChart = {
  routes: [
    {
      id: "place",
      label: "Place or polyclinic",
      notes: [
        "Phoenix settles a place by itself when the map listing and the sign agree. What it cannot settle waits here.",
        "The SFE Manager's recommendation is advice, and a check with one waits on SFE recommendations.",
      ],
      steps: [
        step("Take the photo at the place", REP, ["Sent"]),
        step("Check the place and the sign", PHOENIX, ["Not sure", "Settled by itself"]),
        step("Recommend", SFE, ["Recommended or not"]),
        step("Decide", "System administrator", YES_NO),
      ],
    },
  ],
  source: ["src/lib/phoenix-crm/server/access.ts", "src/lib/phoenix-crm/server/validation-reviews/decisions.ts"],
  title: "How a place is approved",
};

const coaching: ApprovalChart = {
  routes: [
    {
      id: "district_manager",
      label: "Written by the District Manager",
      notes: ["These are acknowledgements: nobody refuses a report.", "For a planned day that did not happen the District Manager gives the reason, and nobody signs."],
      steps: [
        step("Write and share the report", "District Manager", ["Shared"]),
        step("Acknowledge", "The Medical Representative coached", ["Acknowledged"]),
        step("Acknowledge", "Training Manager", ["Acknowledged"]),
        step("Acknowledge", "The District Manager's own manager", ["Completed"]),
      ],
    },
    {
      id: "training_manager",
      label: "Written by the Training Manager",
      notes: ["The representative's acknowledgement also signs the Training Manager's step.", "These are acknowledgements: nobody refuses a report."],
      steps: [
        step("Write and share the report", "Training Manager", ["Shared"]),
        step("Acknowledge", "The Medical Representative coached", ["Acknowledged"]),
        step("Acknowledge", "The representative's District Manager", ["Completed"]),
      ],
    },
  ],
  source: ["src/lib/coaching/rep-development/coaching-chain.ts"],
  title: "How a field coaching report is signed",
};

const marketingFunctions: ApprovalChart = {
  routes: [
    {
      id: "month",
      label: "Monthly sheet",
      notes: ["The Product Manager can take the month back until it is reviewed.", "Nobody reviews their own month. The CEO reads."],
      steps: [
        step("Send the month", "Product Manager", ["Sent"]),
        step("Only review", "Group Product Manager, Marketing Manager or the system administrator", ["Reviewed and locked", "Opened again as a draft"]),
      ],
    },
  ],
  source: ["src/lib/marketing-functions/scope.ts", "src/lib/marketing-functions/service.ts"],
  title: "How a month of marketing functions is reviewed",
};

const onHold: ApprovalChart = {
  routes: [
    {
      id: "fake_location",
      label: "A fake location on its customer",
      notes: [
        "It holds a marketing request or a direct order in approval, never one already approved.",
        "Released: it goes on from the step it stood at, with every approval already given. A new fake location holds it again.",
        "Cancelled: the reason is read by the administrator alone. The person who raised it is told it is cancelled, never why.",
      ],
      steps: [
        step("Hold the request", "Phoenix, when a rep used a fake location on its customer", ["On hold"]),
        step("Only decision", "System administrator", ["Released to the approvals", "Cancelled"]),
      ],
    },
  ],
  source: ["src/lib/approvals/fake-location-holds.ts", "src/lib/approvals/fake-location-hold-decision.ts"],
  title: "How a request on hold is decided",
};

const hrFormPrints: ApprovalChart = {
  routes: [
    {
      id: "incomplete",
      label: "Required documents missing",
      notes: [
        "An employee whose required hiring documents are all in is printed with no approval.",
        "An approval opens all of that employee's papers to the person who asked. After a refusal it can be asked again.",
      ],
      steps: [
        step("Ask to print", "Talent Acquisition", ["Waiting"]),
        step("Only approval", HR, ["Approved, and the papers print", "Refused"]),
      ],
    },
  ],
  source: ["src/lib/hiring-pack/print-approval.ts", "src/lib/hiring-pack/print-approval-store.ts"],
  title: "How printing with documents missing is approved",
};

const earlyBird: ApprovalChart = {
  routes: [
    {
      id: "fortnight",
      label: "Early Bird of the fortnight",
      notes: ["No answer in 5 days: Phoenix confirms the name by itself.", "Rejecting a name carries a reason. When no name is left, the fortnight ends with no winner.", "Nobody decides on their own name."],
      steps: [
        step("Recommend the first name", PHOENIX, ["Recommended"]),
        step("Only approval", "District Manager, or the Regional or National Sales Manager above", ["Approved, the winner", "The next name comes up"]),
      ],
    },
  ],
  source: ["src/lib/early-birds/decisions.ts", "src/lib/early-birds/close.ts"],
  title: "How the Early Bird is approved",
};

const pharmacyLinks: ApprovalChart = {
  routes: [
    {
      id: "link",
      label: "Customer and pharmacy link",
      notes: ["A rejected link carries a reason, and no link is ever deleted.", "A pharmacy saved on its licence alone is approved after its licence is read against the shop sign.", "A wholesaler is not accepted."],
      steps: [
        step("Propose the link", "Marketing requests, or an import", ["Waiting"]),
        step("Only approval", "System administrator or CEO", ["Approved", "Refused"]),
      ],
    },
  ],
  source: ["src/lib/customer-pharmacy-mapping/actions.ts", "src/lib/customer-pharmacy-mapping/readiness.ts"],
  title: "How a customer and pharmacy link is approved",
};

export const APPROVAL_CHARTS: Readonly<Record<ApprovalChartId, ApprovalChart>> = {
  attendance_exceptions: attendanceExceptions,
  attendance_disputes: { ...disputes, routes: [WEEKLY_DISPUTE] },
  attendance_review: attendanceReview,
  coaching,
  contracts: { routes: [CONTRACT_RENEWAL], source: ["src/lib/contracts/service.ts"], title: "How a contract renewal is decided" },
  contracts_and_resignations: {
    routes: [CONTRACT_RENEWAL, RESIGNATION],
    source: ["src/lib/contracts/service.ts", "src/lib/resignations/service.ts"],
    title: "How contracts and resignations are decided",
  },
  crm: { routes: crmRoutes, source: ["src/lib/phoenix-crm/server/plans.ts", "src/lib/phoenix-crm/list-request-rules.ts", "src/lib/phoenix-crm/unplanned-rules.ts"], title: "How a CRM request is approved" },
  daily_deductions: {
    routes: [DAILY_DEDUCTION, MONTH_END_DEDUCTION],
    source: ["src/lib/daily-deductions/release.ts", "src/lib/deductions/permissions.ts"],
    title: "How a deduction is approved",
  },
  deductions: {
    routes: [MONTH_END_DEDUCTION, DAILY_DEDUCTION],
    source: ["src/lib/deductions/permissions.ts", "src/lib/daily-deductions/release.ts"],
    title: "How a deduction is approved",
  },
  direct_orders: directOrders,
  disputes,
  early_bird: earlyBird,
  excuses,
  expenses,
  hiring,
  hr_form_prints: hrFormPrints,
  hr_reports: hrReports,
  market_awareness: marketAwareness,
  marketing,
  marketing_functions: marketingFunctions,
  offers,
  on_hold: onHold,
  payroll: { routes: [MONTHLY_RUN], source: PAYROLL_SOURCE, title: "How the monthly payroll is confirmed" },
  payroll_batch: { routes: [OLD_BATCH, MONTHLY_RUN], source: PAYROLL_SOURCE, title: "How a payroll is confirmed" },
  pharmacy_links: pharmacyLinks,
  place_checks: placeChecks,
  plans,
  probation,
  resignations: { routes: [RESIGNATION], source: ["src/lib/resignations/service.ts"], title: "How a resignation is decided" },
  vacation,
  weekly_plans: { routes: crmRoutes.slice(0, 2), source: ["src/lib/phoenix-crm/server/plans.ts", "src/lib/phoenix-crm/server/plan-edits.ts"], title: "How a weekly plan is approved" },
};
