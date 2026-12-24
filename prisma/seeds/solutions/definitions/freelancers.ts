import { DisplayType } from "@/features/widget/widget-display.schema";

import { agentConnections, agentEdited, agentsPage, type AgentsPageText, type AgentAppName } from "../agent-native";
import { address, day, defineSolution, type FileSpec, type RecordSpec, phoneNumber } from "../define-solution";
import { inboxThreads, type InboxThreadPlan, type InboxThreadText } from "../inbox-threads";
import { es } from "./locales/freelancers.es";
import { pt } from "./locales/freelancers.pt";
import { pl } from "./locales/freelancers.pl";
import { nl } from "./locales/freelancers.nl";

/**
 * Freelancers: Max works alone as a UX and product designer for a handful of B2B clients, most of them over several
 * years. Inquiries carry an estimated value from the first message to the decision; won work becomes a project with
 * a day rate, a number of days and a calculated fee, and each client adds up its project fees. Billing stays in the
 * tools Max already uses, and next actions are plain date fields that nobody is reminded of automatically.
 */

const ORGANIZATIONS = ["tidewater", "brightpath", "corvid", "meadow", "quill", "fernhill", "atlas", "juniper"] as const;
type OrganizationKey = (typeof ORGANIZATIONS)[number];
const CONTACTS = [
  "priya",
  "marcus",
  "rachel",
  "tom",
  "dan",
  "chris",
  "laura",
  "kevin",
  "nina",
  "sam",
  "jenna",
  "alex",
] as const;
type ContactKey = (typeof CONTACTS)[number];
const DEALS = [
  "tidewaterDashboard",
  "tidewaterDesignSystem",
  "brightpathOnboarding",
  "brightpathMobile",
  "corvidDispatch",
  "meadowClaims",
  "meadowPortal",
  "quillOnboarding",
  "fernhillTariff",
  "atlasRider",
  "juniperRefresh",
] as const;
type DealKey = (typeof DEALS)[number];
const PROJECTS = [
  "tidewaterAudit",
  "brightpathOnboardingFlow",
  "corvidDispatchDesign",
  "juniperCheckout",
  "meadowAccessibility",
  "brightpathQuiz",
] as const;
type ProjectKey = (typeof PROJECTS)[number];
const TASKS = [
  "walkthroughPrep",
  "scopeOptions",
  "kickoffAgenda",
  "followUpLaura",
  "replySam",
  "reviewQuillScreens",
  "testimonial",
  "corvidCheckIn",
] as const;
type TaskKey = (typeof TASKS)[number];
type InboxKey =
  | "jennaReturn"
  | "kevinAccessibility"
  | "ninaCall"
  | "tomScope"
  | "alexNumbers"
  | "danJobList"
  | "lauraReferral"
  | "chrisShiftView"
  | "marcusDatePickers"
  | "rachelKickoff"
  | "priyaTestimonial";

