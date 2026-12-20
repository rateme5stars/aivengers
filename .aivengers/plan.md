# Plan

Version 0 (not approved yet).

## Goal
- **G1: Build that a human can trust and trace**
  Build turns an approved plan into small features that a human can trust and trace. It serves the human who lets agents send code to production. It also serves every developer who joins the project. A review is as reliable as that of a senior engineer who knows the system. An incident is traced back to its cause fast. A new developer can follow what happens in the project.
  - The human said: "agents now write most of the code and send pull requests, also to production. I want a Build workflow in which a review is as reliable as that of a senior engineer who knows the system, and in which an incident is traced back to its cause fast. I want a workflow that makes sure even new dev join to project can keep track what is going on in the project"

## Requirements
### Plan
- **R1: Build keeps the identity of its plan** (proposed by the agents: waits for the human)
  Build starts from an approved plan and keeps its identity, its version and the numbers of its items. A plan brought as plain text gets stable numbers before the human approves it. Every feature names at least one item of the plan.
  - Done when: Each feature and each checkpoint shows its plan, the plan version and the item numbers that it serves.
- **R2: A change of the plan waits for the human** (proposed by the agents: waits for the human)
  During Build, a change of the plan waits for the approval of the human. A message or a working note alone does not change what is built.
  - Done when: After a message of the human changes a requirement, no agent edits a file until the human approves the changed plan.

### Features
- **R3: One round, one atomic feature**
  Each round builds one feature that cannot be broken further. One pull request holds one such feature.
  - The human said: "Each round builds one feature. A large feature is broken into small ones, down to a feature that cannot be broken further. One pull request holds one such feature, so that a human can trace it later."
  - Done when: Each round and each checkpoint hold exactly one feature.
