import { useEffect, useRef, useState } from 'react'
import { CircleHelp, ClipboardList, LoaderCircle, MessagesSquare, Square } from 'lucide-react'
import { toast } from 'sonner'
import type { AgentCatalog, QnaState, Session, SessionSnapshot, WhiteboardView } from '@shared/api'
import { AgentLogo } from '@/components/agent-logo'
import { AgentChat } from '@/components/session/agent-chat'
import { ConflictsDialog } from '@/components/session/conflicts-dialog'
import { Discussion } from '@/components/session/discussion'
import { PermissionDialog } from '@/components/session/permission-dialog'
import { QuestionsPanel } from '@/components/session/questions-panel'
import { RoundStatus } from '@/components/session/round-status'
import { WhiteboardPanel } from '@/components/session/whiteboard-panel'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger
} from '@/components/ui/sidebar'
import { agentColor } from '@/lib/agents'
import { errorText } from '@/lib/errors'

const PANEL = 'mt-0 flex min-h-0 min-w-0 flex-1 flex-col'

/** The view of the questions that wait for the user. No agent has this name: a name starts with no space. */
const QUESTIONS_TAB = ' questions'
/** Tells one list of questions from another; empty when none waits. */
const listKey = (qna: QnaState | null): string =>
  qna?.list === undefined
    ? ''
    : JSON.stringify([qna.round, qna.list.questions.map((question) => question.text)])

/** How long after the last key what the user writes for the questions is kept. */
const DRAFT_WAIT_MS = 400
/** The view of the whiteboard, named the same way. */
const WHITEBOARD_TAB = ' whiteboard'

/** The foot of the sidebar: the button that closes the session. */
function SessionFooter({ onClose }: { onClose: () => void }): React.JSX.Element {
  return (
    <SidebarFooter className="border-t">
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton tooltip="Close session" onClick={onClose}>
            <Square />
            <span>Close session</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarFooter>
  )
}

/** Before the first news of the main process: every agent waits, with what was chosen for it. */
function initialSnapshot(session: Session): SessionSnapshot {
  return {
    session: session.id,
    version: 0,
    agents: Object.fromEntries(
      session.agents.map(({ name, model, effort, mode }) => [
        name,
        { status: 'waiting', activity: [], setting: { model, effort, mode } }
      ])
    )
  }
}

/**
 * Of two snapshots, the newer: they may come out of order. A snapshot of
 * another session that runs at the same time is not this one's.
 */
const newerSnapshot = (now: SessionSnapshot, next: SessionSnapshot | null): SessionSnapshot =>
  next !== null && next.session === now.session && next.version >= now.version ? next : now

/**
 * What the CLI of each agent offers, asked again after each turn that ends:
 * a turn uses some of the plan.
 */
function useCatalogs(
  first: Record<string, AgentCatalog>,
  session: Session,
  snapshot: SessionSnapshot
): Record<string, AgentCatalog> {
  const [catalogs, setCatalogs] = useState(first)
  // The turns each CLI has ended, as "claude:2 agy:0": it changes when one more ends.
  const all = [...session.agents, ...(session.secretary === undefined ? [] : [session.secretary])]
  const ended = [...new Set(all.map((agent) => agent.brand))]
    .map((brand) => {
      const turns = all
        .filter((agent) => agent.brand === brand)
        .flatMap((agent) => snapshot.agents[agent.name]?.activity ?? [])
        .filter((entry) => entry.kind === 'turn_end').length
      return `${brand}:${turns}`
    })
    .join(' ')
  /**
   * What `ended` was when the CLIs were last asked. A CLI the form did not
   * read, as when a kept session opens again, is asked at once.
   */
  const asked = useRef(
    ended
      .split(' ')
      .map((pair) => (pair.split(':')[0] in first ? pair : `${pair.split(':')[0]}:unread`))
      .join(' ')
  )
  useEffect(() => {
    const before = new Map(
      asked.current.split(' ').map((pair) => pair.split(':') as [string, string])
    )
    asked.current = ended
    for (const [brand, turns] of ended.split(' ').map((pair) => pair.split(':'))) {
      if (before.get(brand) === turns) continue
      window.api
        .readCatalog(brand)
        .then((catalog) => setCatalogs((now) => ({ ...now, [brand]: catalog })))
        // The plan limits are an extra: without new ones the old ones stay.
        .catch(() => undefined)
    }
  }, [ended])
  return catalogs
}