const en = {
  countryCode: "us",
  company: "Linwood Product Design",
  website: "https://linwood-design.example",
  phones: { mobile: { templates: ["+1 202 555 01##"], start: 20 } },
  selfTitle: "Freelance UX and product designer",
  lists: {
    organization: ["Client", "Clients", "Companies I work for or talk to about work."],
    contact: ["Contact", "Contacts", "The people I work with at my clients."],
    deal: ["Inquiry", "Inquiries", "Possible projects, from the first message to the client's decision."],
    project: ["Project", "Projects", "Work I agreed to do, with day rate, days and the calculated fee."],
    task: ["Task", "Tasks", "Things I promised to do, with a due date."],
  },
  fields: {
    dealValue: "Estimated value",
    weightedValue: "Weighted value",
    relationship: "Working relationship",
    clientSince: "Client since",
    nextAction: "Next action",
    nextActionDate: "Next action date",
    totalFees: "Total project fees",
    address: "Address",
    brief: "Brief",
    files: "Files",
    website: "Website",
    jobTitle: "Job title",
    workType: "Type of work",
    source: "Source",
    decisionDate: "Decision date",
    projectStatus: "Status",
    dayRate: "Day rate",
    days: "Days",
    fee: "Fee",
    start: "Start",
    deadline: "Deadline",
    dueDate: "Due date",
  },
  options: {
    relationship: { ongoing: "Ongoing", occasional: "Occasional", new: "New" },
    workType: {
      research: "User research",
      productDesign: "Product design",
      designSystem: "Design system",
      review: "UX review",
    },
    source: { repeat: "Existing client", referral: "Referral", website: "Website", network: "Network" },
    projectStatus: {
      planned: "Planned",
      inProgress: "In progress",
      waiting: "Waiting for feedback",
      done: "Done",
      billed: "Billed",
    },
  },
  stages: {
    inquiry: "Inquiry",
    firstCall: "First call",
    proposal: "Proposal sent",
    won: "Won",
    lost: "Lost",
  },
  organizations: {
    tidewater: ["Tidewater Analytics", "Boston", "tidewater-analytics.example", "Proposal walkthrough with Priya"],
    brightpath: [
      "Brightpath Learning",
      "Austin",
      "brightpath-learning.example",
      "Kick-off workshop for the onboarding flow",
    ],
    corvid: ["Corvid Fleet Software", "Chicago", "corvid-fleet.example", "Show Dan the first dispatcher screens"],
    meadow: [
      "Meadowlark Insurance",
      "Hartford",
      "meadowlark-insurance.example",
      "Follow up on the claims form proposal",
    ],
    quill: ["Quill & Ledger", "Seattle", "quill-ledger.example", "Scope call with Nina"],
    fernhill: ["Fernhill Energy", "Portland", "fernhill-energy.example", "Reply to Sam's inquiry"],
    atlas: ["Atlas Mobility", "Denver", "atlas-mobility.example", ""],
    juniper: ["Juniper Trails", "San Diego", "juniper-trails.example", "Ask Alex for current usage numbers"],
  } satisfies Record<OrganizationKey, readonly [string, string, string, string]>,
  addresses: {
    tidewater: ["60 Seaport Blvd", "02210", "MA", 42.34817, -71.04142],
    brightpath: ["500 W 2nd St", "78701", "TX", 30.27045, -97.74212],
    corvid: ["1000 W Fulton Market", "60607", "IL", 41.87561, -87.66417],
    meadow: ["280 Trumbull St", "06103", "CT", 41.76712, -72.67521],
    quill: ["101 S Jackson St", "98104", "WA", 47.60129, -122.32763],
    fernhill: ["1300 NW Northrup St", "97209", "OR", 45.53071, -122.68459],
    atlas: ["1550 Wewatta St", "80202", "CO", 39.75192, -104.99918],
    juniper: ["600 W Broadway", "92101", "CA", 32.71925, -117.16302],
  } satisfies Record<OrganizationKey, readonly [string, string, string, number, number]>,
  contacts: {
    priya: ["Priya", "Raman", "Head of Product"],
    marcus: ["Marcus", "Webb", "Engineering lead"],
    rachel: ["Rachel", "Moreno", "Design director"],
    tom: ["Tom", "Gallagher", "Product manager"],
    dan: ["Dan", "Okafor", "CTO"],
    chris: ["Chris", "Lindqvist", "Product manager"],
    laura: ["Laura", "Bishop", "Head of Digital"],
    kevin: ["Kevin", "Shaw", "Product owner"],
    nina: ["Nina", "Castillo", "Co-founder"],
    sam: ["Sam", "Whitaker", "Marketing manager"],
    jenna: ["Jenna", "Park", "Product lead"],
    alex: ["Alex", "Duncan", "Owner"],
  } satisfies Record<ContactKey, readonly [string, string, string]>,
  deals: {
    tidewaterDashboard: ["Tidewater – analytics dashboard redesign, phase 2", "Walk Priya through the proposal"],
    tidewaterDesignSystem: ["Tidewater – design system audit", "Project started"],
    brightpathOnboarding: ["Brightpath – teacher onboarding flow", "Project started"],
    brightpathMobile: ["Brightpath – mobile app usability review", "Send Tom two scope options"],
    corvidDispatch: ["Corvid – dispatcher dashboard design", "Project started"],
    meadowClaims: ["Meadowlark – claims form redesign", "Follow up with Laura on the proposal"],
    meadowPortal: ["Meadowlark – broker portal redesign", "Lost to an in-house team"],
    quillOnboarding: ["Quill & Ledger – app onboarding prototype", "Scope call with Nina"],
    fernhillTariff: ["Fernhill Energy – tariff comparison page", "Reply to Sam with possible start dates"],
    atlasRider: ["Atlas Mobility – rider app redesign", "Lost on budget"],
    juniperRefresh: ["Juniper Trails – trip planner refresh", "Ask Alex for current usage numbers"],
  } satisfies Record<DealKey, readonly [string, string]>,
  projects: {
    tidewaterAudit: "Tidewater – design system audit",
    brightpathOnboardingFlow: "Brightpath – teacher onboarding flow",
    corvidDispatchDesign: "Corvid – dispatcher dashboard design",
    juniperCheckout: "Juniper Trails – checkout UX audit",
    meadowAccessibility: "Meadowlark – accessibility review of the customer area",
    brightpathQuiz: "Brightpath – quiz builder for teachers",
  } satisfies Record<ProjectKey, string>,
  tasks: {
    walkthroughPrep: "Prepare the phase 2 proposal walkthrough for Priya",
    scopeOptions: "Write two scope options for the mobile review",
    kickoffAgenda: "Draft the kick-off workshop agenda",
    followUpLaura: "Follow up with Laura about the claims form proposal",
    replySam: "Reply to Sam's inquiry with possible start dates",
    reviewQuillScreens: "Review Quill & Ledger's current onboarding screens",
    testimonial: "Ask Priya for a short testimonial",
    corvidCheckIn: "Quarterly check-in call with Dan",
  } satisfies Record<TaskKey, string>,
  views: {
    clients: "Client list",
    inquiries: "Inquiries board",
    projects: "Projects",
    nextActions: "Next actions",
    openTasks: "Open tasks",
    calendar: "Project calendar",
  },
  widgets: {
    openQuotes: "Open proposals",
    running: "Fees of running projects",
    fees: "Project fees in the last 12 months",
    overdueTasks: "Overdue tasks",
    byStage: "Inquiry value by stage",
    byStatus: "Projects by status",
    byClient: "Project fees by client",
    feesByMonth: "Project fees by start month",
    nextActions: "Next actions this fortnight",
    tasksMonth: "Open tasks this month",
  },
  files: {
    fernhillBrief: {
      name: "Fernhill brief.pdf",
      lines: [
        "# Fernhill Energy – brief: tariff comparison page",
        "From Sam Whitaker, Marketing manager.",
        "## The problem",
        "Many visitors leave our tariff comparison page on the second step, where they enter their annual usage.",
        "| Step | Visitors | Continue |",
        "| 1. Postcode | 10,000 | 74% |",
        "| 2. Annual usage | 7,400 | 38% |",
        "| 3. Choose a tariff | 2,800 | 61% |",
        "## What we ask for",
        "An outside view with a few user interviews, then a redesign of the tariff comparison that our developers can build.",
        "## Timing and budget",
        "Start within the next two months; budget around $6,000.",
      ],
    },
    juniperBrief: {
      name: "Trip planner brief.docx",
      lines: [
        "# Juniper Trails – trip planner refresh",
        "## Goal",
        "Fewer abandoned trip plans on mobile; the planner was last redesigned four years ago.",
        "## Ask",
        "A short UX review with concrete fixes, similar to the checkout audit, which used the same tariff comparison style of before-and-after tables.",
        "## Budget",
        "About $3,500.",
      ],
    },
    tidewaterProposal: {
      name: "Phase 2 proposal.pdf",
      lines: [
        "# Tidewater Analytics – dashboard redesign, phase 2",
        "Prepared for Priya Raman and Marcus Webb.",
        "## Scope",
        "| Part | Days | Fee |",
        "| Research: five customer interviews | 5 | $4,500 |",
        "| Design of the new dashboard | 10 | $9,500 |",
        "| Total | 15 | $14,000 |",
        "With three interviews instead of five, research takes 3 days ($2,700).",
      ],
    },
    tidewaterFindings: {
      name: "Usability test findings.md",
      lines: [
        "# Usability test findings – design system audit",
        "## What worked",
        "Buttons and form fields are consistent across the product.",
        "## What did not",
        "Three different date pickers; tables use four spacing scales.",
        "## Next",
        "Merge the date pickers first; the report tables follow the tariff comparison layout we tested.",
      ],
    },
    corvidFeedback: {
      name: "First screens – feedback.md",
      lines: [
        "# First dispatcher screens – feedback",
        "## Dan",
        "The map view is the right default; the job list needs the driver's next stop.",
        "## Chris",
        "Filters should stay when switching days. Feedback on the shift view follows on Thursday.",
      ],
    },
    interviews: {
      name: "Interview schedule.xlsx",
    },
  },
  interviewRows: [
    ["Teacher", "School", "Day", "Time"],
    ["Interview 1", "Riverside Middle School", "Monday", "15:30"],
    ["Interview 2", "Oak Hill Elementary", "Tuesday", "16:00"],
    ["Interview 3", "Lakeview High School", "Wednesday", "15:00"],
    ["Interview 4", "Cedar Park Academy", "Thursday", "16:30"],
  ],
  calendar: {
    name: "Client calls",
    events: [
      "Phase 2 walkthrough with Tidewater",
      "Brightpath kick-off workshop",
      "Scope call with Quill & Ledger",
      "Feedback on the dispatcher screens with Corvid",
    ],
  },
  trash: { contact: "Sam Whitaker", deal: "Atlas Mobility – driver app audit" },
  mate: {
    title: "Inquiry from the Fernhill brief",
    question: "I attached Fernhill brief.pdf. Create an inquiry from this brief and suggest two start dates.",
    answer:
      'Done. I created the inquiry **Fernhill Energy – tariff comparison page** at the Inquiry stage, linked to Fernhill Energy and Sam Whitaker, with an estimated value of $6,000 and the source Referral (Sam found you through Meadowlark). Fernhill brief.pdf is attached to the inquiry\'s Brief field.\n\nFrom the brief: visitors drop off on step 2 of the tariff comparison (annual usage), where only 38% continue. Sam asks for a few user interviews and a redesign, starting within two months, budget around $6,000. At $900 per day for research and $950 for design, that is about 6–7 days.\n\n**Project calendar:**\n- Tidewater – design system audit runs until its deadline in about three and a half weeks.\n- Corvid – dispatcher dashboard waits for feedback and ends in about ten days.\n- Brightpath – teacher onboarding flow runs for another five to six weeks.\n\n**Two possible starts:**\n1. The Monday after the Corvid deadline, two days a week next to Brightpath and Tidewater.\n2. The Monday after the Tidewater audit is delivered, three days a week.\n\nI set the next action to "Reply to Sam with possible start dates". Your reply in the thread is still a draft, so nothing was sent.',
  },
  routines: {
    mondayPlan: {
      name: "Monday plan",
      task: "Every Monday morning, write one read-only summary of my week. Read clients and inquiries whose configured Next action date falls in the next seven days or has passed, projects whose Status is In progress or Waiting for feedback with their Deadline, and open tasks by Due date. Group the summary by day, name the client and the next action, and put overdue items first. Keep it under 300 words. Do not change any record, draft or setting.",
      runs: [
        "Listed 6 next actions and 2 project deadlines for this week; 2 items were overdue.",
        "Listed 4 next actions and 1 project deadline; nothing was overdue.",
      ],
      note: "I could not reach the model provider on this attempt, so I stopped before reading anything. Nothing was changed; next Monday's run will cover the week.",
    },
    draftInquiryReply: {
      name: "Draft replies to new inquiries",
      task: "Review the new email identified by routine_trigger. Continue only when the sender matches no existing contact through identity channels, or the email asks about new work. Read the Project calendar: Projects with Status Planned, In progress or Waiting for feedback from Start to Deadline, to find the first free weeks. Save one short reply draft with save_message_draft that thanks the sender, asks for the goal, timing and budget range, and offers two possible start dates. Preserve an existing draft. The draft is for my review; never send it and do not change CRM records.",
      runs: [
        "Prepared a reply draft for Sam at Fernhill Energy with two possible start dates.",
        "The email came from an existing client about running work, so no draft was needed.",
      ],
    },
    quietClients: {
      name: "Check in with quiet clients",
      task: 'On the first of each month, find clients whose Working relationship is Ongoing or Occasional and that have no project with Status Planned, In progress or Waiting for feedback. For each one, read the latest project and the last linked conversation. If the client has an email identity, save one short check-in draft with save_message_draft that refers to the last project; otherwise create one task "Check in with <client name>" due this week. Avoid a second task or draft for the same client. Never send a message.',
      runs: [
        "Prepared 2 check-in drafts for Juniper Trails and Meadowlark Insurance.",
        "Created a check-in task for Atlas Mobility, which has no email address on file.",
      ],
      note: "I could not reach the model provider on this attempt, so I stopped before reading anything. Nothing was changed; the next run on the first of the month will try again.",
    },
    dailyFollowUps: {
      name: "Every morning, draft follow-ups for inquiries due today",
      task: 'Every weekday morning, find the inquiries whose Stage is Inquiry, First call or Proposal sent and whose Next action date is today or earlier. For each one, read the client, its contacts, the Brief or proposal text and the latest linked conversation. When the contact has an email identity and the last linked message is from me or older than three days, save one short follow-up draft with save_message_draft: my voice, one sentence on the last exchange, one concrete next step. When the contact has no email identity, create one task "Follow up with <contact name>" due today and linked to the inquiry. Preserve existing drafts and avoid a second task or draft for the same inquiry on the same day. Change no stage and no date, and never send a message.',
      runs: [
        "Saved 2 follow-up drafts: Laura Bishop (Meadowlark, claims form proposal) and Priya Raman (Tidewater, phase 2). The drafts wait in the Inbox.",
        "One inquiry was due: saved a follow-up draft for Nina Castillo (Quill & Ledger). The existing draft for Sam Whitaker was kept.",
        "No inquiry was due today, so nothing was drafted.",
      ],
    },
    requestsToTasks: {
      name: "Turn WhatsApp and LinkedIn requests into tasks",
      task: 'A new WhatsApp or LinkedIn message is in routine_trigger. Continue only when the sender matches a contact through identity channels and the message asks me to do something or names a date. Read the contact\'s client, open inquiries and projects, and the conversation. Create one task named for the request, for example "Send Tom the interview guide", with the Due date from the message (three days from now when it names none), linked to the contact, the client and the matching inquiry or project. Avoid a second task for the same request. Do not draft or send a reply and change no other record.',
      runs: [
        'Created the task "Send Tom the scope options with prices" due Thursday, linked to Tom Gallagher, Brightpath Learning and the mobile usability review.',
        'Created the task "Show the driver\'s next stop in the job list" due Thursday, linked to Dan Okafor, Corvid Fleet Software and the dispatcher dashboard design.',
        "The message from Rachel Moreno only confirmed the kick-off time, so no task was needed.",
      ],
    },
  },
  wiki: {
    prepare: {
      title: "Preparing a first call",
      whenToUse: "When a first call or meeting about a new project is booked and I want to prepare for it.",
      markdown: [
        "A first call is where a client decides whether to trust me with the project. Ten minutes of preparation lets me spend the call listening instead of finding out the basics.",
        "",
        "## Steps",
        "1. Open the inquiry and the client: earlier projects, the last conversation and the person's role.",
        "2. Read the brief if there is one and write down the three questions that matter most; what I need is listed in [What I need in a brief](wiki:brief).",
        "3. Check my calendar for the earliest start I could offer. I do not quote a price on the first call.",
        "4. Afterwards follow [After a first call](wiki:afterCall) and move the inquiry as in [Stages of an inquiry](wiki:stages).",
      ],
    },
    brief: {
      title: "What I need in a brief",
      markdown: [
        "A brief is the client's own description of the problem. I do not need a long document, but I do need these answers before I can estimate days.",
        "",
        "## The questions",
        "- **Goal:** what should be different for the users or the business when the project is done?",
        "- **Users and data:** who uses the product and what do we already know about them: support tickets, analytics, earlier research?",
        "- **Constraints:** the deadline, the engineering team's capacity and anything that cannot change.",
        "- **People:** who decides, who gives feedback and who signs off on the result.",
        "",
        "## Where it goes",
        "- Paste the brief into the inquiry's Brief field, so search and Mate find it by its text.",
        "- If an answer is missing, ask it in the [first call](wiki:prepare) and note it in the inquiry notes.",
        "- With the answers I can [estimate the days](wiki:estimate) and write the [proposal](wiki:proposal).",
      ],
    },
    estimate: {
      title: "Estimating days",
      markdown: [
        "The fee is the day rate times the days, so the estimate is the part of a proposal I have to get right. I break the work into parts and estimate each one on its own.",
        "",
        "## How I estimate",
        "1. List the parts of the work: research, concept, design, review with engineering and handover.",
        "2. Give each part its days and take the day rate from [My rates and terms](wiki:rates): product design and design systems, research and workshops, or UX reviews.",
        "3. Keep the waiting time out of the fee. Feedback takes calendar time, not days, so [the review rounds](wiki:feedback) go into the schedule.",
        "4. Give the total as a number of days and enter it on the project when the client says yes.",
        "",
        "## Rules of thumb",
        "- Say what is not included. A review that lists problems is not a redesign.",
        "- When the brief is vague, offer two scope options with different days.",
        "- If the number surprises me, I ask one more question before I send the [proposal](wiki:proposal).",
      ],
    },
    kickoff: {
      title: "Starting a project",
      whenToUse: "When a client has said yes and the won inquiry needs to become a running project.",
      markdown: [
        "A yes is only the start. These steps turn it into a project with clear dates, numbers and expectations before the first working day.",
        "",
        "## Steps",
        "1. Set the inquiry to Won as in [Stages of an inquiry](wiki:stages) and create the project, linked to the client and the inquiry.",
        "2. Enter the day rate, the days, the start and the deadline. The fee is calculated from the first two, and half of it is due at the start, as in [My rates and terms](wiki:rates). Billing happens in my invoicing tool.",
        "3. Attach the signed proposal to the project's Files and send the client a short kick-off agenda with the dates of the review rounds, see [Handling client feedback](wiki:feedback).",
        "4. Create a task for every promise, such as a workshop, a first sketch or access to the client's data, each with a due date.",
        "5. Keep the project status at Planned until the first day, then move it to In progress.",
      ],
    },
    feedback: {
      title: "Handling client feedback",
      markdown: [
        "Feedback is where projects drift. A few simple rules keep the rounds short and the scope honest, and they protect the days I agreed.",
        "",
        "## Rules for feedback",
        "- Agree the number of review rounds at the kick-off, usually two for a design phase and one for the handover.",
        "- Collect all comments in one email from one person at the client and link the thread to the project.",
        "- Set the project status to Waiting for feedback while a round is with the client and back to In progress when it arrives.",
        "- Write each decision into the project notes with its date.",
        "",
        "## When feedback becomes new work",
        "- A comment that changes the goal or adds a screen is new scope. I say so politely and offer extra days at the day rate, as in [Estimating days](wiki:estimate).",
        "- Extra days are agreed in writing before I start and entered on the project.",
        "",
        "## At the end",
        "When the last round is closed I follow [Finishing and handing over a project](wiki:handover). How a project starts is in [Starting a project](wiki:kickoff).",
      ],
    },
    handover: {
      title: "Finishing and handing over a project",
      whenToUse: "When the final deliverables of a project are ready to hand over and the project moves to Done.",
      markdown: [
        "A clean handover is how a one-off project turns into the next one. These steps make sure the client has everything and I have what I need for my own records.",
        "",
        "## Steps",
        "1. Check that every task on the project is closed and the last review round of [Handling client feedback](wiki:feedback) is finished.",
        "2. Put the final files into the project's Files and send them with a short note on what to look at first; link the email thread to the project.",
        "3. Set the project status to Done, compare the days worked with the days estimated and write any difference into the notes.",
        "4. Send the invoice from my invoicing tool, since the second half of the fee is due on delivery as in [My rates and terms](wiki:rates), and set the status to Billed only when the invoice is out.",
        "5. Update the client's working relationship and set a next action for a check-in in three months. If the client wants more, start again with [Starting a project](wiki:kickoff).",
      ],
    },
    quiet: {
      title: "Following up on a quiet proposal",
      whenToUse: "When a proposal has been out for a week or more and the client has not answered.",
      markdown: [
        "Silence after a proposal usually means busy, not no. These steps keep me polite, consistent and honest about when to let go.",
        "",
        "## Steps",
        "1. On the next action date check the inquiry and the last email; what a proposal contains is in [Writing a proposal](wiki:proposal).",
        "2. Send a short, friendly nudge with one question: does the scope fit and is the start date still realistic? Link the thread to the inquiry.",
        "3. If there is no answer, set the next action date one more week ahead and try once more, perhaps by phone. A Mate draft can start the email, see [How Mate helps and what I check myself](wiki:drafts).",
        "4. After the second nudge set the inquiry to Lost as in [Stages of an inquiry](wiki:stages) and write down that the client went quiet.",
        "5. Create a task to say hello again in three months.",
      ],
    },
    drafts: {
      title: "How Mate helps and what I check myself",
      markdown: [
        "Mate prepares drafts and plans for my week, and I send everything myself. This page lists what Mate does and what I always check before anything leaves.",
        "",
        "## What Mate does",
        "- Writes the Monday plan and answers questions about my week, my inquiries and my open tasks.",
        "- Saves follow-up drafts on weekday mornings for inquiries due today, as [How our agents work with this CRM](wiki:agents) describes. They wait in the Inbox until I have read and sent them.",
        "- Creates tasks from emails and turns a brief into an inquiry when I ask.",
        "",
        "## What I check before sending",
        "- The days, the fee and the dates against [My rates and terms](wiki:rates).",
        "- That nothing promises a start date or a discount I have not agreed.",
        "- That no client's name or confidential details appear in a message to someone else.",
        "",
        "## What I do not hand over",
        "- Replies to a client who is unhappy with the work.",
        "- Anything about rates for existing clients, and the decision to let go of a quiet proposal, as in [Following up on a quiet proposal](wiki:quiet).",
      ],
    },
    proposal: {
      title: "Writing a proposal",
      whenToUse: "When a first call went well and the client asks for a written proposal with scope and price.",
      markdown: [
        "A proposal repeats what the client said and adds a clear price. I write it within two working days of the call, while the conversation is still fresh.",
        "",
        "## Steps",
        "1. Read the inquiry notes from the call; [After a first call](wiki:afterCall) lists what belongs there.",
        "2. Estimate the days for each part of the work and take the day rate from [My rates and terms](wiki:rates).",
        "3. Write scope, days, fee and start date into the proposal, attach it to the inquiry and send it by email.",
        "4. Move the inquiry to Proposal sent as in [Stages of an inquiry](wiki:stages) and set the next action date one week ahead.",
      ],
    },
    guide: {
      title: "Operating Guide",
      markdown: [
        "Max Bergmann works alone as Linwood Product Design, a UX and product designer for a small number of B2B clients, most of them over several years. This workspace is demo data; every company and person in it is fictional.",
        "",
        "## What is in this workspace",
        "- **Clients** are the companies I work for or talk to. The client list shows how long we have worked together, the kind of relationship, the total of my project fees and the next action.",
        "- **Contacts** are the people at those clients.",
        "- **Inquiries** are possible projects, from the first message to the client's decision. The value is my estimate of the project; the weighted value is that estimate times the stage probability.",
        "- **Projects** are work I agreed to do. The fee is calculated from the day rate and the number of days. The status Billed is only a label: billing stays in my invoicing tool.",
        "- **Tasks** are things I promised to do, with a due date. Tasks, next actions and their dates are ordinary fields: nobody is reminded automatically, so I check the Next actions view every morning, and Mate writes a Monday plan.",
        "- An email, WhatsApp or LinkedIn conversation belongs to a client or an inquiry only when I link it there.",
        "",
        "## What stays elsewhere",
        "- Billing and bookkeeping stay in the tools I already use. This workspace keeps the client relationships, the open inquiries and the running work.",
        "- Briefs from clients sit in the inquiry's Brief field, proposals and project documents in the project's Files, so search and Mate find them by their text. The Project calendar shows every project from start to deadline.",
      ],
    },
    stages: {
      title: "Stages of an inquiry",
      markdown: [
        "Every inquiry moves through the same stages, so the board shows at a glance where each possible project stands. Won work continues as a project.",
        "",
        "## Stages",
        "1. **Inquiry:** someone asks about a project. Add the client, the person and a rough value.",
        "2. **First call:** we talked about goals, timing and who decides.",
        "3. **Proposal sent:** the scope and my estimate went out by email.",
        "4. **Won:** the client said yes. Create the project with day rate, days, start and deadline, linked to the client and the inquiry.",
        "5. **Lost:** the client decided against it or went quiet. Write down why in the notes.",
      ],
    },
    afterCall: {
      title: "After a first call",
      whenToUse: "When the first call or meeting about a new project has taken place.",
      markdown: [
        "A first call leaves notes, a better estimate and a promise to follow up. These steps keep all of that on the inquiry.",
        "",
        "## Steps",
        "1. Write goals, timing and open questions into the inquiry notes.",
        "2. Move the inquiry to First call and update the estimated value.",
        "3. Set the next action and its date on the inquiry and on the client.",
        "4. Link the email, WhatsApp or LinkedIn conversation with the client to the inquiry.",
      ],
    },
    rates: {
      title: "My rates and terms",
      markdown: [
        "These are the rates and terms I quote, so every proposal and every project in this workspace uses the same numbers.",
        "",
        "## Day rates",
        "- Product design and design systems: $950 per day.",
        "- User research and workshops: $900 per day.",
        "- UX reviews and audits: $850 per day.",
        "",
        "## Terms",
        "- I quote a number of days per project; the project fee is day rate times days.",
        "- Existing clients with more than 20 days a year get 5 percent off the day rate.",
        "- Half of the fee is due at the start, the rest on delivery. Billing happens in my invoicing tool, not here.",
      ],
    },
  },
  threads: {
    tidewaterProposal: {
      subject: "Dashboard redesign – phase 2 proposal",
      messages: [
        "Hi Max,\n\nThanks for sending the phase 2 proposal. Marcus and I read it yesterday. Could we go through the research part together? We are not sure we need five interviews again.\n\nBest,\nPriya",
        "Hi Priya,\n\nHappy to. Thursday at 10 works for me. I can show where three interviews would be enough and what we would lose.\n\nBest,\nMax",
        "Thursday at 10 it is. I will bring Marcus.",
      ],
    },
    brightpathKickoff: {
      messages: [
        "Hi Max! Tom and I are keeping Tuesday morning free for the kick-off. Does 9:30 work?",
        "Hi Rachel, 9:30 works. I'll send the agenda on Friday.",
        "Perfect. Can we also look at the old onboarding survey results? Tom found them.",
      ],
    },
    fernhillInquiry: {
      subject: "Inquiry: UX for our tariff comparison page",
      messages: [
        "Hi Max,\n\nWe found your portfolio through a colleague at Meadowlark Insurance. Many visitors leave our tariff comparison page on the second step, and we would like an outside view and a redesign.\n\nWould you have capacity in the next two months?\n\nKind regards,\nSam Whitaker\nFernhill Energy",
        "Hello Sam,\n\nThank you for reaching out. Yes, I can start in the second half of next month. Before I suggest a scope, could you share the current page and the drop-off numbers per step?\n\nBest regards,\nMax Bergmann",
      ],
    },
    meadowQuestions: {
      subject: "Claims form proposal – questions",
      messages: [
        "Hi Max,\n\nOur legal team wants to review the new claims form before it goes live. Could you plan a review round with them in the second week?\n\nThanks,\nLaura",
        "Hi Laura,\n\nOf course. I will add a review round with legal in week two and move the usability test to week three. The updated proposal follows tomorrow.\n\nBest,\nMax",
      ],
    },
    corvidCheckIn: {
      subject: "Dispatcher dashboard – first screens",
      messages: [
        "Hi Dan,\n\nThe first dispatcher screens are ready. Could you and Chris look at them before Thursday? I would like your feedback on the map view before I continue.\n\nBest,\nMax",
        "Hi Max,\n\nThanks, they look promising. Chris is travelling until Wednesday, so our feedback will come on Thursday.\n\nDan",
      ],
    },
    quillScope: {
      subject: "Onboarding prototype – next step",
      messages: [
        "Hi Max,\n\nGreat talking to you last week. Before we commit, we would like to agree on the scope: just the sign-up flow, or also the first bank connection?\n\nNina",
        "Hi Nina,\n\nI would take on sign-up and the first bank connection together, since most people drop off between the two. Shall we settle it in a short call on Monday?\n\nBest,\nMax",
      ],
    },
  },
  inbox: {
    jennaReturn: {
      messages: [
        "Hi Jenna, hope the budget round went well. If the rider app comes back, I'm happy to help, also with a smaller scope.",
        "Hi Max, funny timing. It did, but at about half of what we discussed last month. Would a smaller scope work for you?",
        "Yes. I'd start with the booking flow and leave the rest for a second round. What range are you at?",
        "Around $9,000. Could we talk Thursday? I'd bring our product designer so you two meet.",
      ],
    },
    kevinAccessibility: {
      messages: [
        "Hi Max, Laura mentioned your accessibility review of our customer area. Could you send me the short summary?",
        "Hi Kevin, sure. I'll send the one-page summary tomorrow: five fixes we shipped, two still open.",
        "Great, thanks. I'd like to show it to legal before the claims form review. Could you join that round in week two?",
      ],
    },
    ninaCall: {
      messages: [
        "Hi Max, thanks for the clear email. Monday works for the call. Could our CTO join for the second half?",
        "Of course, Nina. The second half is about the bank connection, so his input will help. I'll send an invite for 11:00.",
        "Great. Fair warning: he's sceptical about prototypes.",
        "Good, sceptics test best. I'll bring a clickable version of the sign-up part.",
      ],
    },
    tomScope: {
      messages: [
        "Hi Max, how is the mobile app review coming along? Rachel is asking about timing.",
        "Hi Tom, I'm writing two options this week: 3 days on the core flows, or 5 days with user tests.",
        "Nice! Which one would you pick?",
        "Honestly the 5-day one. Tests with real teachers will show more than a review alone.",
        "Makes sense. Roughly what does each cost? Rachel wants a number before Thursday.",
      ],
    },
    alexNumbers: {
      messages: [
        "Hi Alex, for the planner refresh I'd like to see current usage first. Could you send me the drop-off numbers per step?",
        "Sure, pulling them out now.",
        "62% start a plan on mobile, only 21% finish. The biggest drop is the date picker on step 2.",
        "Thanks Alex, that helps a lot. A date picker that loses people is usually easy to fix. I'll send a short plan with fixes and a price by Friday.",
      ],
    },
    danJobList: {
      messages: [
        "Max, Chris is back on Wednesday. Does Thursday at 11 work for the feedback call?",
        "Thursday at 11 works. I'll show the map view and the new job list.",
        "Great. One request: could the job list show the driver's next stop?",
        "Yes, that's already on my list. See you Thursday.",
      ],
    },
    lauraReferral: {
      messages: [
        "Hi Max, I gave your details to Sam Whitaker at Fernhill Energy. He needs UX help with their tariff comparison. Hope that's OK!",
        "Hi Laura, more than OK, thank you! I'll watch for his email.",
        "He's nice but in a hurry :)",
        "Noted :) And I'll send you the claims form update this week.",
      ],
    },
    chrisShiftView: {
      subject: "Shift view: feedback",
      messages: [
        "Hi Chris,\n\nI added the shift view to the dispatcher screens. When you're back, could you tell me whether the weekly overview works for your dispatchers?\n\nBest,\nMax",
        "Hi Max,\n\nI'm back earlier than planned, so here is my feedback ahead of Thursday. The weekly overview is clear. Two things: double bookings should show in red, and the filters should stay when we switch days. That annoys the dispatchers most.\n\nCan you tell me by Friday what fits into the current scope?\n\nChris",
        "Hi Chris,\n\nThanks, this is very helpful. Both fit into the current scope: double bookings in red are quick, and I'll keep the filters when switching days. I'll send updated screens on Monday.\n\nBest,\nMax",
      ],
    },
    marcusDatePickers: {
      subject: "Design system audit: date pickers",
      messages: [
        "Hi Max,\n\nI read your findings. Which of the three date pickers would you keep? We'd rather merge them in one sprint than spread it over three.\n\nMarcus",
        "Hi Marcus,\n\nI'd keep the one from the report filters. It has the best keyboard support and the clearest range selection. I'll add a short recommendation with screenshots to the findings by Friday.\n\nBest,\nMax",
        "Hi Max,\n\nSounds good. Could you also list which screens use which picker? Then I can size the work.\n\nMarcus",
        "Hi Marcus,\n\nWill do. The table with the screen names goes into the report.\n\nBest,\nMax",
      ],
    },
    rachelKickoff: {
      subject: "Kick-off workshop: agenda and interview slots",
      messages: [
        "Hi Rachel,\n\nhere is the agenda for Tuesday's kick-off: 9:30 goals and success measures, 10:30 the old onboarding survey, 11:30 plan for the four teacher interviews. Tell me if anyone else should join.\n\nBest,\nMax",
        "Hi Max,\n\nlooks good. Could we start with the survey results? Tom found more data. And can the interviews stay after 3 pm? That's when the teachers are free.\n\nRachel",
        "Hi Rachel,\n\nSure, survey first. The interviews are all between 3:00 and 4:30 pm, Monday to Thursday, as in the plan.\n\nBest,\nMax",
        "Perfect. Tom will bring the survey export on Tuesday. Could you send us the interview guide beforehand so we can look at it?\n\nRachel",
      ],
    },
    priyaTestimonial: {
      subject: "A short quote for my site",
      messages: [
        "Hi Priya,\n\nwould you be okay with a short testimonial for my site? Two or three sentences are plenty.\n\nBest,\nMax",
        'Hi Max,\n\nOf course. How about: "Max made our dashboard understandable for people who never liked analytics. He ran the research himself, and the redesign cut our support questions in half." Feel free to shorten it.\n\nPriya',
        "Hi Priya,\n\nThank you, that's lovely. I'll use it as it is and send you the page before it goes live.\n\nBest,\nMax",
      ],
    },
  } satisfies Record<InboxKey, InboxThreadText>,
  notes: {
    deals: {
      tidewaterDashboard:
        "Summary by Claude after the call on Tuesday:\n- Priya and Marcus read the proposal and are fine with the price.\n- They would like three interviews instead of five: research drops to 3 days ($2,700) and the total to 13 days ($12,200).\n- Marcus needs an engineering estimate from his team before he signs off.\n- Next step: go through research and design together on Thursday at 10.",
      fernhillTariff:
        "Draft by ChatGPT from the client brief:\n- Problem: only 38% continue on step 2 (annual usage), and 7,400 visitors reach it.\n- Rough plan: 2 days of research with four interviews ($1,800) and 4 days of design ($3,800), $5,600 in total, inside Sam's budget of about $6,000.\n- Open questions: access to the current page and its analytics, and who builds the result.",
    } as Partial<Record<DealKey, string>>,
    organizations: {
      atlas:
        "Cleaned up by Codex (script run on the CSV export of my old client sheet):\n- Added the website and the Denver address from row 14.\n- Linked Jenna Park and removed a duplicate contact row.\n- No other record was changed.",
    } as Partial<Record<OrganizationKey, string>>,
    tasks: {
      replySam:
        "Task created by Claude from Sam's email:\n- Sam Whitaker asks for capacity in the next two months for the tariff comparison page.\n- Possible starts: the Monday after the Corvid deadline (two days a week) or the Monday after the Tidewater audit is delivered (three days a week).\n- The reply in the thread is a draft; nothing was sent.",
    } as Partial<Record<TaskKey, string>>,
  },
  agents: {
    company: "Linwood Product Design",
    records: "clients, inquiries and projects",
    mate: "It answers questions about my week, turns a brief into an inquiry, creates tasks from emails and saves reply drafts when I ask.",
    claude:
      "It writes the summary of a call into the inquiry notes and outlines a first proposal from my rates and terms.",
    chatgpt:
      "It reads a client brief and sketches the scope with days and fee, which I check before anything goes out.",
    codex:
      "It runs scripts on my data: importing my old client sheet, merging duplicate contacts and exporting project fees for my bookkeeping.",
    followUp:
      'The automation "Every morning, draft follow-ups for inquiries due today" runs on weekday mornings at 8:00. It reads the inquiries whose next action date is today or earlier and saves a short follow-up draft where the contact has an email address. The drafts wait in the Inbox for my review; the automation never sends anything and changes no stage or date.',
  } satisfies AgentsPageText,
  mateRecords: {
    title: "Project for the Brightpath yes",
    question:
      "Rachel confirmed the onboarding flow. Move the inquiry to Won and create the project: 11 days at $900, start in two days, deadline in about seven weeks.",
    answer:
      'Done.\n\n- **Inquiry:** the teacher onboarding flow for Brightpath moved from Proposal sent to **Won**.\n- **Project:** created the teacher onboarding flow for Brightpath Learning, linked to the inquiry. 11 days at $900 give a fee of **$9,900**; it starts in two days and the deadline is in seven weeks.\n- **Client:** Brightpath Learning stays *Ongoing*, and I set the next action to "Kick-off workshop for the onboarding flow".\n\nThe fee is calculated from day rate and days, so I only entered those two. I did not write to Rachel; if you want a thank-you note, tell me and I will save it as a draft.',
  },
};