- **R4: The test of an atomic, small feature** (proposed by the agents: waits for the human)
  A feature is atomic when both rules hold. First, its done check has one start state, one sequence of user actions and one visible result. Second, it cannot be cut into two parts that each pass their own check and leave the app working. For example, saving and deleting split; saving and its required validation stay together. A feature is small enough when its change has at most 400 changed lines in at most 12 files. Tests, lock files and generated files do not count. Both limits are proposals of the agents. Above either limit, the round pauses. The human splits the feature, or keeps it whole with a reason that the checkpoint records.
  - Done when: The app refuses a feature without the three fields of its done check, and a change above either limit waits for the human.
  - How: Limits of 400 changed lines and 12 files.
  - Why: SmartBear: "developers should review no more than 200 to 400 lines of code (LOC) at a time" and "beyond 400 LOC, the ability to find defects diminishes" (Best practices for peer code review, tip 1, https://smartbear.com/learn/code-review/best-practices-for-peer-code-review/, read 2026-12-18). Google gives no fixed limit, but warns: "A 200-line change in one file might be okay, but spread across 50 files it would usually be too large" (https://google.github.io/eng-practices/review/developer/small-cls.html, "What is Small?", read 2026-12-18). The limit of 12 files is a proposal of the agents.
  - Not chosen: 100 lines, which Google calls "usually a reasonable size", because a feature with its screen rarely fits. A summary in one sentence with one main verb, because "Manage orders" has one verb and three outcomes.
- **R5: The human approves the list of features** (proposed by the agents: waits for the human)
  Before any edit, an agent breaks the plan into features. The human approves, changes or reorders them. Each feature names its plan items, its done check, its builder, and whether it has a user interface. The human sets the reviewer and the end-user agent once, in the setup or in this list. The human can change these roles between rounds. A direction runs one round at a time.
  - Done when: No round starts before the approval. The human sees each requirement without a feature and each feature without a requirement. After the approval, each round starts without asking the human again.

### Git
- **R6: Every version in git, one branch for each feature**
  Build keeps every version of the project in git.
  - The human said: "using git to manage version"
  - Done when: Each checkpoint is one commit on its own branch. Its parent is the commit of the parent checkpoint, or the commit that the human chose for the first feature.
  - How: One branch for each feature, from the commit of its parent checkpoint, ending as one commit. That branch, with its texts, is the local draft of the pull request of the feature.
  - Why: Each pull request then shows one feature against its parent, so that a human can trace it later.
  - Not chosen: One branch for all features, because one pull request would then hold several features.
- **R7: A push only on the word of the human, as the agent**
  The app pushes to a remote only when the human tells it, under the identity of an agent.
  - The human said: "If human tell to push to remote like github, push under agent identity"
  - Done when: No push happens without a command of the human, and the remote shows the agent as the author of the commits.
  - How: An account of the agent that the human configures. Its name and email go on each commit, and its token or SSH key makes the push. The app verifies the remote account before it sends. If the check fails, the pull request stays local.
  - Why: Teammates can tell the work of agents from the work of people.
  - Not chosen: The account of the human, because nobody could tell a push of an agent from a push of a person.
- **R25: Working folders apart from the folder of the human** (proposed by the agents: waits for the human)
  Build starts from a commit that the human chooses. In a folder without git or without a commit, it says what is needed before work starts. Each direction has one working folder in the app data, kept for all its rounds. The builder writes in it, and the reviewer only reads it. The end-user agent cannot reach it. No other part of the app data opens to the agents.
  - Done when: Outside .aivengers/, the branch and the working files of the human do not change during Build.
  - How: One git worktree (a second working folder of the same repository) for each direction.
  - Why: Installed dependencies stay across rounds, and the unfinished edits of the human stay untouched.
  - Not chosen: A new folder for each round, because a new worktree lacks ignored folders such as node_modules and installs them again. Switching branches in the folder of the human, because it mixes the unfinished edits of the human with Build.
- **R26: A push sends only what the human approved** (proposed by the agents: waits for the human)
  On the instruction of the human, the app publishes the verified feature and opens its pull request on GitHub under the verified agent account. Before it sends, the app shows the destination, the account, the changes and the texts. The pull request covers exactly the reviewed feature. The app refuses a push that would include a feature that the human did not approve. It refuses a push of a commit that changed since its checks. A retry reuses the same pull request. The app never merges and never deploys. The credentials of the agent stay out of project files, conversations, tests and the reach of every agent.
  - Done when: A push that would include an unapproved feature is refused, and no agent can read the credentials.

### Hand-in
- **R8: Two texts handed in before the checks**
  When a feature is done, its builder hands in two texts: a description of the feature in plain words, and a technical description. The technical description gives the flow from the side of the user, and the functions that it goes through.
  - The human said: "When a feature is done, the agent that built it hands in two texts: a description of the feature in plain words, and a technical description (the flow from the side of the user, and the functions that it goes through)."
  - Done when: The app refuses a hand-in that misses a text, or that names a file or a function not found in the commit.
  - How: The builder hands in both texts through a tool of the app, before any check runs. The plain text says who uses the feature, what they do and what they see. The technical text follows the same example through the files and functions of the project, in order, with the places where data changes. The reviewer checks that the plain text leaks no detail of the code. The app writes both texts, the approved requirement text, and the plan identity and version into docs/features/<feature id>.md. That file is part of the commit that the checks then test. There is no shared index file: git log is the index.
  - Why: A clone carries the texts without the app, and the commit that the checks tested stays the same.
  - Not chosen: .aivengers/features/, because users have reason to leave .aivengers/ out of git: it holds attachments up to 50 MB. A shared index file, because two directions conflict on it. Results in the file, because a file added after the checks makes a commit that no check saw.

### Testing
- **R9: The app runs the checks itself**
  Testing is strict. Every feature passes checks that the app runs itself, before it becomes a checkpoint.
  - The human said: "Strict testing."
  - Done when: A failing, skipped or missing check stops the feature. A test command of the project replaced by an empty command that succeeds does not pass.
  - How: After the hand-in, the checks run on the same commit in this order: the automated checks, the end-user test, the review. The app runs the configured build, type, lint and test commands of the project. Every command must end with exit code 0. The app records each required check, its expected and actual result, and its output. Every feature has an automated check that covers its requirement. An existing test counts only when the reviewer names it and says how it covers the requirement. The reviewer sees every removed, skipped or weakened check, and the builder explains what covers the same ground.
  - Why: The word of an agent passes nothing, and a project can pass its old tests without running a new feature.
- **R11: A video of every feature with a user interface**
  For a feature with a user interface, an agent operates the app and records a video. The kind of app can be any, depending on the requirement.
  - The human said: "For a feature with a user interface, an agent operates the app and records a video. / could be all depends on specific requirement"
  - Done when: A feature with a user interface does not pass without a video that plays in the app.
  - How: The run of the end-user agent is recorded: its actual clicks, typing and results. Playwright records web and Electron apps. A recorder that the human configures, or one of the system, records native desktop, mobile and games. The app checks that the video exists, has a valid video format and lasts more than zero seconds. When the app cannot operate or record a kind of app, the round pauses, with no exemption.
  - Why: One video, made by an agent that never saw the code, shows what a user meets.
  - Not chosen: Web apps only, because it leaves out desktop, mobile and game requirements.

### End user
- **R12: An end-user agent that cannot see the code**
  An agent acts as the end user. It reads only the business requirement and the description of the feature, not the code. It tests by using the app: it clicks, it types, it tries edge cases.
  - The human said: "An agent as the end user. It reads only the business requirement and the description of the feature, not the code. It tests by using the app: it clicks, it types, it tries edge cases."
  - Done when: A read of a source file or of an earlier message by this agent is refused, and its chat shows the refusal.
  - How: A new conversation for each test. The agent gets the requirement, with its approved changes, and the plain text. The app starts the app under test and gives the agent its address, its window or its public commands. The agent may run commands to operate the app. The sandbox of the system closes the code, the working folders, the git history and the technical text to it. It also closes private contexts, attachments and earlier conversations, and the app refuses it the session tools that show them. Where the sandbox cannot hold, the round pauses, and no end-user test counts.
  - Why: A brief does not hold an agent, and the sandbox does (README, "What the agents cannot read").
  - Not chosen: A brief that tells the agent not to read code. A ban on all commands, because a mobile simulator is operated by commands such as xcrun simctl.
- **R13: One normal case and two edge cases** (proposed by the agents: waits for the human)
  The end-user agent tries one normal case and at least two distinct edge cases. Each case gives its steps, the expected result and the actual result. Each case matches actions and output that the app recorded in this run. Without a screen, the agent uses public commands or service requests.
  - Done when: The app refuses a report with fewer cases, a case without its three parts, or a case that matches no recorded action of this run.

### Review
- **R14: An independent review in a new conversation**
  Another agent reviews each feature, independently of the builder.
  - The human said: "An independent review by another agent."
  - Done when: The app refuses a review by the builder, an edit by the reviewer, and a Build with one agent. It keeps each verdict with its commit.
  - How: The reviewer works in a new conversation, with read access only. It gets the change, the plan items, both texts, the test output and the end-user report. It also gets the feature files of the earlier checkpoints, among the ancestors, that changed the same files. It checks the plan, both texts, the callers, the existing behaviour, security and test coverage. It names what it inspected for each, also when it finds no defect. With two agents, the second agent is the end user and the reviewer, in two separate new conversations.
  - Why: The earlier feature files give the reviewer the knowledge of the system that a senior engineer has.
- **R15: A finding blocks only with evidence that the app checks**
  When a weaker model reviews the work of a stronger model, a problem that does not exist does not block good work.
  - The human said: "What worries me: a weaker model that reviews the work of a stronger model can report problems that do not exist. Say how the workflow stays reliable in that case."
  - Done when: A finding with a false quote is refused. A finding whose command passes on the candidate does not block. Each contested finding reaches the human.
  - How: Each blocking finding gives the expected behaviour, the actual behaviour and the impact. A finding of the reviewer names a file, a line and an exact quote from the candidate commit. The quote can come from code that the change did not touch. The app refuses a quote that does not match. The finding then gives a command, a quote of a plan item that the change breaks, or a code path. The app runs a command on a copy of the candidate and of its parent, and shows both results. A command that passes on the candidate shows "not reproduced" and does not block. A command that fails on the candidate blocks it until a fix passes or the human dismisses the finding. A problem of the end-user agent cites the sentence of the requirement or plain text that it breaks, or the observed crash or error. It links the action or output that the app recorded, with its time in the video where there is one. The builder can contest any finding once with evidence. A contested finding goes to the human with both arguments and the evidence, with both runs where there is a command. The human asks for a repair, or dismisses the finding with a recorded reason. A dismissal never waives a required test, even one with the same command. A finding without this evidence is advice and never blocks.
  - Why: A weaker model can invent a problem, but it cannot quote a line that is not there. A wrong command meets the builder, and then the human.
  - Not chosen: A third agent that breaks a tie, because a vote of two models is an opinion, not evidence.

### Failures
- **R17: A failed check returns, three times at most** (proposed by the agents: waits for the human)
  A feature that fails a check goes back to its builder with the output. Every failed check of the feature counts toward one limit of three returns: the hand-in check, the tests, the end-user test and the review. The limit bounds the automatic retries before the human hears of them. Before a fourth return, the round pauses. It also pauses when a CLI, the app, git or a save fails. It then shows the failed step, the exact error and the earlier attempts. The human chooses: more attempts, guidance for the agent, another agent or model, a split, a change of the plan, dropping the feature, or a return to the parent checkpoint. After a restart, the round resumes at the first unfinished check. A new version of the code, the plan or the hand-in clears the passes of an unfinished round whose inputs changed. A checkpoint stays bound to its own plan version.
  - The human said: "Say what happens when a step fails, and when the human decides."
  - Done when: A fourth return does not happen without the human. A failed save creates no checkpoint, and its retry creates no second commit.
- **R18: When the round waits for the human** (proposed by the agents: waits for the human)
  The round waits for the human in these cases: the list of features, a change of the plan, the two instructions of a fork, a change above 400 lines or 12 files, a contested finding, a feature before its fourth return, a failure of a CLI, the app, git or a save, a sandbox that cannot hold, a kind of app that the app cannot operate or record, outside work on a branch to delete, and the direction to keep. A push happens only when the human tells it. A checkpoint never waits for a push.
  - The human said: "Say what happens when a step fails, and when the human decides."
  - Done when: Each case stops the round and shows the human the question, its evidence and its choices.

### Tree
- **R19: Checkpoints on a tree**
  Only a feature that passes everything becomes a checkpoint. A checkpoint keeps its documents, its video and its results. The checkpoints form a tree, not a line.
  - The human said: "Checkpoints on a tree. Only a feature that passes everything becomes a checkpoint. A checkpoint keeps its documents, its video and its results. It is a tree and not a line, because I sometimes try two directions at the same time."
  - Done when: A feature that failed a check is not on the tree. Each checkpoint opens with its documents, its video and its results. A repeated finish makes no second checkpoint.
  - How: The app makes a checkpoint by itself, once, when every check passed on the same feature, plan version and commit. Each checkpoint links to its parent, back to the commit where Build started. It opens with its commit, branch, changes, pull request, plan items, both texts, video, outputs, reports and the decisions of the human. It stays when its session is deleted or its direction is dropped.
  - Why: A feature that passed everything needs no step of the human, and the record outlives the session for the trace.
- **R20: Two directions from one checkpoint**
  At a checkpoint, the human can try two ways of development. The agents build two temporary branches. When the human decides which branch to keep, the app deletes the other branch.
  - The human said: "sometime, at specific check point, human want to try 2 ways of development. From that, agents build 2 tmp branch once human decide which branch to keep delete the other branch."
  - Done when: A change in one direction never shows in the folder of the other, and after the choice only the kept branch remains.
  - How: The human approves both instructions in the plan, as alternatives, before either starts. Each direction has its own working folder and passes the same checks. In the first version, the agents build the two directions one after the other. The human compares their videos, texts and results side by side. The plan records the choice. If the branch to delete has work from outside Build, the app first pauses and shows it. Then the app removes that temporary branch and its working folder. The tree keeps both instructions, the evidence of the dropped direction and the choice.
  - Why: The plan governs both directions before any edit, and the tree explains the choice later.
  - Not chosen: Recording an instruction only after the choice, because both directions would run outside the plan until then.

### Trace
- **R22: From a line of code to its feature** (proposed by the agents: waits for the human)
  A developer traces a line that Build wrote to its feature, with or without the app. In the app, a search by commit, requirement or changed file finds the feature, its parent and its checks. A developer traces an incident from a release commit through its ancestors without reading conversations.
  - Done when: Without the app, git blame and then git show give the feature, its plan items, its feature file and the agents that built, reviewed and tested it. In the app, a search by a changed file lists the features that changed it.
- **R23: A new developer follows the project from a clone** (proposed by the agents: waits for the human)
  A developer who joins follows the project from a clone of the repository. The full tree of local checkpoints stays in the app.
  - Done when: With a clone and without the app, the developer traces each feature in the history of the clone to its approved requirement text, its plan version and its two texts.

### Records
- **R24: What Build leaves in the project, and what the app keeps** (proposed by the agents: waits for the human)
  Build adds to the project a branch and one commit for each feature. The commit holds the change, its tests and the feature file in docs/features/. The results go into the checkpoint and the text of the pull request. The app data keeps the tree, the videos, the full outputs, the reports, the findings, the decisions, the conversations and the working folders. No video, credential, conversation or private file of the app enters a commit.
  - The human said: "Say what the workflow leaves in the project of the user (commits, branches, files), and what stays in the data of the app."
  - Done when: A checkpoint commit holds only the feature, its tests and its feature file. Outside .aivengers/, the branch and the working files of the human show no change from Build.
  - How: Videos stay in the app data.
  - Why: Git keeps every file of its history in every clone, so videos would make each clone heavier forever.
  - Not chosen: Videos in the repository.

## Requirements for later
### Testing
- **R10: A test that fails before and passes after** (proposed by the agents: waits for the human)
  Each feature adds or changes a test that fails on the parent checkpoint and passes on the feature. This proves that the test checks the feature, and not a thing that already worked.
  - Done when: The app runs the tests of the change on the parent and on the feature, and refuses a hand-in where they do not fail before and pass after.

### Review
- **R16: Counts of fixed and dismissed findings** (proposed by the agents: waits for the human)
  For each agent and model, the app counts the blocking findings that the builder fixed and those that the human dismissed. The human sees with numbers which reviewer reports problems that do not exist. A finding that was not reproduced is not counted, because a fault that comes and goes can pass a rerun. Neither count alone proves a reviewer wrong.
  - Done when: The setup shows these two counts beside each agent.

### Tree
- **R21: Two directions at the same moment** (proposed by the agents: waits for the human)
  The agents build the two directions of a fork at the same moment.
  - Done when: Two directions run agent turns at the same time without a clash of files or of state.
  - How: Two separate runs of rounds, each on its own working folder, inside one Build session.
  - Why: Runs at the same moment can use more quota, and the first version does not need them.
  - Not chosen: Runs at the same moment in the first version, because one direction after the other already lets the human compare both.

## Constraints
- **C1: The app enforces the workflow in code**
  The app enforces the workflow in code. A brief only reminds an agent; it does not hold it.
  - The human said: "The app enforces the workflow in code. A brief only reminds an agent; it does not hold it."
  - Why: The human said so: an agent can ignore a brief.
- **C2: The plan is the single source of truth**
  Every feature serves items of the approved plan, and every check tests against the plan as it stands.
  - The human said: "The plan is the single source of truth, also during Build."
  - Why: The human said so, and the next plan starts from this one.
- **C3: No change inside a CLI**
  The app never changes how Claude Code, Antigravity, Codex or Grok work inside. It works through their existing protocols, its own tools, the sandbox of the system and git.
  - The human said: "The app does not change how each CLI works inside. It works at the level of the app only."
  - Why: The human said so, so that each CLI stays standard.
- **C4: Out of scope**
  This work does not change Discuss mode. It adds no voice control, no remote control from a phone, and no tracking of tokens or cost.
  - The human said: "Out of scope: Discuss mode, voice control, remote control from a phone, tracking of tokens and cost."
  - Why: The human put these out of scope.
- **C5: Never discard the work of the human** (proposed by the agents: waits for the human)
  The app changes only the branches that it made, unless the human tells it. It never discards a change that it did not make: no reset, no forced checkout, no forced push.
  - Why: The own work of the human lives in the same repository, and a lost change cannot come back.
- **C6: Every run inside the sandbox** (proposed by the agents: waits for the human)
  The app runs the tests and every command of an agent inside a sandbox. That sandbox closes the private folders of the human and the closed paths of the project. A reproduction command of the reviewer runs on a separate copy of the candidate.
  - Why: Tests are code that agents wrote, and a run outside the sandbox reads the paths that the human closed.
- **C7: Earlier sessions and fences keep working** (proposed by the agents: waits for the human)
  Build sessions from earlier versions of the app, and sessions that discussed and built in one, still open and read. The write protection of .aivengers/ and the closed paths of a project stay as they are.
  - Why: The human keeps earlier sessions, and the closed paths protect files that the human chose to hide from the agents.
- **C8: The order in which Build is made** (proposed by the agents: waits for the human)
  Make the workflow in five steps, in this order. Each step works alone, locally. 1. The plan identity and the list of features, which the human inspects and approves. 2. The branch and the commit of each feature, with both texts. 3. The tests, the end-user test with its video, and the review; checkpoints start only when all three exist. 4. The tree of checkpoints, the trace, and the two directions. 5. The push under the account of the agent. Each step adds the failures and the decisions of the human that its own checks need.
  - The human said: "Give the order in which to build it, in steps that each work alone."
  - Why: The human asked for steps that each work alone. Only a feature that passes everything becomes a checkpoint, so no checkpoint exists before every check exists.
- **C9: Gates check what the app reads itself** (proposed by the agents: waits for the human)
  Every gate checks what the app reads itself: git, the texts handed in through its tools, and the runs it makes. No gate trusts what an agent says it did. The app refuses a tool call that the role of an agent does not allow. It refuses it also when the call is sent directly, and after a restart.
  - Why: The write guard does not see shell commands (README, line 119) nor Codex in Build (README, line 103). The tool server passes any tool name to its handler (src/main/orchestrator/tool-server.ts, lines 122-130).