/**
 * A session: the discussion, with the goal as the user's first message, and
 * the side of each agent, where the user talks to it alone.
 */
export function SessionScreen({
  session,
  catalogs: first,
  onClose,
  shown = true
}: {
  session: Session
  /** What the CLI of each agent offers, by CLI, as the form read it. */
  catalogs: Record<string, AgentCatalog>
  onClose: () => void
  /**
   * Whether its tab is the one on screen. A session in a tab behind goes on;
   * what its agents ask permission for waits until the user comes to it.
   */
  shown?: boolean
}): React.JSX.Element {
  const [snapshot, setSnapshot] = useState(() => initialSnapshot(session))
  const catalogs = useCatalogs(first, session, snapshot)
  /** "discussion", "questions", or the name of the agent whose side shows. */
  const [tab, setTab] = useState('discussion')
  /** Where the questions of the agents are; null before it is read. */
  const [qna, setQna] = useState<QnaState | null>(null)
  const questions = qna?.list ?? null
  const [merging, setMerging] = useState(false)
  /** What the user wrote so far for them: kept while another view shows. */
  const [answers, setAnswers] = useState<string[]>([])
  const [sending, setSending] = useState(false)
  /** What is on the whiteboard; before it is read, the goal alone. */
  const [board, setBoard] = useState<WhiteboardView>({ goal: session.goal, rounds: [] })
  const onBoard = tab === WHITEBOARD_TAB
  const changesWait = qna?.review !== undefined
  /** The conflicts the user closed the dialog on: they stay on the whiteboard. */
  const [closedConflicts, setClosedConflicts] = useState('')
  const conflictsKey =
    qna?.review?.conflicts === undefined || qna.review.reviewing ? '' : JSON.stringify(qna.review)

  // Read when its view opens, and again when the questions that wait change:
  // the answers of the user have just gone on it. And when changes that waited
  // wait no more: they may have been written.
  useEffect(() => {
    // The dialog of the conflicts shows the questions too, wherever the user is.
    if (!onBoard && !changesWait) return
    let current = true
    void window.api.sessionWhiteboard(session.id).then((next) => {
      if (current && next !== null) setBoard(next)
    })
    return () => {
      current = false
    }
  }, [session.id, onBoard, qna?.round, changesWait])

  useEffect(() => {
    /** A new list shows at once unless the user is with an agent. */
    const takeQna = (next: QnaState): void => {
      setQna((now) => {
        // What was written and not sent before the session was closed comes back.
        // A list with other questions starts empty: the answers were for the old ones.
        if (listKey(next) === listKey(now)) {
          // What the secretary has just decided takes its place among the answers.
          const before = now?.list?.decisions ?? {}
          const fresh = Object.entries(next.list?.decisions ?? {}).filter(
            ([place, one]) => before[Number(place)]?.answer !== one.answer
          )
          if (fresh.length > 0) {
            setAnswers((answers) => {
              const filled = (next.list?.questions ?? []).map((_, at) => answers[at] ?? '')
              for (const [place, one] of fresh) filled[Number(place)] = one.answer
              return filled
            })
          }
        } else {
          setAnswers(next.list?.draftAnswers ?? [])
          if (next.list !== undefined) setTab((tab) => (tab === 'discussion' ? QUESTIONS_TAB : tab))
        }
        return next
      })
    }
    const stop = window.api.onQna((id, next) => {
      if (id === session.id) takeQna(next)
    })
    // Where they were before the screen listened.
    void window.api.sessionQna(session.id).then((next) => {
      if (next !== null) takeQna(next)
    })
    return stop
  }, [session.id])

  useEffect(() => {
    const stop = window.api.onSnapshot((next) => setSnapshot((now) => newerSnapshot(now, next)))
    // What happened before the screen listened: the agents get the goal as the session starts.
    void window.api
      .sessionSnapshot(session.id)
      .then((next) => setSnapshot((now) => newerSnapshot(now, next)))
    return stop
  }, [session.id])

  /** Runs a request; what goes wrong shows in a notice, for a moment. */
  function runRequest(request: Promise<unknown>): void {
    request.catch((error) => toast.error(errorText(error)))
  }

  // What the user writes is kept a moment after the last key, so that it is
  // there when the session opens again.
  const list = listKey(qna)
  useEffect(() => {
    if (list === '' || answers.every((answer) => answer === '')) return
    const timer = setTimeout(
      () => void window.api.keepDraftAnswers(session.id, answers).catch(() => undefined),
      DRAFT_WAIT_MS
    )
    return () => clearTimeout(timer)
  }, [session.id, list, answers])

  /** Sends the answers to the agents; they stay on the screen when they could not go. */
  function sendAnswers(): void {
    if (questions === null) return
    setSending(true)
    window.api
      .answerQuestions(
        session.id,
        questions.questions.map((_, index) => answers[index] ?? '')
      )
      .catch((error) => toast.error(errorText(error)))
      .finally(() => setSending(false))
  }

  /** Why the answers of the whiteboard cannot be changed now; undefined when they can. */
  const editBlocked = Object.values(snapshot.agents).some((view) => view.status === 'working')
    ? 'Wait until every agent has ended its turn.'
    : qna?.list !== undefined || qna?.merging
      ? 'Questions wait for your answers: send them first.'
      : undefined

  /** Runs a change to the whiteboard, and says why when it could not be done. */
  async function changeBoard(work: Promise<void>): Promise<void> {
    try {
      await work
    } catch (error) {
      toast.error(errorText(error))
      throw error
    }
  }

  /** Has the questions handed in so far gathered into one list. */
  function mergeQuestions(): void {
    setMerging(true)
    window.api
      .mergeQuestions(session.id)
      .catch((error) => toast.error(errorText(error)))
      .finally(() => setMerging(false))
  }

  function closeSession(): void {
    // What was written in the last moment is kept before the session ends.
    const draft =
      questions === null
        ? Promise.resolve()
        : window.api.keepDraftAnswers(session.id, answers).catch(() => undefined)
    // The window leaves the session even when its agents could not be stopped cleanly.
    void draft.then(() => window.api.closeSession(session.id)).finally(onClose)
  }

  // The secretary is in sight once it has started.
  const { secretary } = session
  const inSight = [
    ...session.agents,
    ...(secretary !== undefined && snapshot.agents[secretary.name] !== undefined ? [secretary] : [])
  ]
  const side = inSight.find((agent) => agent.name === tab)
  const roundStatus = qna !== null && (
    <RoundStatus
      qna={qna}
      agents={session.agents}
      views={snapshot.agents}
      hasSecretary={secretary !== undefined}
      onMerge={mergeQuestions}
      merging={merging}
    />
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SidebarProvider
        className="relative min-h-0 flex-1"
        style={{ '--sidebar-width': '14rem' } as React.CSSProperties}
      >
        {/* The sidebar fills this row, under the status bar, and not the window. */}
        <Sidebar collapsible="icon" className="absolute h-full">
          <SidebarHeader>
            <SidebarTrigger aria-label="Collapse or expand the sidebar" />
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <nav aria-label="Session views">
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      tooltip="Discussion"
                      isActive={tab === 'discussion'}
                      aria-current={tab === 'discussion' ? 'page' : undefined}
                      onClick={() => setTab('discussion')}
                    >
                      <MessagesSquare />
                      <span>Discussion</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      tooltip="Whiteboard"
                      isActive={onBoard}
                      aria-current={onBoard ? 'page' : undefined}
                      onClick={() => setTab(WHITEBOARD_TAB)}
                    >
                      <ClipboardList />
                      <span>Whiteboard</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  {qna !== null && (
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        tooltip="Questions for you"
                        isActive={tab === QUESTIONS_TAB}
                        aria-current={tab === QUESTIONS_TAB ? 'page' : undefined}
                        onClick={() => setTab(QUESTIONS_TAB)}
                      >
                        <CircleHelp />
                        <span>Questions</span>
                      </SidebarMenuButton>
                      {questions !== null && (
                        <SidebarMenuBadge>{questions.questions.length}</SidebarMenuBadge>
                      )}
                    </SidebarMenuItem>
                  )}
                  {inSight.map((agent) => {
                    const status = snapshot.agents[agent.name]?.status ?? 'waiting'
                    return (
                      <SidebarMenuItem key={agent.name}>
                        <SidebarMenuButton
                          tooltip={agent.name}
                          isActive={tab === agent.name}
                          aria-current={tab === agent.name ? 'page' : undefined}
                          onClick={() => setTab(agent.name)}
                        >
                          {status === 'working' ? (
                            <LoaderCircle
                              className="animate-spin motion-reduce:animate-none"
                              style={{ color: agentColor(agent.brand) }}
                            />
                          ) : (
                            <AgentLogo
                              agent={agent.brand}
                              style={{ color: agentColor(agent.brand) }}
                            />
                          )}
                          <span>{agent.name}</span>
                        </SidebarMenuButton>
                        <SidebarMenuBadge className="font-normal text-muted-foreground">
                          {status}
                        </SidebarMenuBadge>
                      </SidebarMenuItem>
                    )
                  })}
                </SidebarMenu>
              </nav>
            </SidebarGroup>
          </SidebarContent>
          <SessionFooter onClose={closeSession} />
        </Sidebar>

        <main className={PANEL}>
          {tab === QUESTIONS_TAB && qna !== null && questions === null ? (
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <div className="mx-auto flex max-w-7xl flex-col gap-4">
                <h2 className="text-base font-semibold">Questions for you</h2>
                {roundStatus}
              </div>
            </div>
          ) : tab === QUESTIONS_TAB && qna !== null && questions !== null ? (
            <QuestionsPanel
              round={qna.round}
              status={roundStatus}
              questions={questions}
              agents={session.agents}
              answers={answers}
              onChange={setAnswers}
              onSend={sendAnswers}
              sending={sending}
              {...(secretary === undefined
                ? {}
                : {
                    onDecide: (places: number[]) =>
                      runRequest(
                        window.api.decideQuestions(
                          session.id,
                          places,
                          (qna.list?.questions ?? []).map((_, index) => answers[index] ?? '')
                        )
                      )
                  })}
            />
          ) : onBoard ? (
            <WhiteboardPanel
              // The changes that come back from the secretary are the ones to go on with.
              key={qna?.review === undefined ? 'none' : JSON.stringify(qna.review)}
              board={board}
              agents={session.agents}
              {...(qna?.review === undefined ? {} : { review: qna.review })}
              editing={{
                ...(editBlocked === undefined ? {} : { blocked: editBlocked }),
                onReview: (changes) =>
                  changeBoard(window.api.reviewAnswerChanges(session.id, changes)),
                onSaveAnyway: () => changeBoard(window.api.saveAnswerChanges(session.id)),
                onDrop: () => changeBoard(window.api.dropAnswerChanges(session.id))
              }}
            />
          ) : side === undefined ? (
            <Discussion
              messages={[
                {
                  seq: 1,
                  body: session.goal,
                  time: session.startedAt,
                  ...(session.files === undefined ? {} : { files: session.files })
                }
              ]}
            />
          ) : (
            <AgentChat
              key={side.name}
              agent={side}
              view={snapshot.agents[side.name] ?? initialSnapshot(session).agents[side.name]}
              catalog={catalogs[side.brand]}
              onSay={(text) => runRequest(window.api.sendUserMessage(session.id, side.name, text))}
              onStop={() => runRequest(window.api.stopAgent(session.id, side.name))}
              onConfigure={(change) =>
                runRequest(window.api.configureAgent(session.id, side.name, change))
              }
            />
          )}
        </main>
      </SidebarProvider>

      {shown &&
        qna?.review !== undefined &&
        conflictsKey !== '' &&
        conflictsKey !== closedConflicts && (
          <ConflictsDialog
            key={conflictsKey}
            review={qna.review}
            board={board}
            {...(editBlocked === undefined ? {} : { blocked: editBlocked })}
            onReview={(changes) => changeBoard(window.api.reviewAnswerChanges(session.id, changes))}
            onSaveAnyway={() => changeBoard(window.api.saveAnswerChanges(session.id))}
            onEdit={() => {
              setClosedConflicts(conflictsKey)
              setTab(WHITEBOARD_TAB)
            }}
            onClose={() => setClosedConflicts(conflictsKey)}
          />
        )}

      {shown && (
        <PermissionDialog
          agents={inSight}
          snapshot={snapshot}
          onAnswer={(agent, id, allow) =>
            runRequest(window.api.answerPermission(session.id, agent, id, allow))
          }
        />
      )}
    </div>
  )
}