export type Strings = typeof en;

const de: Strings = {
  countryCode: "de",
  company: "Feldmark Produktdesign",
  website: "https://feldmark-design.example",
  phones: { mobile: { templates: ["+49 30 23125 ###"], start: 300 } },
  selfTitle: "Freiberuflicher UX- und Produktdesigner",
  lists: {
    organization: ["Kunde", "Kunden", "Unternehmen, für die ich arbeite oder mit denen ich über Projekte spreche."],
    contact: ["Kontakt", "Kontakte", "Meine Ansprechpersonen bei den Kunden."],
    deal: ["Anfrage", "Anfragen", "Mögliche Projekte, von der ersten Nachricht bis zur Entscheidung des Kunden."],
    project: ["Projekt", "Projekte", "Zugesagte Arbeit mit Tagessatz, Tagen und berechnetem Honorar."],
    task: ["Aufgabe", "Aufgaben", "Was ich zugesagt habe, mit Fälligkeitsdatum."],
  },
  fields: {
    dealValue: "Geschätzter Wert",
    weightedValue: "Gewichteter Wert",
    relationship: "Zusammenarbeit",
    clientSince: "Kunde seit",
    nextAction: "Nächster Schritt",
    nextActionDate: "Datum nächster Schritt",
    totalFees: "Honorare gesamt",
    address: "Adresse",
    brief: "Briefing",
    files: "Dateien",
    website: "Website",
    jobTitle: "Position",
    workType: "Art der Arbeit",
    source: "Herkunft",
    decisionDate: "Entscheidungsdatum",
    projectStatus: "Status",
    dayRate: "Tagessatz",
    days: "Tage",
    fee: "Honorar",
    start: "Start",
    deadline: "Abgabe",
    dueDate: "Fällig am",
  },
  options: {
    relationship: { ongoing: "Laufend", occasional: "Gelegentlich", new: "Neu" },
    workType: {
      research: "Nutzerforschung",
      productDesign: "Produktdesign",
      designSystem: "Designsystem",
      review: "UX-Review",
    },
    source: { repeat: "Bestandskunde", referral: "Empfehlung", website: "Website", network: "Netzwerk" },
    projectStatus: {
      planned: "Geplant",
      inProgress: "In Arbeit",
      waiting: "Wartet auf Feedback",
      done: "Fertig",
      billed: "Abgerechnet",
    },
  },
  stages: {
    inquiry: "Anfrage",
    firstCall: "Erstgespräch",
    proposal: "Angebot gesendet",
    won: "Zugesagt",
    lost: "Verloren",
  },
  organizations: {
    tidewater: [
      "Hafenblick Analytics GmbH",
      "Hamburg",
      "hafenblick-analytics.example",
      "Angebot mit Katrin Vogt durchgehen",
    ],
    brightpath: ["Lernpfad Bildung GmbH", "Leipzig", "lernpfad-bildung.example", "Kick-off-Workshop zum Onboarding"],
    corvid: [
      "Rabe Flottensoftware",
      "Bremen",
      "rabe-flotte.example",
      "Stefan Brandt die ersten Screens der Disposition zeigen",
    ],
    meadow: [
      "Wiesental Versicherung",
      "Stuttgart",
      "wiesental-versicherung.example",
      "Zum Angebot Schadenmeldung nachfassen",
    ],
    quill: ["Feder & Konto", "Frankfurt am Main", "feder-konto.example", "Umfang mit Nina Hartmann klären"],
    fernhill: ["Sonnenhang Energie", "Freiburg", "sonnenhang-energie.example", "Anfrage von Sebastian Ott beantworten"],
    atlas: ["Nordlicht Mobility", "Kiel", "nordlicht-mobility.example", ""],
    juniper: [
      "Wacholder Reisen",
      "München",
      "wacholder-reisen.example",
      "Andreas Roth nach aktuellen Nutzungszahlen fragen",
    ],
  },
  addresses: {
    tidewater: ["Am Sandtorkai 41", "20457", "", 53.54331, 9.98912],
    brightpath: ["Nikolaistraße 28", "04109", "", 51.34103, 12.37475],
    corvid: ["Am Wall 175", "28195", "", 53.07768, 8.80572],
    meadow: ["Königstraße 26", "70173", "", 48.77781, 9.17953],
    quill: ["Zeil 81", "60311", "", 50.11174, 8.68332],
    fernhill: ["Bertoldstraße 45", "79098", "", 47.99502, 7.84773],
    atlas: ["Holstenstraße 64", "24103", "", 54.32118, 10.13221],
    juniper: ["Sendlinger Straße 12", "80331", "", 48.13513, 11.57193],
  },
  contacts: {
    priya: ["Katrin", "Vogt", "Leiterin Produkt"],
    marcus: ["Jan", "Petersen", "Leiter Entwicklung"],
    rachel: ["Miriam", "Albrecht", "Leiterin Design"],
    tom: ["Tobias", "Wendt", "Produktmanager"],
    dan: ["Stefan", "Brandt", "CTO"],
    chris: ["Christian", "Weiß", "Produktmanager"],
    laura: ["Julia", "Kramer", "Leiterin Digitales"],
    kevin: ["Florian", "Seidel", "Product Owner"],
    nina: ["Nina", "Hartmann", "Mitgründerin"],
    sam: ["Sebastian", "Ott", "Marketingleiter"],
    jenna: ["Carina", "Lorenz", "Produktleiterin"],
    alex: ["Andreas", "Roth", "Inhaber"],
  },
  deals: {
    tidewaterDashboard: ["Hafenblick – Redesign Analyse-Dashboard, Phase 2", "Angebot mit Katrin Vogt durchgehen"],
    tidewaterDesignSystem: ["Hafenblick – Audit des Designsystems", "Projekt gestartet"],
    brightpathOnboarding: ["Lernpfad – Onboarding für Lehrkräfte", "Projekt gestartet"],
    brightpathMobile: ["Lernpfad – Usability-Review der Mobile-App", "Tobias Wendt zwei Umfangsvarianten schicken"],
    corvidDispatch: ["Rabe – Dashboard für die Disposition", "Projekt gestartet"],
    meadowClaims: ["Wiesental – Neugestaltung der Schadenmeldung", "Bei Julia Kramer zum Angebot nachfassen"],
    meadowPortal: ["Wiesental – Redesign des Maklerportals", "An ein internes Team verloren"],
    quillOnboarding: ["Feder & Konto – Prototyp für das App-Onboarding", "Umfang mit Nina Hartmann telefonisch klären"],
    fernhillTariff: ["Sonnenhang – Tarifvergleich auf der Website", "Sebastian Ott mögliche Starttermine nennen"],
    atlasRider: ["Nordlicht – Redesign der Fahrgast-App", "Am Budget gescheitert"],
    juniperRefresh: ["Wacholder – Auffrischung des Reiseplaners", "Andreas Roth nach aktuellen Nutzungszahlen fragen"],
  },
  projects: {
    tidewaterAudit: "Hafenblick – Audit des Designsystems",
    brightpathOnboardingFlow: "Lernpfad – Onboarding für Lehrkräfte",
    corvidDispatchDesign: "Rabe – Dashboard für die Disposition",
    juniperCheckout: "Wacholder – UX-Audit des Bezahlvorgangs",
    meadowAccessibility: "Wiesental – Barrierefreiheits-Review des Kundenbereichs",
    brightpathQuiz: "Lernpfad – Quiz-Baukasten für Lehrkräfte",
  },
  tasks: {
    walkthroughPrep: "Durchsprache des Phase-2-Angebots für Katrin Vogt vorbereiten",
    scopeOptions: "Zwei Umfangsvarianten für das Mobile-Review ausarbeiten",
    kickoffAgenda: "Agenda für den Kick-off-Workshop entwerfen",
    followUpLaura: "Bei Julia Kramer zum Angebot Schadenmeldung nachfassen",
    replySam: "Anfrage von Sebastian Ott mit möglichen Startterminen beantworten",
    reviewQuillScreens: "Aktuelle Onboarding-Screens von Feder & Konto sichten",
    testimonial: "Katrin Vogt um ein kurzes Referenzzitat bitten",
    corvidCheckIn: "Quartalsgespräch mit Stefan Brandt führen",
  },
  views: {
    clients: "Kundenliste",
    inquiries: "Anfragen nach Phase",
    projects: "Projekte",
    nextActions: "Nächste Schritte",
    openTasks: "Offene Aufgaben",
    calendar: "Projektkalender",
  },
  widgets: {
    openQuotes: "Offene Angebote",
    running: "Honorare laufender Projekte",
    fees: "Honorare der letzten 12 Monate",
    overdueTasks: "Überfällige Aufgaben",
    byStage: "Anfragewert nach Phase",
    byStatus: "Projekte nach Status",
    byClient: "Honorare nach Kunde",
    feesByMonth: "Honorare nach Startmonat",
    nextActions: "Nächste Schritte, 14 Tage",
    tasksMonth: "Offene Aufgaben im Monat",
  },
  files: {
    fernhillBrief: {
      name: "Briefing Sonnenhang.pdf",
      lines: [
        "# Sonnenhang Energie – Briefing: Tarifvergleich",
        "Von Sebastian Ott, Marketingleiter.",
        "## Das Problem",
        "Viele Besucher verlassen unseren Tarifvergleich im zweiten Schritt, wenn sie ihren Jahresverbrauch eingeben.",
        "| Schritt | Besucher | Weiter |",
        "| 1. Postleitzahl | 10.000 | 74 % |",
        "| 2. Jahresverbrauch | 7.400 | 38 % |",
        "| 3. Tarif wählen | 2.800 | 61 % |",
        "## Was wir brauchen",
        "Einen Blick von außen mit einigen Nutzerinterviews, danach ein Redesign des Tarifvergleichs, das unsere Entwickler umsetzen können.",
        "## Zeitrahmen und Budget",
        "Start in den nächsten zwei Monaten; Budget etwa 6.000 €.",
      ],
    },
    juniperBrief: {
      name: "Briefing Reiseplaner.docx",
      lines: [
        "# Wacholder Reisen – Auffrischung des Reiseplaners",
        "## Ziel",
        "Weniger abgebrochene Reisepläne auf dem Smartphone; der Planer wurde zuletzt vor vier Jahren überarbeitet.",
        "## Auftrag",
        "Ein kurzes UX-Review mit konkreten Verbesserungen, wie beim Audit des Bezahlvorgangs, mit Vorher-nachher-Tabellen im Stil eines Tarifvergleichs.",
        "## Budget",
        "Etwa 3.500 €.",
      ],
    },
    tidewaterProposal: {
      name: "Angebot Phase 2.pdf",
      lines: [
        "# Hafenblick Analytics – Redesign Dashboard, Phase 2",
        "Erstellt für Katrin Vogt und Jan Petersen.",
        "## Umfang",
        "| Teil | Tage | Honorar |",
        "| Nutzerforschung: fünf Kundeninterviews | 5 | 4.500 € |",
        "| Gestaltung des neuen Dashboards | 10 | 9.500 € |",
        "| Gesamt | 15 | 14.000 € |",
        "Mit drei statt fünf Interviews dauert die Forschung 3 Tage (2.700 €).",
      ],
    },
    tidewaterFindings: {
      name: "Ergebnisse Usability-Test.md",
      lines: [
        "# Ergebnisse Usability-Test – Audit des Designsystems",
        "## Was funktioniert",
        "Buttons und Formularfelder sind im ganzen Produkt einheitlich.",
        "## Was nicht",
        "Drei verschiedene Datumsauswahlen; Tabellen nutzen vier Abstandsskalen.",
        "## Als Nächstes",
        "Zuerst die Datumsauswahlen zusammenführen; die Berichtstabellen folgen dem getesteten Layout aus dem Tarifvergleich.",
      ],
    },
    corvidFeedback: {
      name: "Erste Screens – Feedback.md",
      lines: [
        "# Erste Screens der Disposition – Feedback",
        "## Stefan Brandt",
        "Die Kartenansicht ist der richtige Einstieg; die Auftragsliste braucht den nächsten Halt des Fahrers.",
        "## Christian Weiß",
        "Filter sollen beim Tageswechsel erhalten bleiben. Feedback zur Schichtansicht folgt am Donnerstag.",
      ],
    },
    interviews: {
      name: "Interviewplan.xlsx",
    },
  },
  interviewRows: [
    ["Lehrkraft", "Schule", "Tag", "Uhrzeit"],
    ["Interview 1", "Oberschule am Auwald", "Montag", "15:30"],
    ["Interview 2", "Grundschule Lindenau", "Dienstag", "16:00"],
    ["Interview 3", "Gymnasium am Rosental", "Mittwoch", "15:00"],
    ["Interview 4", "Gemeinschaftsschule Connewitz", "Donnerstag", "16:30"],
  ],
  calendar: {
    name: "Kundentermine",
    events: [
      "Angebot Phase 2 mit Hafenblick durchgehen",
      "Kick-off-Workshop bei Lernpfad",
      "Umfang klären mit Feder & Konto",
      "Feedback zu den Dispositions-Screens mit Rabe",
    ],
  },
  trash: { contact: "Sebastian Ott", deal: "Nordlicht – Audit der Fahrer-App" },
  mate: {
    title: "Anfrage aus dem Sonnenhang-Briefing",
    question:
      "Im Anhang ist das Briefing Sonnenhang.pdf. Lege daraus eine Anfrage an und schlage zwei Starttermine vor.",
    answer:
      "Erledigt. Ich habe die Anfrage **Sonnenhang – Tarifvergleich auf der Website** in der Phase Anfrage angelegt, verknüpft mit Sonnenhang Energie und Sebastian Ott, mit einem geschätzten Wert von 6.000 € und der Herkunft Empfehlung (Herr Ott kam über Wiesental zu Ihnen). Das Briefing Sonnenhang.pdf hängt im Feld „Briefing“ der Anfrage.\n\nAus dem Briefing: Im zweiten Schritt des Tarifvergleichs (Jahresverbrauch) machen nur 38 % weiter. Herr Ott wünscht einige Nutzerinterviews und ein Redesign, Start in den nächsten zwei Monaten, Budget etwa 6.000 €. Bei 900 € pro Tag für Forschung und 950 € für Gestaltung sind das etwa 6–7 Tage.\n\n**Projektkalender:**\n- Hafenblick – Audit des Designsystems läuft bis zur Abgabe in gut dreieinhalb Wochen.\n- Rabe – Dashboard für die Disposition wartet auf Feedback und endet in etwa zehn Tagen.\n- Lernpfad – Onboarding für Lehrkräfte läuft noch fünf bis sechs Wochen.\n\n**Zwei mögliche Starttermine:**\n1. Der Montag nach der Abgabe bei Rabe, zwei Tage pro Woche neben Lernpfad und Hafenblick.\n2. Der Montag nach der Abgabe des Hafenblick-Audits, drei Tage pro Woche.\n\nAls nächsten Schritt habe ich „Sebastian Ott mögliche Starttermine nennen“ eingetragen. Ihre Antwort im Verlauf ist noch ein Entwurf, es wurde nichts gesendet.",
  },
  routines: {
    mondayPlan: {
      name: "Wochenplan am Montag",
      task: "Schreibe jeden Montagmorgen eine Zusammenfassung meiner Woche, ohne etwas zu ändern. Lies Kunden und Anfragen, deren konfiguriertes Datum nächster Schritt in den nächsten sieben Tagen liegt oder verstrichen ist, Projekte mit dem Status In Arbeit oder Wartet auf Feedback samt Abgabe sowie offene Aufgaben nach Fälligkeit. Gliedere die Zusammenfassung nach Tagen, nenne Kunde und nächsten Schritt und stelle Überfälliges an den Anfang. Höchstens 300 Wörter. Ändere keinen Datensatz, keinen Entwurf und keine Einstellung.",
      runs: [
        "6 nächste Schritte und 2 Projektabgaben für diese Woche aufgelistet; 2 Punkte waren überfällig.",
        "4 nächste Schritte und 1 Projektabgabe aufgelistet; nichts war überfällig.",
      ],
      note: "Ich konnte den Modellanbieter bei diesem Versuch nicht erreichen und habe aufgehört, bevor ich etwas gelesen habe. Nichts wurde geändert; der Lauf am nächsten Montag deckt die Woche ab.",
    },
    draftInquiryReply: {
      name: "Antwortentwürfe für neue Anfragen",
      task: "Prüfe die neue E-Mail aus routine_trigger. Fahre nur fort, wenn der Absender über seine Identitätskanäle keinem vorhandenen Kontakt entspricht oder die E-Mail nach neuer Arbeit fragt. Lies den Projektkalender: Projekte mit dem Status Geplant, In Arbeit oder Wartet auf Feedback von Start bis Abgabe, um die ersten freien Wochen zu finden. Speichere mit save_message_draft einen kurzen Antwortentwurf, der sich bedankt, nach Ziel, Zeitrahmen und Budgetrahmen fragt und zwei mögliche Starttermine nennt. Ein vorhandener Entwurf bleibt erhalten. Der Entwurf ist zu meiner Prüfung; sende ihn nie und ändere keine CRM-Daten.",
      runs: [
        "Antwortentwurf für Sebastian Ott von Sonnenhang Energie mit zwei möglichen Startterminen vorbereitet.",
        "Die E-Mail kam von einem Bestandskunden zu laufender Arbeit, ein Entwurf war nicht nötig.",
      ],
    },
    quietClients: {
      name: "Bei ruhigen Kunden melden",
      task: 'Finde am Monatsersten Kunden mit der Zusammenarbeit Laufend oder Gelegentlich, die kein Projekt mit dem Status Geplant, In Arbeit oder Wartet auf Feedback haben. Lies für jeden das letzte Projekt und das zuletzt verknüpfte Gespräch. Hat der Kunde eine E-Mail-Identität, speichere mit save_message_draft einen kurzen Entwurf, der an das letzte Projekt anknüpft; sonst lege eine Aufgabe "Bei <Kundenname> melden" mit Fälligkeit in dieser Woche an. Keine zweite Aufgabe und kein zweiter Entwurf für denselben Kunden. Sende nie eine Nachricht.',
      runs: [
        "2 Entwürfe für Wacholder Reisen und Wiesental Versicherung vorbereitet.",
        "Aufgabe für Nordlicht Mobility angelegt, dort ist keine E-Mail-Adresse hinterlegt.",
      ],
      note: "Ich konnte den Modellanbieter bei diesem Versuch nicht erreichen und habe aufgehört, bevor ich etwas gelesen habe. Nichts wurde geändert; der nächste Lauf am Monatsersten versucht es erneut.",
    },
    dailyFollowUps: {
      name: "Jeden Morgen Nachfass-Entwürfe für fällige Anfragen",
      task: 'Suche jeden Werktagmorgen Anfragen, deren Phase Anfrage, Erstgespräch oder Angebot gesendet ist und deren Datum nächster Schritt heute oder früher liegt. Lies für jede den Kunden, seine Kontakte, den Text von Briefing oder Angebot und das zuletzt verknüpfte Gespräch. Hat der Kontakt eine E-Mail-Identität und die letzte verknüpfte Nachricht stammt von mir oder ist älter als drei Tage, speichere mit save_message_draft einen kurzen Nachfass-Entwurf: in meinem Ton, ein Satz zum letzten Austausch, ein konkreter nächster Schritt. Hat der Kontakt keine E-Mail-Identität, lege eine Aufgabe "Bei <Kontaktname> nachfassen" mit Fälligkeit heute an und verknüpfe sie mit der Anfrage. Vorhandene Entwürfe bleiben erhalten; pro Anfrage und Tag gibt es höchstens eine Aufgabe oder einen Entwurf. Ändere keine Phase und kein Datum und sende nie eine Nachricht.',
      runs: [
        "2 Nachfass-Entwürfe gespeichert: Julia Kramer (Wiesental, Angebot Schadenmeldung) und Katrin Vogt (Hafenblick, Phase 2). Die Entwürfe warten im Posteingang.",
        "Eine Anfrage war fällig: Nachfass-Entwurf für Nina Hartmann (Feder & Konto) gespeichert. Der vorhandene Entwurf für Sebastian Ott blieb erhalten.",
        "Heute war keine Anfrage fällig, daher wurde nichts entworfen.",
      ],
    },
    requestsToTasks: {
      name: "WhatsApp- und LinkedIn-Wünsche in Aufgaben verwandeln",
      task: 'Eine neue WhatsApp- oder LinkedIn-Nachricht steht in routine_trigger. Fahre nur fort, wenn der Absender über seine Identitätskanäle einem Kontakt entspricht und die Nachricht mich um etwas bittet oder ein Datum nennt. Lies Kunde, offene Anfragen und Projekte des Kontakts sowie das Gespräch. Lege eine Aufgabe an, die nach der Bitte benannt ist, zum Beispiel "Tobias den Interviewleitfaden schicken", mit der Fälligkeit aus der Nachricht (in drei Tagen, wenn keine genannt wird), verknüpft mit Kontakt, Kunde und passender Anfrage oder passendem Projekt. Keine zweite Aufgabe für dieselbe Bitte. Entwirf und sende keine Antwort und ändere keinen anderen Datensatz.',
      runs: [
        'Aufgabe "Tobias die Optionen mit Preisen schicken" mit Fälligkeit Donnerstag angelegt, verknüpft mit Tobias Wendt, Lernpfad Bildung und dem Review der Mobile-App.',
        'Aufgabe "Nächsten Halt in der Auftragsliste zeigen" mit Fälligkeit Donnerstag angelegt, verknüpft mit Stefan Brandt, Rabe Flottensoftware und dem Dashboard für die Disposition.',
        "Die Nachricht von Miriam Albrecht bestätigte nur den Termin des Kick-offs, daher war keine Aufgabe nötig.",
      ],
    },
  },
  wiki: {
    prepare: {
      title: "Ein Erstgespräch vorbereiten",
      whenToUse:
        "Wenn ein Erstgespräch oder Treffen zu einem neuen Projekt vereinbart ist und ich mich darauf vorbereiten will.",
      markdown: [
        "Im Erstgespräch entscheidet ein Kunde, ob er mir das Projekt anvertraut. Zehn Minuten Vorbereitung lassen mich im Gespräch zuhören, statt die Grundlagen zu erfragen.",
        "",
        "## Schritte",
        "1. Die Anfrage und den Kunden öffnen: frühere Projekte, das letzte Gespräch und die Rolle der Person.",
        "2. Das Briefing lesen, falls es eines gibt, und die drei wichtigsten Fragen aufschreiben; was ich brauche, steht in [Was ich in einem Briefing brauche](wiki:brief).",
        "3. Im Kalender den frühesten Start prüfen, den ich anbieten könnte. Im ersten Gespräch nenne ich keinen Preis.",
        "4. Danach [Nach einem Erstgespräch](wiki:afterCall) folgen und die Anfrage wie in [Phasen einer Anfrage](wiki:stages) weitersetzen.",
      ],
    },
    brief: {
      title: "Was ich in einem Briefing brauche",
      markdown: [
        "Ein Briefing ist die Beschreibung des Problems durch den Kunden selbst. Ich brauche kein langes Dokument, aber diese Antworten, bevor ich Tage schätzen kann.",
        "",
        "## Die Fragen",
        "- **Ziel:** Was soll für die Nutzer oder das Unternehmen anders sein, wenn das Projekt fertig ist?",
        "- **Nutzer und Daten:** Wer nutzt das Produkt und was wissen wir schon über sie: Support-Tickets, Analysen, frühere Studien?",
        "- **Rahmenbedingungen:** der Termin, die Kapazität des Entwicklungsteams und alles, was sich nicht ändern darf.",
        "- **Menschen:** wer entscheidet, wer Feedback gibt und wer das Ergebnis abnimmt.",
        "",
        "## Wohin es kommt",
        "- Das Briefing ins Feld „Briefing“ der Anfrage kopieren, damit Suche und Mate es über seinen Text finden.",
        "- Fehlt eine Antwort, im [Erstgespräch](wiki:prepare) nachfragen und in den Notizen der Anfrage festhalten.",
        "- Mit den Antworten kann ich die [Tage schätzen](wiki:estimate) und das [Angebot](wiki:proposal) schreiben.",
      ],
    },
    estimate: {
      title: "Tage schätzen",
      markdown: [
        "Das Honorar ist Tagessatz mal Tage, also ist die Schätzung der Teil eines Angebots, den ich richtig treffen muss. Ich zerlege die Arbeit in Teile und schätze jeden für sich.",
        "",
        "## So schätze ich",
        "1. Die Teile der Arbeit auflisten: Forschung, Konzept, Gestaltung, Abstimmung mit der Entwicklung und Übergabe.",
        "2. Jedem Teil seine Tage geben und den Tagessatz aus [Meine Tagessätze und Konditionen](wiki:rates) nehmen: Produktdesign und Designsysteme, Nutzerforschung und Workshops oder UX-Reviews.",
        "3. Wartezeit gehört nicht ins Honorar. Feedback braucht Kalenderzeit, keine Arbeitstage, deshalb kommen [die Feedbackrunden](wiki:feedback) in den Zeitplan.",
        "4. Die Summe als Zahl der Tage nennen und im Projekt eintragen, wenn der Kunde zusagt.",
        "",
        "## Faustregeln",
        "- Sagen, was nicht enthalten ist. Ein Review, das Probleme auflistet, ist kein Redesign.",
        "- Ist das Briefing vage, zwei Varianten mit unterschiedlichen Tagen anbieten.",
        "- Überrascht mich die Zahl, stelle ich noch eine Frage, bevor ich das [Angebot](wiki:proposal) schicke.",
      ],
    },
    kickoff: {
      title: "Ein Projekt starten",
      whenToUse: "Wenn ein Kunde zugesagt hat und aus der zugesagten Anfrage ein laufendes Projekt werden soll.",
      markdown: [
        "Eine Zusage ist erst der Anfang. Diese Schritte machen daraus ein Projekt mit klaren Terminen, Zahlen und Erwartungen, bevor der erste Arbeitstag beginnt.",
        "",
        "## Schritte",
        "1. Die Anfrage wie in [Phasen einer Anfrage](wiki:stages) auf Zugesagt setzen und das Projekt anlegen, verknüpft mit Kunde und Anfrage.",
        "2. Tagessatz, Tage, Start und Abgabe eintragen. Das Honorar wird aus den ersten beiden berechnet, und die Hälfte davon ist zum Start fällig, wie in [Meine Tagessätze und Konditionen](wiki:rates). Abgerechnet wird in meinem Rechnungsprogramm.",
        "3. Das unterschriebene Angebot an die Dateien des Projekts hängen und dem Kunden eine kurze Auftaktagenda mit den Terminen der Feedbackrunden schicken, siehe [Umgang mit Kundenfeedback](wiki:feedback).",
        "4. Für jede Zusage eine Aufgabe mit Fälligkeitsdatum anlegen, etwa einen Workshop, eine erste Skizze oder den Zugang zu den Daten des Kunden.",
        "5. Den Projektstatus bis zum ersten Tag auf Geplant lassen und dann auf In Arbeit setzen.",
      ],
    },
    feedback: {
      title: "Umgang mit Kundenfeedback",
      markdown: [
        "Beim Feedback laufen Projekte aus dem Ruder. Ein paar einfache Regeln halten die Runden kurz und den Umfang ehrlich und schützen die Tage, die ich vereinbart habe.",
        "",
        "## Regeln für Feedback",
        "- Die Zahl der Feedbackrunden zum Auftakt vereinbaren, meist zwei für eine Designphase und eine für die Übergabe.",
        "- Alle Kommentare in einer E-Mail von einer Person beim Kunden sammeln und den Verlauf mit dem Projekt verknüpfen.",
        "- Den Projektstatus auf Wartet auf Feedback setzen, solange eine Runde beim Kunden liegt, und zurück auf In Arbeit, wenn es eintrifft.",
        "- Jede Entscheidung mit Datum in die Notizen des Projekts schreiben.",
        "",
        "## Wenn Feedback zu neuer Arbeit wird",
        "- Ein Kommentar, der das Ziel ändert oder einen Screen hinzufügt, ist neuer Umfang. Das sage ich höflich und biete zusätzliche Tage zum Tagessatz an, wie in [Tage schätzen](wiki:estimate).",
        "- Zusätzliche Tage werden schriftlich vereinbart, bevor ich anfange, und im Projekt eingetragen.",
        "",
        "## Am Ende",
        "Ist die letzte Runde abgeschlossen, folge ich [Ein Projekt abschließen und übergeben](wiki:handover). Wie ein Projekt beginnt, steht in [Ein Projekt starten](wiki:kickoff).",
      ],
    },
    handover: {
      title: "Ein Projekt abschließen und übergeben",
      whenToUse: "Wenn die finalen Ergebnisse eines Projekts übergabebereit sind und das Projekt auf Fertig wechselt.",
      markdown: [
        "Eine saubere Übergabe ist der Weg, auf dem aus einem einzelnen Projekt das nächste wird. Diese Schritte stellen sicher, dass der Kunde alles hat und ich, was ich für meine Unterlagen brauche.",
        "",
        "## Schritte",
        "1. Prüfen, dass jede Aufgabe im Projekt erledigt und die letzte Runde aus [Umgang mit Kundenfeedback](wiki:feedback) abgeschlossen ist.",
        "2. Die finalen Dateien in die Dateien des Projekts legen und mit einer kurzen Notiz schicken, worauf zuerst zu achten ist; den E-Mail-Verlauf mit dem Projekt verknüpfen.",
        "3. Den Projektstatus auf Fertig setzen, die geleisteten Tage mit den geschätzten vergleichen und eine Abweichung in die Notizen schreiben.",
        "4. Die Rechnung aus meinem Rechnungsprogramm schicken, denn die zweite Hälfte des Honorars ist bei Abgabe fällig, wie in [Meine Tagessätze und Konditionen](wiki:rates), und den Status erst auf Abgerechnet setzen, wenn die Rechnung raus ist.",
        "5. Die Zusammenarbeit beim Kunden aktualisieren und für einen Check-in in drei Monaten einen nächsten Schritt setzen. Will der Kunde mehr, beginne ich wieder mit [Ein Projekt starten](wiki:kickoff).",
      ],
    },
    quiet: {
      title: "Nachfassen bei einem Angebot ohne Antwort",
      whenToUse: "Wenn ein Angebot seit einer Woche oder länger draußen ist und der Kunde nicht geantwortet hat.",
      markdown: [
        "Schweigen nach einem Angebot heißt meist beschäftigt, nicht Nein. Diese Schritte halten mich höflich, konsequent und ehrlich darin, wann ich loslasse.",
        "",
        "## Schritte",
        "1. Am Datum des nächsten Schritts die Anfrage und die letzte E-Mail prüfen; was ein Angebot enthält, steht in [Ein Angebot schreiben](wiki:proposal).",
        "2. Eine kurze, freundliche Erinnerung mit einer Frage schicken: Passt der Umfang und ist der Starttermin noch realistisch? Den Verlauf mit der Anfrage verknüpfen.",
        "3. Kommt keine Antwort, das Datum des nächsten Schritts eine Woche weiter setzen und es noch einmal versuchen, vielleicht telefonisch. Ein Entwurf von Mate kann die E-Mail beginnen, siehe [Wie Mate hilft und was ich selbst prüfe](wiki:drafts).",
        "4. Nach der zweiten Erinnerung die Anfrage wie in [Phasen einer Anfrage](wiki:stages) auf Verloren setzen und festhalten, dass der Kunde sich nicht mehr gemeldet hat.",
        "5. Eine Aufgabe anlegen, mich in drei Monaten wieder zu melden.",
      ],
    },
    drafts: {
      title: "Wie Mate hilft und was ich selbst prüfe",
      markdown: [
        "Mate bereitet Entwürfe und Pläne für meine Woche vor, und ich sende alles selbst. Diese Seite sagt, was Mate tut und was ich immer prüfe, bevor etwas rausgeht.",
        "",
        "## Was Mate tut",
        "- Schreibt den Wochenplan am Montag und beantwortet Fragen zu meiner Woche, meinen Anfragen und offenen Aufgaben.",
        "- Speichert werktags am Morgen Nachfass-Entwürfe für heute fällige Anfragen, wie [So arbeiten unsere Agenten mit diesem CRM](wiki:agents) beschreibt. Sie warten im Posteingang, bis ich sie gelesen und gesendet habe.",
        "- Legt Aufgaben aus E-Mails an und macht aus einem Briefing eine Anfrage, wenn ich darum bitte.",
        "",
        "## Was ich vor dem Senden prüfe",
        "- Tage, Honorar und Termine gegen [Meine Tagessätze und Konditionen](wiki:rates).",
        "- Dass nichts einen Starttermin oder einen Nachlass verspricht, den ich nicht zugesagt habe.",
        "- Dass kein Kundenname und keine vertraulichen Details in einer Nachricht an jemand anderen stehen.",
        "",
        "## Was ich nicht aus der Hand gebe",
        "- Antworten an einen Kunden, der mit der Arbeit unzufrieden ist.",
        "- Alles zu Tagessätzen für Bestandskunden und die Entscheidung, ein Angebot ohne Antwort loszulassen, wie in [Nachfassen bei einem Angebot ohne Antwort](wiki:quiet).",
      ],
    },
    proposal: {
      title: "Ein Angebot schreiben",
      whenToUse: "Wenn ein Erstgespräch gut lief und der Kunde ein schriftliches Angebot mit Umfang und Preis möchte.",
      markdown: [
        "Ein Angebot wiederholt, was der Kunde gesagt hat, und nennt einen klaren Preis. Ich schreibe es innerhalb von zwei Arbeitstagen nach dem Gespräch, solange es noch frisch ist.",
        "",
        "## Schritte",
        "1. Die Notizen der Anfrage aus dem Gespräch lesen; [Nach einem Erstgespräch](wiki:afterCall) nennt, was dort stehen soll.",
        "2. Die Tage je Arbeitsteil schätzen und den Tagessatz aus [Meine Tagessätze und Konditionen](wiki:rates) nehmen.",
        "3. Umfang, Tage, Honorar und Starttermin ins Angebot schreiben, es an die Anfrage hängen und per E-Mail senden.",
        "4. Die Anfrage wie in [Phasen einer Anfrage](wiki:stages) auf Angebot gesendet setzen und das Datum der nächsten Aktion eine Woche später eintragen.",
      ],
    },
    guide: {
      title: "Arbeitsleitfaden",
      markdown: [
        "Max Bergmann arbeitet allein als Feldmark Produktdesign, UX- und Produktdesigner für wenige B2B-Kunden, die meisten davon seit mehreren Jahren. Dieser Arbeitsbereich enthält Demodaten; alle Unternehmen und Personen sind frei erfunden.",
        "",
        "## Was in diesem Arbeitsbereich steht",
        "- **Kunden** sind die Unternehmen, für die ich arbeite oder mit denen ich spreche. Die Kundenliste zeigt, seit wann wir zusammenarbeiten, wie eng die Zusammenarbeit ist, die Summe meiner Honorare und den nächsten Schritt.",
        "- **Kontakte** sind meine Ansprechpersonen bei diesen Kunden.",
        "- **Anfragen** sind mögliche Projekte, von der ersten Nachricht bis zur Entscheidung des Kunden. Der Wert ist meine Schätzung für das Projekt; der gewichtete Wert ist diese Schätzung mal der Wahrscheinlichkeit der Phase.",
        "- **Projekte** sind zugesagte Arbeit. Das Honorar ergibt sich aus Tagessatz mal Tagen. Der Status Abgerechnet ist nur eine Markierung: Die Abrechnung bleibt in meinem Rechnungsprogramm.",
        "- **Aufgaben** sind Dinge, die ich zugesagt habe, mit Fälligkeitsdatum. Aufgaben, nächste Schritte und ihre Daten sind normale Felder: Niemand wird automatisch daran erinnert, deshalb schaue ich jeden Morgen in die Ansicht Nächste Schritte, und Mate schreibt montags einen Wochenplan.",
        "- Eine E-Mail, ein WhatsApp-Chat oder eine LinkedIn-Unterhaltung gehört nur dann zu einem Kunden oder einer Anfrage, wenn ich sie dort verknüpfe.",
        "",
        "## Was woanders bleibt",
        "- Abrechnung und Buchhaltung bleiben in den Programmen, die ich schon nutze. Hier stehen die Kundenbeziehungen, die offenen Anfragen und die laufende Arbeit.",
        "- Briefings von Kunden liegen im Feld „Briefing“ der Anfrage, Angebote und Projektunterlagen in den Dateien des Projekts, damit Suche und Mate sie über ihren Text finden. Der Projektkalender zeigt jedes Projekt von Start bis Abgabe.",
      ],
    },
    stages: {
      title: "Phasen einer Anfrage",
      markdown: [
        "Jede Anfrage durchläuft dieselben Phasen, damit die Tafel auf einen Blick zeigt, wo ein mögliches Projekt steht. Zugesagte Arbeit geht als Projekt weiter.",
        "",
        "## Phasen",
        "1. **Anfrage:** Jemand fragt nach einem Projekt. Kunde, Ansprechperson und einen groben Wert anlegen.",
        "2. **Erstgespräch:** Wir haben über Ziele, Zeitrahmen und Entscheider gesprochen.",
        "3. **Angebot gesendet:** Umfang und meine Schätzung sind per E-Mail raus.",
        "4. **Zugesagt:** Der Kunde hat zugesagt. Das Projekt mit Tagessatz, Tagen, Start und Abgabe anlegen und mit Kunde und Anfrage verknüpfen.",
        "5. **Verloren:** Der Kunde hat sich dagegen entschieden oder meldet sich nicht mehr. Den Grund in den Notizen festhalten.",
      ],
    },
    afterCall: {
      title: "Nach einem Erstgespräch",
      whenToUse: "Wenn das erste Telefonat oder Treffen zu einem neuen Projekt stattgefunden hat.",
      markdown: [
        "Nach einem Erstgespräch gibt es Notizen, eine genauere Schätzung und eine Zusage, sich zu melden. Diese Schritte halten alles bei der Anfrage fest.",
        "",
        "## Schritte",
        "1. Ziele, Zeitrahmen und offene Fragen in die Notizen der Anfrage schreiben.",
        "2. Die Anfrage auf Erstgespräch setzen und den geschätzten Wert anpassen.",
        "3. Nächsten Schritt und Datum bei der Anfrage und beim Kunden eintragen.",
        "4. Die E-Mail, den WhatsApp-Chat oder die LinkedIn-Unterhaltung mit dem Kunden mit der Anfrage verknüpfen.",
      ],
    },
    rates: {
      title: "Meine Tagessätze und Konditionen",
      markdown: [
        "Das sind die Tagessätze und Konditionen, die ich anbiete, damit jedes Angebot und jedes Projekt hier mit denselben Zahlen rechnet.",
        "",
        "## Tagessätze",
        "- Produktdesign und Designsysteme: 950 € pro Tag.",
        "- Nutzerforschung und Workshops: 900 € pro Tag.",
        "- UX-Reviews und Audits: 850 € pro Tag.",
        "",
        "## Konditionen",
        "- Ich biete eine Anzahl Tage pro Projekt an; das Honorar ist Tagessatz mal Tage.",
        "- Bestandskunden mit mehr als 20 Tagen im Jahr erhalten 5 Prozent auf den Tagessatz.",
        "- Die Hälfte des Honorars ist zum Start fällig, der Rest bei Abgabe. Abgerechnet wird im Rechnungsprogramm, nicht hier.",
      ],
    },
  },
  threads: {
    tidewaterProposal: {
      subject: "Redesign Analyse-Dashboard – Angebot Phase 2",
      messages: [
        "Hallo Herr Bergmann,\n\ndanke für das Angebot zur Phase 2. Herr Petersen und ich haben es gestern gelesen. Können wir den Research-Teil gemeinsam durchgehen? Wir sind nicht sicher, ob wir wieder fünf Interviews brauchen.\n\nViele Grüße\nKatrin Vogt",
        "Hallo Frau Vogt,\n\ngern. Donnerstag um 10 Uhr passt mir. Ich zeige Ihnen, wo drei Interviews reichen würden und was dabei wegfiele.\n\nViele Grüße\nMax Bergmann",
        "Dann Donnerstag um 10 Uhr. Herr Petersen ist auch dabei.",
      ],
    },
    brightpathKickoff: {
      messages: [
        "Hallo Max! Tobias und ich halten uns Dienstagvormittag für den Kick-off frei. Passt dir 9:30 Uhr?",
        "Hallo Miriam, 9:30 Uhr passt. Die Agenda schicke ich dir am Freitag.",
        "Super. Können wir uns auch die Ergebnisse der alten Onboarding-Umfrage ansehen? Tobias hat sie gefunden.",
      ],
    },
    fernhillInquiry: {
      subject: "Anfrage: UX für unseren Tarifvergleich",
      messages: [
        "Sehr geehrter Herr Bergmann,\n\nüber eine Kollegin bei der Wiesental Versicherung sind wir auf Ihr Portfolio gestoßen. Auf unserem Tarifvergleich brechen viele Besucher im zweiten Schritt ab. Wir wünschen uns einen Blick von außen und eine Neugestaltung.\n\nHätten Sie in den nächsten zwei Monaten Kapazität?\n\nMit freundlichen Grüßen\nSebastian Ott\nSonnenhang Energie",
        "Sehr geehrter Herr Ott,\n\nvielen Dank für Ihre Anfrage. Ja, ich kann in der zweiten Hälfte des nächsten Monats beginnen. Bevor ich einen Umfang vorschlage: Könnten Sie mir die aktuelle Seite und die Abbruchquoten pro Schritt schicken?\n\nMit freundlichen Grüßen\nMax Bergmann",
      ],
    },
    meadowQuestions: {
      subject: "Angebot Schadenmeldung – Rückfragen",
      messages: [
        "Hallo Herr Bergmann,\n\nunsere Rechtsabteilung möchte das neue Formular prüfen, bevor es live geht. Können Sie in der zweiten Woche eine Abstimmungsrunde mit ihr einplanen?\n\nDanke und viele Grüße\nJulia Kramer",
        "Hallo Frau Kramer,\n\nselbstverständlich. Ich nehme in Woche zwei eine Abstimmungsrunde mit der Rechtsabteilung auf und verschiebe den Usability-Test in Woche drei. Das angepasste Angebot schicke ich Ihnen morgen.\n\nViele Grüße\nMax Bergmann",
      ],
    },
    corvidCheckIn: {
      subject: "Dashboard Disposition – erste Screens",
      messages: [
        "Hallo Herr Brandt,\n\ndie ersten Screens für die Disposition sind fertig. Könnten Sie und Herr Weiß sie sich bis Donnerstag ansehen? Ihr Feedback zur Kartenansicht hätte ich gern, bevor ich weitermache.\n\nViele Grüße\nMax Bergmann",
        "Hallo Herr Bergmann,\n\ndanke, das sieht vielversprechend aus. Herr Weiß ist bis Mittwoch unterwegs, unser Feedback kommt deshalb am Donnerstag.\n\nViele Grüße\nStefan Brandt",
      ],
    },
    quillScope: {
      subject: "Prototyp Onboarding – nächster Schritt",
      messages: [
        "Hallo Herr Bergmann,\n\nschön, dass wir letzte Woche gesprochen haben. Bevor wir zusagen, möchten wir den Umfang klären: nur die Registrierung oder auch die erste Kontoverbindung?\n\nViele Grüße\nNina Hartmann",
        "Hallo Frau Hartmann,\n\nich würde Registrierung und erste Kontoverbindung zusammen angehen, weil die meisten Nutzer genau dazwischen abspringen. Sollen wir das am Montag kurz telefonisch klären?\n\nViele Grüße\nMax Bergmann",
      ],
    },
  },
  inbox: {
    jennaReturn: {
      messages: [
        "Hallo Frau Lorenz, ich hoffe, die Budgetrunde ist gut gelaufen. Falls die Fahrgast-App wieder auf den Tisch kommt, helfe ich gern, auch mit kleinerem Umfang.",
        "Hallo Herr Bergmann, lustiger Zufall. Das Budget steht, aber nur bei etwa der Hälfte dessen, was wir letzten Monat besprochen haben. Würde ein kleinerer Umfang für Sie gehen?",
        "Ja. Ich würde mit dem Buchungsablauf anfangen und den Rest in eine zweite Runde legen. In welcher Größenordnung liegen Sie?",
        "Bei etwa 9.000 €. Können wir Donnerstag sprechen? Ich bringe unsere Produktdesignerin mit, dann lernen Sie sich kennen.",
      ],
    },
    kevinAccessibility: {
      messages: [
        "Guten Tag Herr Bergmann, Julia Kramer hat Ihr Barrierefreiheits-Review des Kundenbereichs erwähnt. Könnten Sie mir die kurze Zusammenfassung schicken?",
        "Guten Tag Herr Seidel, gern. Ich schicke Ihnen morgen die Zusammenfassung auf einer Seite: fünf umgesetzte Korrekturen, zwei noch offen.",
        "Prima, danke. Ich möchte sie der Rechtsabteilung vor der Abstimmungsrunde zum Formular zeigen. Könnten Sie in Woche zwei bei der Runde dabei sein?",
      ],
    },
    ninaCall: {
      messages: [
        "Guten Tag Herr Bergmann, danke für die klare Mail. Montag passt für das Telefonat. Könnte unser CTO in der zweiten Hälfte dazukommen?",
        "Natürlich, Frau Hartmann. In der zweiten Hälfte geht es um die Kontoverbindung, da hilft sein Blick. Ich schicke eine Einladung für 11 Uhr.",
        "Super. Vorwarnung: Er ist skeptisch bei Prototypen.",
        "Gut, Skeptiker testen am besten. Ich bringe eine anklickbare Version der Registrierung mit.",
      ],
    },
    tomScope: {
      messages: [
        "Hallo Max, wie weit bist du mit dem Review der Mobile-App? Miriam fragt nach dem Zeitplan.",
        "Hallo Tobias, ich schreibe diese Woche zwei Varianten: 3 Tage für die Kernabläufe oder 5 Tage mit Nutzertests.",
        "Schön! Welche würdest du nehmen?",
        "Ehrlich gesagt die mit 5 Tagen. Tests mit echten Lehrkräften zeigen mehr als ein Review allein.",
        "Leuchtet ein. Was kosten die beiden ungefähr? Miriam möchte vor Donnerstag eine Zahl.",
      ],
    },
    alexNumbers: {
      messages: [
        "Hallo Andreas, für die Auffrischung des Planers würde ich gern erst die aktuelle Nutzung sehen. Kannst du mir die Abbruchzahlen pro Schritt schicken?",
        "Klar, ich suche sie gerade raus.",
        "62 % starten auf dem Smartphone eine Planung, nur 21 % schließen sie ab. Der größte Abbruch ist die Datumsauswahl in Schritt 2.",
        "Danke Andreas, das hilft sehr. Eine Datumsauswahl, die Leute verliert, lässt sich meist gut beheben. Ich schicke dir bis Freitag einen kurzen Plan mit Verbesserungen und einem Preis.",
      ],
    },
    danJobList: {
      messages: [
        "Herr Bergmann, Herr Weiß ist ab Mittwoch zurück. Passt Donnerstag um 11 Uhr für das Feedbackgespräch?",
        "Donnerstag um 11 Uhr passt. Ich zeige die Kartenansicht und die neue Auftragsliste.",
        "Prima. Eine Bitte: Könnte die Auftragsliste den nächsten Halt des Fahrers zeigen?",
        "Ja, das steht schon auf meiner Liste. Bis Donnerstag.",
      ],
    },
    lauraReferral: {
      messages: [
        "Hallo Herr Bergmann, ich habe Ihre Daten an Sebastian Ott von Sonnenhang Energie weitergegeben. Er braucht UX-Hilfe für den Tarifvergleich. Hoffentlich ist das in Ordnung!",
        "Hallo Frau Kramer, mehr als in Ordnung, vielen Dank! Ich halte nach seiner Mail Ausschau.",
        "Er ist nett, hat es aber eilig :)",
        "Notiert :) Und die Aktualisierung zum Angebot Schadenmeldung schicke ich Ihnen diese Woche.",
      ],
    },
    chrisShiftView: {
      subject: "Schichtansicht: Feedback",
      messages: [
        "Hallo Herr Weiß,\n\nich habe die Schichtansicht zu den Screens der Disposition hinzugefügt. Könnten Sie mir nach Ihrer Rückkehr sagen, ob die Wochenübersicht für Ihre Disponenten funktioniert?\n\nViele Grüße\nMax Bergmann",
        "Hallo Herr Bergmann,\n\nich bin früher zurück als geplant, hier deshalb schon vor Donnerstag mein Feedback. Die Wochenübersicht ist klar. Zwei Dinge: Doppelbuchungen sollten rot erscheinen, und die Filter sollten beim Tageswechsel erhalten bleiben. Das stört die Disponenten am meisten.\n\nKönnen Sie mir bis Freitag sagen, was im aktuellen Umfang möglich ist?\n\nViele Grüße\nChristian Weiß",
        "Hallo Herr Weiß,\n\nvielen Dank, das hilft sehr. Beides passt in den aktuellen Umfang: Doppelbuchungen in Rot sind schnell gemacht, und die Filter bleiben beim Tageswechsel erhalten. Aktualisierte Screens schicke ich Ihnen am Montag.\n\nViele Grüße\nMax Bergmann",
      ],
    },
    marcusDatePickers: {
      subject: "Audit des Designsystems: Datumsauswahlen",
      messages: [
        "Hallo Herr Bergmann,\n\nich habe Ihre Ergebnisse gelesen. Welche der drei Datumsauswahlen würden Sie behalten? Wir führen sie lieber in einem Sprint zusammen, als es auf drei zu verteilen.\n\nViele Grüße\nJan Petersen",
        "Hallo Herr Petersen,\n\nich würde die aus den Berichtsfiltern behalten. Sie hat die beste Tastaturbedienung und die klarste Bereichsauswahl. Eine kurze Empfehlung mit Screenshots ergänze ich bis Freitag in den Ergebnissen.\n\nViele Grüße\nMax Bergmann",
        "Hallo Herr Bergmann,\n\nklingt gut. Könnten Sie außerdem auflisten, welche Screens welche Auswahl nutzen? Dann kann ich den Aufwand schätzen.\n\nViele Grüße\nJan Petersen",
        "Hallo Herr Petersen,\n\ngern. Die Tabelle mit den Namen der Screens kommt in den Bericht.\n\nViele Grüße\nMax Bergmann",
      ],
    },
    rachelKickoff: {
      subject: "Kick-off-Workshop: Agenda und Interviewtermine",
      messages: [
        "Hallo Miriam,\n\nhier die Agenda für den Kick-off am Dienstag: 9:30 Uhr Ziele und Erfolgsmaße, 10:30 Uhr die alte Onboarding-Umfrage, 11:30 Uhr Plan für die vier Interviews mit Lehrkräften. Sag mir, wenn noch jemand dazukommen soll.\n\nViele Grüße\nMax",
        "Hallo Max,\n\nsieht gut aus. Können wir mit den Umfrageergebnissen anfangen? Tobias hat weitere Daten gefunden. Und können die Interviews nach 15 Uhr bleiben? Dann haben die Lehrkräfte Zeit.\n\nMiriam",
        "Hallo Miriam,\n\nklar, erst die Umfrage. Die Interviews liegen alle zwischen 15 und 16:30 Uhr, Montag bis Donnerstag, wie im Plan.\n\nViele Grüße\nMax",
        "Perfekt. Tobias bringt den Export der Umfrage am Dienstag mit. Kannst du uns vorher den Interviewleitfaden schicken, damit wir ihn ansehen können?\n\nMiriam",
      ],
    },
    priyaTestimonial: {
      subject: "Kurzes Zitat für meine Website",
      messages: [
        "Hallo Frau Vogt,\n\nwären Sie damit einverstanden, dass ich ein kurzes Zitat von Ihnen auf meiner Website verwende? Zwei, drei Sätze reichen völlig.\n\nViele Grüße\nMax Bergmann",
        "Hallo Herr Bergmann,\n\ngern. Wie wäre es hiermit: „Max hat unser Dashboard auch für Leute verständlich gemacht, die Analysen nie mochten. Er hat die Forschung selbst gemacht, und das Redesign hat unsere Supportanfragen halbiert.“ Kürzen Sie es gern.\n\nViele Grüße\nKatrin Vogt",
        "Hallo Frau Vogt,\n\nvielen Dank, das freut mich sehr. Ich übernehme es unverändert und schicke Ihnen die Seite, bevor sie online geht.\n\nViele Grüße\nMax Bergmann",
      ],
    },
  },
  notes: {
    deals: {
      tidewaterDashboard:
        "Zusammenfassung von Claude nach dem Gespräch am Dienstag:\n- Katrin Vogt und Jan Petersen haben das Angebot gelesen und sind mit dem Preis einverstanden.\n- Sie möchten drei statt fünf Interviews: Die Forschung sinkt auf 3 Tage (2.700 €) und die Summe auf 13 Tage (12.200 €).\n- Jan Petersen braucht vor der Zusage eine Aufwandsschätzung seines Teams.\n- Nächster Schritt: Forschung und Gestaltung am Donnerstag um 10 Uhr gemeinsam durchgehen.",
      fernhillTariff:
        "Entwurf von ChatGPT aus dem Briefing:\n- Problem: Nur 38 % machen in Schritt 2 (Jahresverbrauch) weiter, und 7.400 Besucher kommen dorthin.\n- Grober Plan: 2 Tage Forschung mit vier Interviews (1.800 €) und 4 Tage Gestaltung (3.800 €), zusammen 5.600 € und damit im Budget von etwa 6.000 €.\n- Offene Fragen: Zugang zur aktuellen Seite und ihren Zugriffszahlen und wer das Ergebnis umsetzt.",
    } as Partial<Record<DealKey, string>>,
    organizations: {
      atlas:
        "Bereinigt von Codex (Skriptlauf auf dem CSV-Export meiner alten Kundentabelle):\n- Website und Adresse in Kiel aus Zeile 14 ergänzt.\n- Carina Lorenz verknüpft und eine doppelte Kontaktzeile entfernt.\n- Kein anderer Datensatz wurde geändert.",
    } as Partial<Record<OrganizationKey, string>>,
    tasks: {
      replySam:
        "Aufgabe von Claude aus der E-Mail von Sebastian Ott angelegt:\n- Sebastian Ott fragt nach Kapazität in den nächsten zwei Monaten für den Tarifvergleich.\n- Mögliche Starts: der Montag nach der Abgabe bei Rabe (zwei Tage pro Woche) oder der Montag nach der Abgabe des Hafenblick-Audits (drei Tage pro Woche).\n- Die Antwort im Verlauf ist ein Entwurf; es wurde nichts gesendet.",
    } as Partial<Record<TaskKey, string>>,
  },
  agents: {
    company: "Feldmark Produktdesign",
    records: "Kunden, Anfragen und Projekte",
    mate: "Mate beantwortet Fragen zu meiner Woche, macht aus einem Briefing eine Anfrage, legt Aufgaben aus E-Mails an und speichert auf Wunsch Antwortentwürfe.",
    claude:
      "Claude schreibt die Zusammenfassung eines Gesprächs in die Notizen der Anfrage und skizziert aus meinen Tagessätzen und Konditionen ein erstes Angebot.",
    chatgpt:
      "ChatGPT liest ein Briefing und skizziert den Umfang mit Tagen und Honorar, das ich prüfe, bevor etwas rausgeht.",
    codex:
      "Codex führt Skripte auf meinen Daten aus: Er importiert meine alte Kundentabelle, führt doppelte Kontakte zusammen und exportiert die Projekthonorare für meine Buchhaltung.",
    followUp:
      "„Jeden Morgen Nachfass-Entwürfe für fällige Anfragen“ läuft werktags um 8:00 Uhr. Sie liest die Anfragen, deren Datum nächster Schritt heute oder früher liegt, und speichert einen kurzen Nachfass-Entwurf, wenn der Kontakt eine E-Mail-Adresse hat. Die Entwürfe warten im Posteingang auf meine Prüfung; die Automatisierung sendet nie etwas und ändert weder Phase noch Datum.",
  },
  mateRecords: {
    title: "Projekt nach der Zusage von Lernpfad",
    question:
      "Miriam hat das Onboarding zugesagt. Setze die Anfrage auf Zugesagt und lege das Projekt an: 11 Tage zu 900 €, Start in zwei Tagen, Abgabe in etwa sieben Wochen.",
    answer:
      "Erledigt.\n\n- **Anfrage:** Das Onboarding für Lehrkräfte bei Lernpfad ist von Angebot gesendet auf **Zugesagt** gesetzt.\n- **Projekt:** Ich habe das Onboarding für Lehrkräfte für Lernpfad Bildung angelegt und mit der Anfrage verknüpft. 11 Tage zu 900 € ergeben ein Honorar von **9.900 €**; es startet in zwei Tagen, die Abgabe ist in sieben Wochen.\n- **Kunde:** Lernpfad Bildung bleibt *Laufend*, und den nächsten Schritt habe ich auf „Kick-off-Workshop zum Onboarding“ gesetzt.\n\nDas Honorar wird aus Tagessatz und Tagen berechnet, deshalb habe ich nur diese beiden eingetragen. An Miriam habe ich nichts geschrieben; wenn du eine Dankesnachricht möchtest, sag Bescheid, dann speichere ich sie als Entwurf.",
  },
};

