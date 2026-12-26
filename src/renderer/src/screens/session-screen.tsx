import { useEffect, useState } from 'react'
import { CircleHelp, ClipboardList, MessagesSquare } from 'lucide-react'
import { toast } from 'sonner'
import type { AgentCatalog, QnaState, Session, WhiteboardView } from '@shared/api'
import { AgentChat } from '@/components/session/agent-chat'
import { ConflictsDialog } from '@/components/session/conflicts-dialog'
import { Discussion } from '@/components/session/discussion'
import { PermissionDialog } from '@/components/session/permission-dialog'
import { QuestionsPanel } from '@/components/session/questions-panel'
import { RoundStatus } from '@/components/session/round-status'
import { SessionSidebar } from '@/components/session/session-sidebar'
import { WhiteboardPanel } from '@/components/session/whiteboard-panel'
import { SidebarProvider } from '@/components/ui/sidebar'
import { useCatalogs } from '@/hooks/use-catalogs'
import { errorText } from '@/lib/errors'
import { initialSnapshot, newerSnapshot } from '@/lib/snapshots'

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
        <SessionSidebar
          views={[
            { key: 'discussion', label: 'Discussion', tooltip: 'Discussion', icon: MessagesSquare },
            {
              key: WHITEBOARD_TAB,
              label: 'Whiteboard',
              tooltip: 'Whiteboard',
              icon: ClipboardList
            },
            ...(qna === null
              ? []
              : [
                  {
                    key: QUESTIONS_TAB,
                    label: 'Questions',
                    tooltip: 'Questions for you',
                    icon: CircleHelp,
                    ...(questions === null ? {} : { badge: questions.questions.length })
                  }
                ])
          ]}
          agents={inSight}
          snapshot={snapshot}
          tab={tab}
          onTab={setTab}
          onClose={closeSession}
        />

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