const ORGANIZATION_FACTS: Record<
  OrganizationKey,
  {
    relationship: string;
    since?: number;
    next?: number;
    createdDaysAgo: number;
    history?: Array<{ daysAgo: number; relationship: string }>;
  }
> = {
  tidewater: { relationship: "ongoing", since: -540, next: 3, createdDaysAgo: 545 },
  brightpath: {
    relationship: "ongoing",
    since: -420,
    next: 5,
    createdDaysAgo: 425,
    history: [{ daysAgo: 300, relationship: "new" }],
  },
  corvid: { relationship: "occasional", since: -110, next: 4, createdDaysAgo: 115 },
  meadow: { relationship: "occasional", since: -290, next: 1, createdDaysAgo: 305 },
  quill: { relationship: "new", next: 4, createdDaysAgo: 20 },
  fernhill: { relationship: "new", next: 1, createdDaysAgo: 2 },
  atlas: { relationship: "new", createdDaysAgo: 92 },
  juniper: { relationship: "occasional", since: -760, next: 6, createdDaysAgo: 400 },
};

const CONTACT_FACTS: Record<
  ContactKey,
  { organization: OrganizationKey; createdDaysAgo: number; whatsapp?: boolean; linkedin?: boolean }
> = {
  priya: { organization: "tidewater", createdDaysAgo: 540 },
  marcus: { organization: "tidewater", createdDaysAgo: 200 },
  rachel: { organization: "brightpath", createdDaysAgo: 420, whatsapp: true },
  tom: { organization: "brightpath", createdDaysAgo: 30 },
  dan: { organization: "corvid", createdDaysAgo: 112 },
  chris: { organization: "corvid", createdDaysAgo: 100 },
  laura: { organization: "meadow", createdDaysAgo: 302 },
  kevin: { organization: "meadow", createdDaysAgo: 24, linkedin: true },
  nina: { organization: "quill", createdDaysAgo: 19, linkedin: true },
  sam: { organization: "fernhill", createdDaysAgo: 2 },
  jenna: { organization: "atlas", createdDaysAgo: 90, linkedin: true },
  alex: { organization: "juniper", createdDaysAgo: 400 },
};

type DealFacts = {
  organization: OrganizationKey;
  contacts: ContactKey[];
  stage: string;
  value: number;
  workType: string;
  source: string;
  createdDaysAgo: number;
  decision: number;
  next?: number;
  /** Stage changes as `[daysAgo, previous stage]`, oldest first. */
  moves?: Array<[number, string]>;
};

const DEAL_FACTS: Record<DealKey, DealFacts> = {
  tidewaterDashboard: {
    organization: "tidewater",
    contacts: ["priya", "marcus"],
    stage: "proposal",
    value: 14000,
    workType: "productDesign",
    source: "repeat",
    createdDaysAgo: 40,
    decision: 14,
    next: 9,
    moves: [
      [30, "inquiry"],
      [8, "firstCall"],
    ],
  },
  tidewaterDesignSystem: {
    organization: "tidewater",
    contacts: ["priya"],
    stage: "won",
    value: 11400,
    workType: "designSystem",
    source: "repeat",
    createdDaysAgo: 60,
    decision: -28,
    moves: [
      [50, "inquiry"],
      [42, "firstCall"],
      [28, "proposal"],
    ],
  },
  brightpathOnboarding: {
    organization: "brightpath",
    contacts: ["rachel", "tom"],
    stage: "won",
    value: 9900,
    workType: "productDesign",
    source: "repeat",
    createdDaysAgo: 35,
    decision: -8,
    moves: [
      [28, "inquiry"],
      [18, "firstCall"],
      [8, "proposal"],
    ],
  },
  brightpathMobile: {
    organization: "brightpath",
    contacts: ["tom"],
    stage: "firstCall",
    value: 4200,
    workType: "review",
    source: "repeat",
    createdDaysAgo: 12,
    decision: 20,
    next: 8,
    moves: [[5, "inquiry"]],
  },
  corvidDispatch: {
    organization: "corvid",
    contacts: ["dan", "chris"],
    stage: "won",
    value: 9000,
    workType: "productDesign",
    source: "repeat",
    createdDaysAgo: 45,
    decision: -27,
    moves: [
      [38, "inquiry"],
      [32, "firstCall"],
      [27, "proposal"],
    ],
  },
  meadowClaims: {
    organization: "meadow",
    contacts: ["laura", "kevin"],
    stage: "proposal",
    value: 11500,
    workType: "productDesign",
    source: "repeat",
    createdDaysAgo: 25,
    decision: 10,
    next: -2,
    moves: [
      [20, "inquiry"],
      [9, "firstCall"],
    ],
  },
  meadowPortal: {
    organization: "meadow",
    contacts: ["laura"],
    stage: "lost",
    value: 7800,
    workType: "productDesign",
    source: "repeat",
    createdDaysAgo: 150,
    decision: -95,
    moves: [
      [142, "inquiry"],
      [120, "firstCall"],
      [95, "proposal"],
    ],
  },
  quillOnboarding: {
    organization: "quill",
    contacts: ["nina"],
    stage: "firstCall",
    value: 7000,
    workType: "productDesign",
    source: "referral",
    createdDaysAgo: 18,
    decision: 25,
    next: 13,
    moves: [[7, "inquiry"]],
  },
  fernhillTariff: {
    organization: "fernhill",
    contacts: ["sam"],
    stage: "inquiry",
    value: 6000,
    workType: "research",
    source: "referral",
    createdDaysAgo: 2,
    decision: 30,
    next: 0,
  },
  atlasRider: {
    organization: "atlas",
    contacts: ["jenna"],
    stage: "lost",
    value: 18000,
    workType: "productDesign",
    source: "network",
    createdDaysAgo: 90,
    decision: -40,
    moves: [
      [80, "inquiry"],
      [60, "firstCall"],
      [40, "proposal"],
    ],
  },
  juniperRefresh: {
    organization: "juniper",
    contacts: ["alex"],
    stage: "inquiry",
    value: 3500,
    workType: "review",
    source: "repeat",
    createdDaysAgo: 6,
    decision: 30,
    next: 10,
  },
};

const PROJECT_FACTS: Record<
  ProjectKey,
  {
    client: OrganizationKey;
    inquiry?: DealKey;
    status: string;
    dayRate: number;
    days: number;
    start: number;
    deadline: number;
    createdDaysAgo: number;
    /** Status changes as `[daysAgo, previous status]`, oldest first. */
    moves: Array<[number, string]>;
  }
> = {
  tidewaterAudit: {
    client: "tidewater",
    inquiry: "tidewaterDesignSystem",
    status: "inProgress",
    dayRate: 950,
    days: 12,
    start: -20,
    deadline: 25,
    createdDaysAgo: 27,
    moves: [[20, "planned"]],
  },
  brightpathOnboardingFlow: {
    client: "brightpath",
    inquiry: "brightpathOnboarding",
    status: "inProgress",
    dayRate: 900,
    days: 11,
    start: -6,
    deadline: 40,
    createdDaysAgo: 8,
    moves: [[6, "planned"]],
  },
  corvidDispatchDesign: {
    client: "corvid",
    inquiry: "corvidDispatch",
    status: "waiting",
    dayRate: 900,
    days: 10,
    start: -25,
    deadline: 10,
    createdDaysAgo: 27,
    moves: [
      [25, "planned"],
      [3, "inProgress"],
    ],
  },
  juniperCheckout: {
    client: "juniper",
    status: "done",
    dayRate: 850,
    days: 6,
    start: -60,
    deadline: -30,
    createdDaysAgo: 65,
    moves: [
      [60, "planned"],
      [30, "inProgress"],
    ],
  },
  meadowAccessibility: {
    client: "meadow",
    status: "done",
    dayRate: 850,
    days: 5,
    start: -100,
    deadline: -80,
    createdDaysAgo: 105,
    moves: [
      [100, "planned"],
      [80, "inProgress"],
    ],
  },
  brightpathQuiz: {
    client: "brightpath",
    status: "billed",
    dayRate: 950,
    days: 8,
    start: -150,
    deadline: -110,
    createdDaysAgo: 155,
    moves: [
      [150, "planned"],
      [110, "inProgress"],
      [100, "done"],
    ],
  },
};

const TASK_FACTS: Record<
  TaskKey,
  {
    status: string;
    due: number;
    deal?: DealKey;
    organization?: OrganizationKey;
    contact?: ContactKey;
    createdDaysAgo: number;
    done?: number;
  }
> = {
  walkthroughPrep: { status: "open", due: 2, deal: "tidewaterDashboard", contact: "priya", createdDaysAgo: 5 },
  scopeOptions: { status: "inProgress", due: 2, deal: "brightpathMobile", contact: "tom", createdDaysAgo: 4 },
  kickoffAgenda: { status: "open", due: 4, deal: "brightpathOnboarding", contact: "rachel", createdDaysAgo: 6 },
  followUpLaura: { status: "open", due: -3, deal: "meadowClaims", contact: "laura", createdDaysAgo: 3 },
  replySam: { status: "inProgress", due: 0, deal: "fernhillTariff", contact: "sam", createdDaysAgo: 1 },
  reviewQuillScreens: { status: "open", due: 3, deal: "quillOnboarding", contact: "nina", createdDaysAgo: 2 },
  testimonial: { status: "done", due: -10, organization: "tidewater", contact: "priya", createdDaysAgo: 30, done: 9 },
  corvidCheckIn: { status: "open", due: -5, organization: "corvid", contact: "dan", createdDaysAgo: 20 },
};

const INBOX_PLANS: ReadonlyArray<InboxThreadPlan & { key: InboxKey }> = [
  {
    key: "jennaReturn",
    account: "linkedin",
    with: ["jenna"],
    state: "unread",
    latestMinutesAgo: 25,
    speakers: ["self", "jenna", "self", "jenna"],
    links: ["deal:atlasRider", "organization:atlas"],
  },
  {
    key: "kevinAccessibility",
    account: "linkedin",
    with: ["kevin"],
    state: "open",
    latestMinutesAgo: 300,
    speakers: ["kevin", "self", "kevin"],
    links: ["deal:meadowClaims", "organization:meadow"],
  },
  {
    key: "ninaCall",
    account: "linkedin",
    with: ["nina"],
    state: "open",
    latestMinutesAgo: 1300,
    speakers: ["nina", "self", "nina", "self"],
    links: ["deal:quillOnboarding", "organization:quill"],
  },
  {
    key: "tomScope",
    account: "whatsapp",
    with: ["tom"],
    state: "open",
    latestMinutesAgo: 130,
    speakers: ["tom", "self", "tom", "self", "tom"],
    links: ["deal:brightpathMobile", "organization:brightpath"],
  },
  {
    key: "alexNumbers",
    account: "whatsapp",
    with: ["alex"],
    state: "unread",
    latestMinutesAgo: 70,
    speakers: ["self", "alex", "alex", "self"],
    draft: true,
    links: ["deal:juniperRefresh", "organization:juniper"],
  },
  {
    key: "danJobList",
    account: "whatsapp",
    with: ["dan"],
    state: "open",
    latestMinutesAgo: 2000,
    speakers: ["dan", "self", "dan", "self"],
    links: ["deal:corvidDispatch", "project:corvidDispatchDesign"],
  },
  {
    key: "lauraReferral",
    account: "whatsapp",
    with: ["laura"],
    state: "open",
    latestMinutesAgo: 5000,
    speakers: ["laura", "self", "laura", "self"],
    links: ["organization:meadow", "deal:fernhillTariff"],
  },
  {
    key: "chrisShiftView",
    account: "google",
    with: ["chris"],
    state: "open",
    latestMinutesAgo: 230,
    speakers: ["self", "chris", "self"],
    draft: true,
    links: ["project:corvidDispatchDesign", "organization:corvid"],
  },
  {
    key: "marcusDatePickers",
    account: "google",
    with: ["marcus"],
    state: "open",
    latestMinutesAgo: 3600,
    speakers: ["marcus", "self", "marcus", "self"],
    links: ["project:tidewaterAudit", "organization:tidewater"],
  },
  {
    key: "rachelKickoff",
    account: "google",
    with: ["rachel"],
    state: "open",
    latestMinutesAgo: 2200,
    speakers: ["self", "rachel", "self", "rachel"],
    links: ["deal:brightpathOnboarding", "project:brightpathOnboardingFlow"],
  },
  {
    key: "priyaTestimonial",
    account: "google",
    with: ["priya"],
    state: "open",
    latestMinutesAgo: 12960,
    speakers: ["self", "priya", "self"],
    links: ["organization:tidewater"],
  },
];

function mailbox(name: string): string {
  return name
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z]/g, "");
}

function organizationOf(facts: { organization?: OrganizationKey; deal?: DealKey }): OrganizationKey | undefined {
  return facts.organization ?? (facts.deal ? DEAL_FACTS[facts.deal].organization : undefined);
}

const AGENT_EDITS: Record<string, AgentAppName> = {
  "deal:tidewaterDashboard": "Claude",
  "task:replySam": "Claude",
  "deal:fernhillTariff": "ChatGPT",
  "organization:atlas": "Codex",
};

export default defineSolution<Strings>({
  id: "freelancers",
  strings: { en, de, es, pt, pl, nl },
  story: {
    en: { currency: "USD", timeZone: "America/New_York" },
    de: { currency: "EUR", timeZone: "Europe/Berlin" },
    es: { currency: "EUR", timeZone: "Europe/Madrid" },
    pt: { currency: "BRL", timeZone: "America/Sao_Paulo" },
    pl: { currency: "PLN", timeZone: "Europe/Warsaw" },
    nl: { currency: "EUR", timeZone: "Europe/Amsterdam" },
  },
  build: (t, locale) => {
    const phone = (index: number) => phoneNumber(t.phones.mobile, index);
    const open = ["inquiry", "firstCall", "proposal"];
    const label = <K extends string>(
      options: Record<K, string>,
      colors: Record<K, "default" | "secondary" | "destructive" | "success" | "warning" | "info">,
    ) => (Object.keys(options) as K[]).map((key) => ({ key, label: options[key], color: colors[key] }));

    const organization: RecordSpec[] = ORGANIZATIONS.map((key) => {
      const facts = ORGANIZATION_FACTS[key];
      const [name, city, domain, nextAction] = t.organizations[key];
      const [street, postalCode, region, lat, lon] = t.addresses[key];
      const notes = t.notes.organizations[key];
      return {
        key,
        values: {
          name,
          relationship: facts.relationship,
          ...(notes ? { notes } : {}),
          address: address({
            street,
            postalCode,
            city,
            ...(region ? { region } : {}),
            countryCode: t.countryCode,
            lat,
            lon,
          }),
          website: `https://${domain}`,
          ...(facts.since === undefined ? {} : { clientSince: day(facts.since) }),
          ...(facts.next === undefined ? {} : { nextAction, nextActionDate: day(facts.next) }),
        },
        owner: "maxBergmann",
        channels: { email: `hello@${domain}` },
        createdDaysAgo: facts.createdDaysAgo,
        ...(facts.history
          ? {
              history: facts.history.map((change) => ({
                daysAgo: change.daysAgo,
                previous: { relationship: change.relationship },
              })),
            }
          : {}),
      };
    });
    const contact: RecordSpec[] = CONTACTS.map((key, index) => {
      const facts = CONTACT_FACTS[key];
      const [firstName, lastName, jobTitle] = t.contacts[key];
      const domain = t.organizations[facts.organization][2];
      const mobile = phone(index);
      const handle = `${mailbox(firstName)}-${mailbox(lastName)}`;
      return {
        key,
        values: { firstName, lastName, jobTitle },
        links: { "contact.organizations": facts.organization },
        owner: "maxBergmann",
        channels: {
          email: `${mailbox(firstName)}.${mailbox(lastName)}@${domain}`,
          phone: mobile,
          ...(facts.linkedin
            ? { linkedin: `${handle}.linkedin.example`, linkedinUrl: `https://linkedin.example/in/${handle}` }
            : {}),
        },
        createdDaysAgo: facts.createdDaysAgo,
      };
    });
    const deal: RecordSpec[] = DEALS.map((key) => {
      const facts = DEAL_FACTS[key];
      const [name, nextAction] = t.deals[key];
      const notes = t.notes.deals[key];
      return {
        key,
        values: {
          name,
          ...(notes ? { notes } : {}),
          stage: facts.stage,
          totalValue: facts.value,
          workType: facts.workType,
          source: facts.source,
          decisionDate: day(facts.decision),
          ...(facts.next === undefined ? {} : { nextAction, nextActionDate: day(facts.next) }),
        },
        links: { "deal.organizations": facts.organization, "deal.contacts": facts.contacts },
        owner: "maxBergmann",
        createdDaysAgo: facts.createdDaysAgo,
        ...(facts.moves
          ? { history: facts.moves.map(([daysAgo, previous]) => ({ daysAgo, previous: { stage: previous } })) }
          : {}),
      };
    });
    const project: RecordSpec[] = PROJECTS.map((key) => {
      const facts = PROJECT_FACTS[key];
      return {
        key,
        values: {
          name: t.projects[key],
          status: facts.status,
          dayRate: facts.dayRate,
          days: facts.days,
          start: day(facts.start),
          deadline: day(facts.deadline),
        },
        links: {
          "project.client": facts.client,
          ...(facts.inquiry ? { "project.inquiry": facts.inquiry } : {}),
        },
        owner: "maxBergmann",
        createdDaysAgo: facts.createdDaysAgo,
        history: facts.moves.map(([daysAgo, previous]) => ({ daysAgo, previous: { status: previous } })),
      };
    });
    const task: RecordSpec[] = TASKS.map((key) => {
      const facts = TASK_FACTS[key];
      const organizationKey = organizationOf(facts);
      const notes = t.notes.tasks[key];
      return {
        key,
        values: { name: t.tasks[key], status: facts.status, dueDate: day(facts.due), ...(notes ? { notes } : {}) },
        links: {
          ...(facts.deal ? { "task.deals": facts.deal } : {}),
          ...(organizationKey ? { "task.organizations": organizationKey } : {}),
          ...(facts.contact ? { "task.contacts": facts.contact } : {}),
        },
        owner: "maxBergmann",
        createdDaysAgo: facts.createdDaysAgo,
        ...(facts.done === undefined ? {} : { history: [{ daysAgo: facts.done, previous: { status: "open" } }] }),
      };
    });

    const file = (
      key: Exclude<keyof Strings["files"], "interviews">,
      record: string,
      kind: FileSpec["kind"],
      uploadedDaysAgo: number,
    ): FileSpec => ({
      key,
      record,
      field: record.startsWith("deal:") ? "deal.brief" : "project.files",
      name: t.files[key].name,
      kind,
      lines: t.files[key].lines,
      uploadedDaysAgo,
    });
    const thread = t.threads;
    const routine = t.routines;
    return {
      valueLabels: { value: t.fields.dealValue, weighted: t.fields.weightedValue },
      companyName: t.company,
      lists: (["organization", "contact", "deal", "project", "task"] as const).map((key) => ({
        key,
        label: t.lists[key][0],
        pluralLabel: t.lists[key][1],
        description: t.lists[key][2],
        icon: { organization: "building", contact: "contact", deal: "handshake", project: "briefcase", task: "check" }[
          key
        ],
      })),
      fields: [
        {
          key: "organization.relationship",
          label: t.fields.relationship,
          type: "select",
          options: label(t.options.relationship, { ongoing: "success", occasional: "info", new: "warning" }),
        },
        { key: "organization.clientSince", label: t.fields.clientSince, type: "date" },
        { key: "organization.nextAction", label: t.fields.nextAction, type: "text" },
        { key: "organization.nextActionDate", label: t.fields.nextActionDate, type: "date" },
        {
          key: "organization.totalFees",
          label: t.fields.totalFees,
          type: "currency",
          formula: { kind: "rollupSum", relation: "project.client", field: "project.fee" },
        },
        { key: "organization.address", label: t.fields.address, type: "address" },
        { key: "organization.website", label: t.fields.website, type: "url" },
        { key: "contact.jobTitle", label: t.fields.jobTitle, type: "text" },
        {
          key: "deal.workType",
          label: t.fields.workType,
          type: "select",
          options: label(t.options.workType, {
            research: "info",
            productDesign: "success",
            designSystem: "secondary",
            review: "warning",
          }),
        },
        {
          key: "deal.source",
          label: t.fields.source,
          type: "select",
          options: label(t.options.source, {
            repeat: "success",
            referral: "info",
            website: "secondary",
            network: "warning",
          }),
        },
        { key: "deal.decisionDate", label: t.fields.decisionDate, type: "date" },
        { key: "deal.nextAction", label: t.fields.nextAction, type: "text" },
        { key: "deal.nextActionDate", label: t.fields.nextActionDate, type: "date" },
        { key: "deal.brief", label: t.fields.brief, type: "file" },
        {
          key: "project.status",
          label: t.fields.projectStatus,
          type: "select",
          options: label(t.options.projectStatus, {
            planned: "secondary",
            inProgress: "info",
            waiting: "warning",
            done: "success",
            billed: "default",
          }),
        },
        { key: "project.dayRate", label: t.fields.dayRate, type: "currency" },
        { key: "project.days", label: t.fields.days, type: "number" },
        {
          key: "project.fee",
          label: t.fields.fee,
          type: "currency",
          formula: { kind: "product", left: "project.dayRate", right: "project.days" },
        },
        { key: "project.start", label: t.fields.start, type: "date" },
        { key: "project.deadline", label: t.fields.deadline, type: "date" },
        { key: "project.files", label: t.fields.files, type: "file" },
        { key: "task.dueDate", label: t.fields.dueDate, type: "date" },
      ],
      stages: [
        { key: "inquiry", label: t.stages.inquiry, color: "secondary", probability: 10 },
        { key: "firstCall", label: t.stages.firstCall, color: "info", probability: 30 },
        { key: "proposal", label: t.stages.proposal, color: "warning", probability: 60 },
        { key: "won", label: t.stages.won, color: "success", probability: 100 },
        { key: "lost", label: t.stages.lost, color: "destructive", probability: 0 },
      ],
      relationships: [
        {
          key: "project.client",
          source: "project",
          target: "organization",
          sourceCardinality: "one",
          targetCardinality: "many",
        },
        {
          key: "project.inquiry",
          source: "project",
          target: "deal",
          sourceCardinality: "one",
          targetCardinality: "many",
        },
      ],
      records: agentEdited({ organization, contact, deal, project, task }, AGENT_EDITS),
      views: [
        {
          key: "clients",
          list: "organization",
          name: t.views.clients,
          mode: "table",
          columns: [
            "relationship",
            "nextAction",
            "nextActionDate",
            "totalFees",
            "clientSince",
            "contact.organizations",
          ],
          sort: { field: "nextActionDate", direction: "asc" },
        },
        {
          key: "inquiries",
          list: "deal",
          name: t.views.inquiries,
          mode: "board",
          groupBy: "stage",
          columns: ["totalValue", "deal.organizations", "nextActionDate"],
          filters: [{ field: "stage", notIn: ["lost"] }],
        },
        {
          key: "projects",
          list: "project",
          name: t.views.projects,
          mode: "board",
          groupBy: "status",
          columns: ["fee", "project.client", "deadline"],
        },
        {
          key: "nextActions",
          list: "deal",
          name: t.views.nextActions,
          mode: "table",
          columns: ["stage", "nextAction", "nextActionDate", "totalValue", "deal.organizations"],
          filters: [{ field: "stage", in: open }],
          sort: { field: "nextActionDate", direction: "asc" },
        },
        {
          key: "openTasks",
          list: "task",
          name: t.views.openTasks,
          mode: "table",
          columns: ["dueDate", "status", "task.deals", "task.organizations"],
          filters: [{ field: "status", notIn: ["done", "archived"] }],
          sort: { field: "dueDate", direction: "asc" },
        },
        {
          key: "calendar",
          list: "project",
          name: t.views.calendar,
          mode: "calendar",
          calendar: { date: "start", end: "deadline", color: "status", mode: "month" },
          columns: ["status", "project.client", "fee"],
        },
      ],
      dashboard: {
        widgets: [
          {
            kind: "kpi",
            title: t.widgets.openQuotes,
            list: "deal",
            aggregation: "sum",
            field: "totalValue",
            filters: [{ field: "stage", in: ["proposal"] }],
          },
          {
            kind: "kpi",
            title: t.widgets.running,
            list: "project",
            aggregation: "sum",
            field: "fee",
            filters: [{ field: "status", in: ["inProgress", "waiting"] }],
          },
          {
            kind: "kpi",
            title: t.widgets.fees,
            list: "project",
            aggregation: "sum",
            field: "fee",
            filters: [{ field: "start", withinDays: 365 }],
          },
          {
            kind: "kpi",
            title: t.widgets.overdueTasks,
            list: "task",
            aggregation: "count",
            filters: [
              { field: "status", notIn: ["done", "archived"] },
              { field: "dueDate", olderThanDays: 1 },
            ],
          },
          {
            kind: "chart",
            title: t.widgets.byStage,
            display: DisplayType.verticalBarChart,
            list: "deal",
            aggregation: "sum",
            field: "totalValue",
            groupBy: { field: "stage" },
            filters: [{ field: "stage", in: open }],
          },
          {
            kind: "calendar",
            title: t.widgets.nextActions,
            list: "deal",
            layout: "upcoming",
            date: "nextActionDate",
            days: 14,
            amount: "totalValue",
            filters: [{ field: "stage", in: open }],
          },
          {
            kind: "chart",
            title: t.widgets.byStatus,
            display: DisplayType.doughnutChart,
            list: "project",
            aggregation: "count",
            groupBy: { field: "status" },
          },
          {
            kind: "chart",
            title: t.widgets.feesByMonth,
            display: DisplayType.areaChart,
            list: "project",
            aggregation: "sum",
            field: "fee",
            groupBy: { month: "start" },
            filters: [{ field: "start", withinDays: 365 }],
          },
          {
            kind: "calendar",
            title: t.widgets.tasksMonth,
            list: "task",
            layout: "month",
            date: "dueDate",
            filters: [{ field: "status", notIn: ["done", "archived"] }],
          },
          {
            kind: "chart",
            title: t.widgets.byClient,
            display: DisplayType.horizontalBarChartWithLabels,
            list: "project",
            aggregation: "sum",
            field: "fee",
            groupBy: { relation: "project.client" },
          },
        ],
      },
      wiki: [
        {
          key: "guide",
          kind: "guide",
          title: t.wiki.guide.title,
          markdown: t.wiki.guide.markdown,
        },
        {
          key: "stages",
          kind: "knowledge",
          title: t.wiki.stages.title,
          markdown: t.wiki.stages.markdown,
          related: ["afterCall", "proposal", "rates", "agents", "prepare", "kickoff", "quiet", "guide"],
        },
        {
          key: "afterCall",
          kind: "procedure",
          title: t.wiki.afterCall.title,
          whenToUse: t.wiki.afterCall.whenToUse,
          markdown: t.wiki.afterCall.markdown,
          related: ["stages", "proposal", "brief", "guide"],
        },
        {
          key: "rates",
          kind: "knowledge",
          title: t.wiki.rates.title,
          markdown: t.wiki.rates.markdown,
          related: ["proposal", "estimate", "guide"],
        },
        { ...agentsPage(locale, t.agents), related: ["guide", "drafts"] },
        {
          key: "proposal",
          kind: "procedure",
          title: t.wiki.proposal.title,
          whenToUse: t.wiki.proposal.whenToUse,
          markdown: t.wiki.proposal.markdown,
          related: ["estimate", "quiet", "guide"],
        },
        {
          key: "prepare",
          kind: "procedure",
          title: t.wiki.prepare.title,
          whenToUse: t.wiki.prepare.whenToUse,
          markdown: t.wiki.prepare.markdown,
          related: ["guide"],
        },
        {
          key: "brief",
          kind: "knowledge",
          title: t.wiki.brief.title,
          markdown: t.wiki.brief.markdown,
          related: ["guide"],
        },
        {
          key: "estimate",
          kind: "knowledge",
          title: t.wiki.estimate.title,
          markdown: t.wiki.estimate.markdown,
          related: ["guide"],
        },
        {
          key: "kickoff",
          kind: "procedure",
          title: t.wiki.kickoff.title,
          whenToUse: t.wiki.kickoff.whenToUse,
          markdown: t.wiki.kickoff.markdown,
          related: ["guide"],
        },
        {
          key: "feedback",
          kind: "knowledge",
          title: t.wiki.feedback.title,
          markdown: t.wiki.feedback.markdown,
          related: ["guide"],
        },
        {
          key: "handover",
          kind: "procedure",
          title: t.wiki.handover.title,
          whenToUse: t.wiki.handover.whenToUse,
          markdown: t.wiki.handover.markdown,
          related: ["guide"],
        },
        {
          key: "quiet",
          kind: "procedure",
          title: t.wiki.quiet.title,
          whenToUse: t.wiki.quiet.whenToUse,
          markdown: t.wiki.quiet.markdown,
          related: ["guide"],
        },
        {
          key: "drafts",
          kind: "knowledge",
          title: t.wiki.drafts.title,
          markdown: t.wiki.drafts.markdown,
          related: ["guide"],
        },
      ],
      ...agentConnections([62, 35, 11], {
        apps: ["cursor", "gemini"],
        keys: ["n8n", "Tally", "Framer"],
        runner: {
          name: "Home office workstation",
          machine: "homeoffice-ubuntu",
          clients: [
            { name: "gemini", version: "0.21.0" },
            { name: "claude", version: "2.1.4" },
          ],
          createdDaysAgo: 15,
          lastSeenMinutesAgo: 40,
        },
      }),
      routines: [
        {
          key: "mondayPlan",
          name: routine.mondayPlan.name,
          task: routine.mondayPlan.task,
          trigger: { kind: "schedule", cron: "0 8 * * 1" },
          runs: [
            {
              status: "succeeded",
              startedHoursAgo: 50,
              durationSeconds: 58,
              credits: 8,
              summary: routine.mondayPlan.runs[0],
            },
            {
              status: "failed",
              startedHoursAgo: 218,
              durationSeconds: 9,
              credits: 1,
              error: "providerUnavailable",
              note: routine.mondayPlan.note,
            },
            {
              status: "succeeded",
              startedHoursAgo: 386,
              durationSeconds: 61,
              credits: 8,
              summary: routine.mondayPlan.runs[1],
            },
          ],
        },
        {
          key: "draftInquiryReply",
          name: routine.draftInquiryReply.name,
          task: routine.draftInquiryReply.task,
          trigger: { kind: "event", events: ["messaging.email.received"], debounceSeconds: 300, sample: { thread: 2 } },
          runs: [
            {
              status: "succeeded",
              startedHoursAgo: 2,
              durationSeconds: 72,
              credits: 11,
              summary: routine.draftInquiryReply.runs[0],
            },
            {
              status: "succeeded",
              startedHoursAgo: 75,
              durationSeconds: 24,
              credits: 4,
              summary: routine.draftInquiryReply.runs[1],
            },
          ],
        },
        {
          key: "quietClients",
          name: routine.quietClients.name,
          task: routine.quietClients.task,
          trigger: { kind: "schedule", cron: "0 8 1 * *" },
          runs: [
            {
              status: "succeeded",
              startedHoursAgo: 530,
              durationSeconds: 84,
              credits: 13,
              summary: routine.quietClients.runs[0],
            },
            {
              status: "failed",
              startedHoursAgo: 1250,
              durationSeconds: 11,
              credits: 1,
              error: "providerUnavailable",
              note: routine.quietClients.note,
            },
            {
              status: "succeeded",
              startedHoursAgo: 1251,
              durationSeconds: 79,
              credits: 12,
              summary: routine.quietClients.runs[1],
            },
          ],
        },
        {
          key: "dailyFollowUps",
          name: routine.dailyFollowUps.name,
          task: routine.dailyFollowUps.task,
          trigger: { kind: "schedule", cron: "0 8 * * 1-5" },
          runs: [
            {
              status: "succeeded",
              startedHoursAgo: 6,
              durationSeconds: 66,
              credits: 9,
              summary: routine.dailyFollowUps.runs[0],
            },
            {
              status: "succeeded",
              startedHoursAgo: 30,
              durationSeconds: 41,
              credits: 6,
              summary: routine.dailyFollowUps.runs[1],
            },
            {
              status: "succeeded",
              startedHoursAgo: 78,
              durationSeconds: 18,
              credits: 2,
              summary: routine.dailyFollowUps.runs[2],
            },
          ],
        },
        {
          key: "requestsToTasks",
          name: routine.requestsToTasks.name,
          task: routine.requestsToTasks.task,
          trigger: {
            kind: "event",
            events: ["messaging.message.received"],
            debounceSeconds: 300,
            sample: { thread: 9 },
          },
          runs: [
            {
              status: "succeeded",
              startedHoursAgo: 2,
              durationSeconds: 47,
              credits: 7,
              summary: routine.requestsToTasks.runs[0],
            },
            {
              status: "succeeded",
              startedHoursAgo: 31,
              durationSeconds: 44,
              credits: 6,
              summary: routine.requestsToTasks.runs[1],
            },
            {
              status: "succeeded",
              startedHoursAgo: 76,
              durationSeconds: 21,
              credits: 3,
              summary: routine.requestsToTasks.runs[2],
            },
          ],
        },
      ],
      messaging: {
        accounts: ["google", "linkedin", "whatsapp"],
        selfTitle: t.selfTitle,
        website: t.website,
        threads: [
          {
            account: "google",
            with: ["priya"],
            subject: thread.tidewaterProposal.subject,
            state: "open",
            latestMinutesAgo: 3 * 60,
            messages: [
              { from: "priya", text: thread.tidewaterProposal.messages[0] },
              { from: "self", text: thread.tidewaterProposal.messages[1] },
              { from: "priya", text: thread.tidewaterProposal.messages[2] },
            ],
            links: ["deal:tidewaterDashboard", "organization:tidewater"],
          },
          {
            account: "whatsapp",
            with: ["rachel"],
            state: "unread",
            latestMinutesAgo: 40,
            messages: [
              { from: "rachel", text: thread.brightpathKickoff.messages[0] },
              { from: "self", text: thread.brightpathKickoff.messages[1], reaction: { from: "rachel", value: "👍" } },
              { from: "rachel", text: thread.brightpathKickoff.messages[2] },
            ],
            links: ["deal:brightpathOnboarding", "organization:brightpath"],
          },
          {
            account: "google",
            with: ["sam"],
            subject: thread.fernhillInquiry.subject,
            state: "unread",
            latestMinutesAgo: 90,
            messages: [
              { from: "sam", text: thread.fernhillInquiry.messages[0] },
              { from: "self", text: thread.fernhillInquiry.messages[1], draft: true },
            ],
            links: ["deal:fernhillTariff", "organization:fernhill"],
          },
          {
            account: "google",
            with: ["laura"],
            subject: thread.meadowQuestions.subject,
            state: "open",
            latestMinutesAgo: 26 * 60,
            messages: [
              { from: "laura", text: thread.meadowQuestions.messages[0] },
              { from: "self", text: thread.meadowQuestions.messages[1] },
            ],
            links: ["deal:meadowClaims"],
          },
          {
            account: "google",
            with: ["nina"],
            subject: thread.quillScope.subject,
            state: "open",
            latestMinutesAgo: 2 * 24 * 60,
            messages: [
              { from: "nina", text: thread.quillScope.messages[0] },
              { from: "self", text: thread.quillScope.messages[1] },
            ],
            links: ["deal:quillOnboarding", "organization:quill"],
          },
          {
            account: "google",
            with: ["dan"],
            subject: thread.corvidCheckIn.subject,
            state: "open",
            latestMinutesAgo: 3 * 24 * 60,
            messages: [
              { from: "self", text: thread.corvidCheckIn.messages[0] },
              { from: "dan", text: thread.corvidCheckIn.messages[1] },
            ],
            links: ["deal:corvidDispatch", "organization:corvid"],
          },
          ...inboxThreads(INBOX_PLANS, t.inbox),
        ],
        calendar: {
          name: t.calendar.name,
          events: [
            {
              title: t.calendar.events[0],
              with: ["priya", "marcus"],
              startsMinutesAgo: -3 * 24 * 60,
              durationMinutes: 60,
            },
            {
              title: t.calendar.events[1],
              with: ["rachel", "tom"],
              startsMinutesAgo: -5 * 24 * 60,
              durationMinutes: 120,
            },
            { title: t.calendar.events[2], with: ["nina"], startsMinutesAgo: -6 * 24 * 60, durationMinutes: 30 },
            {
              title: t.calendar.events[3],
              with: ["dan", "chris"],
              startsMinutesAgo: -9 * 24 * 60,
              durationMinutes: 45,
            },
          ],
        },
      },
      files: [
        file("fernhillBrief", "deal:fernhillTariff", "pdf", 2),
        file("juniperBrief", "deal:juniperRefresh", "docx", 6),
        file("tidewaterProposal", "project:tidewaterAudit", "pdf", 9),
        file("tidewaterFindings", "project:tidewaterAudit", "md", 4),
        file("corvidFeedback", "project:corvidDispatchDesign", "md", 3),
        {
          key: "interviews",
          record: "project:brightpathOnboardingFlow",
          field: "project.files",
          name: t.files.interviews.name,
          kind: "xlsx",
          rows: t.interviewRows,
          uploadedDaysAgo: 5,
        },
      ],
      planner: {
        sources: [
          { list: "project", date: "start", end: "deadline", color: "info" },
          { list: "deal", date: "nextActionDate", filters: [{ field: "stage", in: open }], color: "warning" },
          { list: "organization", date: "nextActionDate", color: "success" },
        ],
        connectedCalendar: true,
        mode: "month",
      },
      trash: [
        { list: "contact", name: t.trash.contact, daysAgo: 3 },
        { list: "deal", name: t.trash.deal, daysAgo: 18 },
      ],
      mateChats: [
        {
          title: t.mate.title,
          endedHoursAgo: 46,
          messages: [
            { role: "user", text: t.mate.question },
            { role: "assistant", text: t.mate.answer },
          ],
        },
        {
          title: t.mateRecords.title,
          endedHoursAgo: 190,
          messages: [
            { role: "user", text: t.mateRecords.question },
            { role: "assistant", text: t.mateRecords.answer },
          ],
        },
      ],
    };
  },
});
