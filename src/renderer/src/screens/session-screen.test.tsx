import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  Activity,
  AgentCatalog,
  AgentView,
  QnaState,
  QuestionsList,
  Session,
  SessionSnapshot,
  WhiteboardView
} from '@shared/api'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { SessionScreen } from './session-screen'

const session: Session = {
  id: '5b1f0a52-3c4d-4e8f-9a1b-2c3d4e5f6a7b',
  project: { name: 'my-site', path: '/work/my-site' },
  goal: 'A shop that sells tea.\nIn two languages.',
  agents: [
    {
      brand: 'claude',
      name: 'Planner',
      title: 'Claude Code',
      model: 'opus',
      effort: '',
      mode: ''
    }
  ],
  startedAt: '2026-12-19T12:00:00Z'
}

const CATALOG: AgentCatalog = {
  name: 'claude',
  models: [
    { id: 'opus', label: 'Opus', efforts: ['low', 'high'], defaultEffort: 'high' },
    { id: 'haiku', label: 'Haiku', efforts: [] }
  ],
  modes: [{ id: 'plan', label: 'plan' }],
  usage: { windows: [{ label: '5 hours', usedPercent: 13 }] },
  problems: {}
}

/** Gives the screen a snapshot, as the main process would. */
let push: (snapshot: SessionSnapshot) => void
/** Tells the screen where the questions of the agents are, as the main process would. */
let pushQna: (session: string, state: QnaState) => void
/** Where the questions are in a round: nothing handed in, unless the test says more. */
const qna = (more: Partial<QnaState> = {}): QnaState => ({
  round: 1,
  signals: {},
  readBy: [],
  merging: false,
  ...more
})
/** A round where a list waits for the user. */
const waiting = (list: QuestionsList, round = 1): QnaState => qna({ round, list })
/** The number of the next snapshot. */
let version = 1
const api = {
  onSnapshot: vi.fn((listener: (snapshot: SessionSnapshot) => void) => {
    push = listener
    return () => {}
  }),
  sessionSnapshot: vi.fn(async (): Promise<SessionSnapshot | null> => null),
  onQna: vi.fn((listener: (session: string, state: QnaState) => void) => {
    pushQna = listener
    return () => {}
  }),
  sessionWhiteboard: vi.fn(async (): Promise<WhiteboardView | null> => null),
  sessionQna: vi.fn(async (): Promise<QnaState | null> => null),
  mergeQuestions: vi.fn(async () => {}),
  decideQuestions: vi.fn(async () => {}),
  keepDraftAnswers: vi.fn(async () => {}),
  reviewAnswerChanges: vi.fn(async () => {}),
  saveAnswerChanges: vi.fn(async () => {}),
  dropAnswerChanges: vi.fn(async () => {}),
  answerQuestions: vi.fn(async () => {}),
  sendUserMessage: vi.fn(async () => {}),
  stopAgent: vi.fn(async () => {}),
  configureAgent: vi.fn(async () => {}),
  answerPermission: vi.fn(async () => {}),
  readCatalog: vi.fn(async () => CATALOG),
  closeSession: vi.fn(async () => {})
}

beforeEach(() => {
  vi.clearAllMocks()
  window.api = api as unknown as Window['api']
})

/** The Planner as the main process tells it. */
function view(
  status: AgentView['status'],
  activity: Activity[],
  more: Partial<AgentView> = {}
): AgentView {
  return { status, activity, setting: { model: 'opus', effort: '', mode: '' }, ...more }
}

/** The Planner, working or not, with what it was sent and did. */
function planner(
  status: AgentView['status'],
  activity: Activity[],
  more?: Partial<AgentView>
): void {
  act(() =>
    push({
      session: session.id,
      version: version++,
      agents: { Planner: view(status, activity, more) }
    })
  )
}

function show(onClose = vi.fn(), shown: Session = session): void {
  render(
    <TooltipProvider>
      <SessionScreen session={shown} catalogs={{ claude: CATALOG }} onClose={onClose} />
      <Toaster />
    </TooltipProvider>
  )
}

describe('SessionScreen', () => {
  it('shows the goal as the first message of the user in the discussion', () => {
    show()

    const message = within(screen.getByRole('log', { name: 'Discussion' })).getByRole('listitem')
    expect(message).toHaveTextContent('You')
    expect(message).toHaveTextContent('#1')
    expect(message).toHaveTextContent('A shop that sells tea. In two languages.')
    expect(screen.getByRole('button', { name: 'Discussion' })).toHaveAttribute(
      'aria-current',
      'page'
    )
  })

  it('shows the files every agent got with the goal, by name', () => {
    show(vi.fn(), { ...session, files: ['mockup.png', 'spec.pdf'] })

    const files = screen.getByRole('list', { name: 'Files with the message' })
    expect(
      within(files)
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    ).toEqual(['mockup.png', 'spec.pdf'])
    // They only show: the session keeps them.
    expect(within(files).queryByRole('button')).not.toBeInTheDocument()
  })

  it('closes the session', async () => {
    const onClose = vi.fn()
    show(onClose)

    await userEvent.setup().click(screen.getByRole('button', { name: 'Close session' }))

    // The agents stop before the window leaves.
    expect(api.closeSession).toHaveBeenCalledExactlyOnceWith(session.id)
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
  })

  it('lists each agent, waiting, and opens its side', async () => {
    show()
    const agent = screen.getByRole('button', { name: 'Planner' })
    expect(agent.closest('li')).toHaveTextContent('waiting')

    await userEvent.setup().click(agent)

    expect(agent).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('log', { name: 'Activity of Planner' })).toHaveTextContent(
      'Planner has done nothing yet.'
    )
  })

  it('sends a private message to the agent', async () => {
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('button', { name: 'Planner' }))

    await user.type(screen.getByLabelText('Private message to Planner'), 'Read the README{Enter}')

    expect(api.sendUserMessage).toHaveBeenCalledWith(session.id, 'Planner', 'Read the README')
  })

  it('shows the steps while the agent works, and its answer at the end', async () => {
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('button', { name: 'Planner' }))
    const sent: Activity[] = [
      { kind: 'sent', text: 'Read the README' },
      { kind: 'tool', tool: 'Read', detail: 'README.md', toolId: 't1' }
    ]

    planner('working', sent)
    const log = screen.getByRole('log', { name: 'Activity of Planner' })
    expect(within(log).getByText('Sent to the agent')).toBeInTheDocument()
    expect(within(log).getByText('Working: 1 step so far')).toBeInTheDocument()
    expect(within(log).getByText('README.md')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Planner' }).closest('li')).toHaveTextContent(
      'working'
    )
    // No second message while it works; the turn can be stopped.
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Stop this turn' }))
    expect(api.stopAgent).toHaveBeenCalledWith(session.id, 'Planner')

    planner('waiting', [
      ...sent,
      { kind: 'text', text: 'It is a **tea** shop.' },
      { kind: 'turn_end' }
    ])
    expect(within(log).getByText('Worked in 1 step')).toBeInTheDocument()
    // The steps close once the turn has its answer.
    expect(within(log).queryByText('README.md')).not.toBeInTheDocument()
    expect(within(log).getByText('tea').tagName).toBe('STRONG')
  })

  it('copies what was sent to an agent, and what the agent wrote, as written', async () => {
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('button', { name: 'Planner' }))
    planner('waiting', [
      { kind: 'sent', text: 'Read the README' },
      { kind: 'text', text: 'It is a **tea** shop.' },
      { kind: 'turn_end' }
    ])
    const log = screen.getByRole('log', { name: 'Activity of Planner' })

    await user.click(within(log).getByRole('button', { name: 'Copy what was sent to the agent' }))
    expect(await navigator.clipboard.readText()).toBe('Read the README')
    // Copying does not open the message.
    expect(within(log).queryByText('Read the README')).not.toBeInTheDocument()

    await user.click(within(log).getByRole('button', { name: 'Copy what the agent wrote' }))
    expect(await navigator.clipboard.readText()).toBe('It is a **tea** shop.')
  })

  it('shows the secretary in the side bar once it has started, with its chat', async () => {
    const user = userEvent.setup()
    show(vi.fn(), {
      ...session,
      secretary: {
        brand: 'claude',
        name: 'Secretary',
        title: 'Claude Code',
        model: 'haiku',
        effort: '',
        mode: ''
      }
    })
    expect(screen.queryByRole('button', { name: 'Secretary' })).not.toBeInTheDocument()

    act(() =>
      push({
        session: session.id,
        version: version++,
        agents: {
          Planner: view('waiting', []),
          Secretary: view('working', [{ kind: 'sent', text: 'Merge these questions.' }])
        }
      })
    )

    const secretary = screen.getByRole('button', { name: 'Secretary' })
    expect(secretary.closest('li')).toHaveTextContent('working')
    await user.click(secretary)
    expect(screen.getByRole('log', { name: 'Activity of Secretary' })).toBeInTheDocument()
  })

  it('shows the questions of the agents, and sends the answers of the user', async () => {
    const user = userEvent.setup()
    show()
    expect(screen.queryByRole('button', { name: 'Questions' })).not.toBeInTheDocument()

    // Questions of another session are not this one's.
    act(() => pushQna('another', waiting({ questions: [{ text: 'X?', askedBy: [] }] })))
    expect(screen.queryByRole('button', { name: 'Questions' })).not.toBeInTheDocument()

    act(() =>
      pushQna(
        session.id,
        waiting({
          questions: [
            { text: 'Who buys the tea?', askedBy: ['Planner', 'Critic'] },
            { text: 'Is it sold abroad?', askedBy: ['Planner'], suggestedAnswers: ['Yes.', 'No.'] }
          ],
          problem: 'The secretary could not merge the questions: Not signed in.'
        })
      )
    )

    // They show at once, with their number in the side bar.
    const entry = screen.getByRole('button', { name: 'Questions' })
    expect(entry).toHaveAttribute('aria-current', 'page')
    expect(entry.closest('li')).toHaveTextContent('2')
    const panel = screen.getByRole('form', { name: 'Questions for you' })
    expect(panel).toHaveTextContent('Round 1: 2 questions.')
    expect(within(panel).getByRole('alert')).toHaveTextContent(
      'The secretary could not merge the questions: Not signed in.'
    )
    const [first] = within(
      within(panel).getByRole('list', { name: 'Questions of the agents' })
    ).getAllByRole('listitem')
    expect(within(first).getByRole('list', { name: 'Asked by' })).toHaveTextContent('PlannerCritic')

    // What the user wrote stays while another view shows.
    await user.type(
      within(panel).getByRole('textbox', { name: /Who buys the tea\?/ }),
      'Tea lovers.'
    )
    await user.click(screen.getByRole('button', { name: 'Discussion' }))
    await user.click(screen.getByRole('button', { name: 'Questions' }))
    expect(screen.getByRole('textbox', { name: /Who buys the tea\?/ })).toHaveValue('Tea lovers.')
    expect(screen.getByText(/1\/2 answered\./)).toBeInTheDocument()
    // No question is sent without an answer.
    expect(screen.getByRole('button', { name: 'Send answers' })).toBeDisabled()
    expect(screen.getByText(/Answer every question to send\./)).toBeInTheDocument()

    // A button takes the user to the question still without an answer.
    const next = screen.getByRole('button', { name: 'Next unanswered' })
    await user.click(next)
    expect(screen.getByRole('textbox', { name: /Is it sold abroad\?/ })).toHaveFocus()
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({
      block: 'center',
      behavior: 'smooth'
    })

    // A suggested answer is picked with a click, and can still be changed or taken back.
    const abroad = screen.getByRole('textbox', { name: /Is it sold abroad\?/ })
    const no = screen.getByRole('button', { name: 'No.' })
    await user.click(no)
    expect(abroad).toHaveValue('No.')
    expect(no).toHaveAttribute('aria-pressed', 'true')
    await user.click(no)
    expect(abroad).toHaveValue('')
    await user.click(screen.getByRole('button', { name: 'Yes.' }))
    await user.type(abroad, ' To Japan.')

    // Every question has an answer: there is none to go to.
    expect(screen.getByText(/2\/2 answered\./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Next unanswered' })).not.toBeInTheDocument()

    // One answer for each question.
    await user.click(screen.getByRole('button', { name: 'Send answers' }))
    expect(api.answerQuestions).toHaveBeenCalledWith(session.id, ['Tea lovers.', 'Yes. To Japan.'])

    // Answered: the list goes, and the view shows the next round.
    act(() => pushQna(session.id, qna({ round: 2 })))
    expect(screen.queryByRole('form', { name: 'Questions for you' })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Round 2 of questions' })).toBeInTheDocument()
  })

  it('shows what each agent handed in, and gathers the questions only when the user says so', async () => {
    const user = userEvent.setup()
    api.sessionQna.mockResolvedValueOnce(qna())
    show(vi.fn(), {
      ...session,
      agents: [session.agents[0], { ...session.agents[0], name: 'Critic' }],
      secretary: { ...session.agents[0], name: 'Secretary' }
    })
    await user.click(await screen.findByRole('button', { name: 'Questions' }))

    // Nobody handed anything in: there is nothing to merge.
    const round = screen.getByRole('region', { name: 'Round 1 of questions' })
    const merge = within(round).getByRole('button', { name: 'Merge questions' })
    expect(merge).toBeDisabled()

    // One agent asked; the turn of the other failed.
    planner('waiting', [
      { kind: 'sent', text: 'Ask.' },
      { kind: 'error', text: 'Not signed in.' },
      { kind: 'turn_end' }
    ])
    act(() =>
      pushQna(session.id, qna({ signals: { Critic: { kind: 'asked', questions: ['A?', 'B?'] } } }))
    )
    const rows = within(round).getByRole('list', { name: 'What each agent handed in' })
    const [first, second] = within(rows).getAllByRole('listitem')
    expect(first).toHaveTextContent('Planner')
    expect(first).toHaveTextContent('Handed in nothing: Not signed in.')
    expect(second).toHaveTextContent('2 questions')
    expect(round).toHaveTextContent('Planner handed in nothing: write to it to ask again')

    // The user goes on with what is there.
    await user.click(merge)
    expect(api.mergeQuestions).toHaveBeenCalledWith(session.id)

    // While the secretary merges, no second merge starts.
    act(() =>
      pushQna(
        session.id,
        qna({
          signals: { Critic: { kind: 'asked', questions: ['A?', 'B?'] } },
          merging: true
        })
      )
    )
    expect(within(round).getByRole('button', { name: 'Merging…' })).toBeDisabled()
  })

  it('shows that the questions are closed, and who read the last answers', async () => {
    const user = userEvent.setup()
    api.sessionQna.mockResolvedValueOnce(qna({ round: 2, closed: 'rounds', readBy: ['Planner'] }))
    show()

    await user.click(await screen.findByRole('button', { name: 'Questions' }))

    const closed = screen.getByRole('region', { name: 'Questions closed' })
    expect(closed).toHaveTextContent('The questions are closed')
    expect(within(closed).getByRole('listitem')).toHaveTextContent('Read the answers')
    expect(screen.queryByRole('button', { name: /questions$/ })).not.toBeInTheDocument()
  })

  it('shows that the questions are closed when no agent has one left', async () => {
    const user = userEvent.setup()
    api.sessionQna.mockResolvedValueOnce(
      qna({ round: 3, closed: 'no-questions', signals: { Planner: { kind: 'none' } } })
    )
    show()

    await user.click(await screen.findByRole('button', { name: 'Questions' }))

    expect(screen.getByRole('region', { name: 'Questions closed' })).toHaveTextContent(
      'No agent has a question left after round 2.'
    )
  })

  it('leaves questions to the secretary, and shows what it decided as answers the user can change', async () => {
    const user = userEvent.setup()
    const list: QuestionsList = {
      questions: [
        { text: 'Who buys the tea?', askedBy: ['Planner'] },
        { text: 'Is it sold abroad?', askedBy: ['Planner'] }
      ]
    }
    api.sessionQna.mockResolvedValueOnce(waiting(list))
    show(vi.fn(), { ...session, secretary: { ...session.agents[0], name: 'Secretary' } })
    const who = await screen.findByRole('textbox', { name: /Who buys the tea\?/ })
    await user.type(who, 'Tea lovers.')

    // One click leaves every question without an answer to the secretary.
    await user.click(
      screen.getByRole('button', { name: 'Let the secretary decide the 1 unanswered' })
    )
    expect(api.decideQuestions).toHaveBeenCalledWith(session.id, [1], ['Tea lovers.', ''])

    // One question alone can be left to it too, also one that has an answer.
    const [first] = screen.getAllByRole('button', { name: 'Let the secretary decide' })
    await user.click(first)
    expect(api.decideQuestions).toHaveBeenLastCalledWith(session.id, [0], ['Tea lovers.', ''])

    // While it decides, the answers wait.
    act(() => pushQna(session.id, waiting({ ...list, deciding: [1] })))
    expect(screen.getAllByText('The secretary is deciding…').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Send answers' })).toBeDisabled()

    // Its decision shows as the answer, marked; what the user wrote stays.
    act(() =>
      pushQna(
        session.id,
        waiting({ ...list, decisions: { 1: { answer: 'No.', reason: 'It is simple.' } } })
      )
    )
    const abroad = screen.getByRole('textbox', { name: /Is it sold abroad\?/ })
    expect(abroad).toHaveValue('No.')
    expect(screen.getByText('Why: It is simple.')).toBeInTheDocument()
    expect(who).toHaveValue('Tea lovers.')
    expect(screen.getByText('Decided by the secretary')).toBeInTheDocument()

    // An answer the user changes is the user's own.
    await user.type(abroad, ' Later maybe.')
    expect(screen.queryByText('Decided by the secretary')).not.toBeInTheDocument()

    // Why the secretary decided nothing shows too.
    act(() =>
      pushQna(
        session.id,
        waiting({ ...list, decideProblem: 'The secretary could not decide: Not signed in.' })
      )
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Not signed in.')
  })

  it('offers no secretary to decide in a session without one', async () => {
    api.sessionQna.mockResolvedValueOnce(
      waiting({ questions: [{ text: 'Who buys the tea?', askedBy: ['Planner'] }] })
    )
    show()

    await screen.findByRole('textbox', { name: /Who buys the tea\?/ })
    expect(
      screen.queryByRole('button', { name: 'Let the secretary decide' })
    ).not.toBeInTheDocument()
  })

  it('shows the whiteboard: the goal, and what the user answered, round by round', async () => {
    const user = userEvent.setup()
    api.sessionWhiteboard.mockResolvedValue({
      goal: session.goal,
      rounds: [
        [
          { question: 'Who buys the tea?', askedBy: ['Planner'], answer: 'Tea lovers.' },
          { question: 'Is it sold abroad?', askedBy: ['Planner'], answer: '' }
        ]
      ]
    })
    show()

    await user.click(screen.getByRole('button', { name: 'Whiteboard' }))

    const board = screen.getByRole('region', { name: 'Whiteboard' })
    expect(within(board).getByRole('region', { name: 'Goal' })).toHaveTextContent(
      'A shop that sells tea.'
    )
    // The answers of the round; each holds a list of its own, of who asked.
    const round = await within(board).findByRole('list', { name: 'Answers of round 1' })
    const [first, second] = [...round.children] as HTMLElement[]
    expect(first).toHaveTextContent('Who buys the tea?')
    expect(first).toHaveTextContent('Tea lovers.')
    expect(within(first).getByRole('list', { name: 'Asked by' })).toHaveTextContent('Planner')
    expect(second).toHaveTextContent('You gave no answer.')
    expect(api.sessionWhiteboard).toHaveBeenCalledWith(session.id)
  })

  /** A whiteboard with one round of two answers, and its view open. */
  async function openBoard(
    user: ReturnType<typeof userEvent.setup>,
    state = qna({ round: 2 }),
    // A dialog that shows at once keeps the user from the view: it leads there itself.
    open = true
  ): Promise<void> {
    api.sessionWhiteboard.mockResolvedValue({
      goal: session.goal,
      rounds: [
        [
          { question: 'Who buys the tea?', askedBy: ['Planner'], answer: 'Tea lovers.' },
          { question: 'Is it sold abroad?', askedBy: ['Planner'], answer: 'No.' }
        ]
      ]
    })
    api.sessionQna.mockResolvedValueOnce(state)
    show()
    if (!open) return
    await user.click(screen.getByRole('button', { name: 'Whiteboard' }))
    await screen.findByText('Is it sold abroad?')
  }

  it('edits the answers of the whiteboard, and hands what changed to the secretary', async () => {
    const user = userEvent.setup()
    await openBoard(user)
    const edit = screen.getByRole('button', { name: 'Edit answers' })

    // While an agent is in a turn, nothing is changed: it could not be told.
    planner('working', [{ kind: 'sent', text: 'Ask.' }])
    expect(edit).toBeDisabled()
    expect(screen.getByText('Wait until every agent has ended its turn.')).toBeInTheDocument()
    planner('waiting', [{ kind: 'sent', text: 'Ask.' }, { kind: 'turn_end' }])

    await user.click(edit)
    const field = screen.getByRole('textbox', { name: 'Answer of question 2 of round 1' })
    expect(field).toHaveValue('No.')
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    expect(screen.getByText(/Nothing is changed yet\./)).toBeInTheDocument()

    // An empty answer is no answer.
    await user.clear(field)
    expect(save).toBeDisabled()
    expect(screen.getByText(/An answer cannot be empty\./)).toBeInTheDocument()
    await user.type(field, 'Yes, to Japan.')
    expect(screen.getByText(/1 answer changed\./)).toBeInTheDocument()
    expect(screen.getByText('Before: No.')).toBeInTheDocument()
    await user.click(save)

    expect(api.reviewAnswerChanges).toHaveBeenCalledWith(session.id, [
      { round: 0, question: 1, answer: 'Yes, to Japan.' }
    ])

    // While the secretary checks, the changes show as not written, and nothing is edited.
    const change = { round: 0, question: 1, answer: 'Yes, to Japan.' }
    act(() =>
      pushQna(session.id, qna({ round: 2, review: { changes: [change], reviewing: true } }))
    )
    expect(screen.getByText('The secretary is checking your changes')).toBeInTheDocument()
    expect(screen.getByText('Not written yet')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit answers' })).not.toBeInTheDocument()

    // No conflict: the changes are written, and the whiteboard is read again.
    api.sessionWhiteboard.mockResolvedValue({
      goal: session.goal,
      rounds: [
        [
          { question: 'Who buys the tea?', askedBy: ['Planner'], answer: 'Tea lovers.' },
          {
            question: 'Is it sold abroad?',
            askedBy: ['Planner'],
            answer: 'Yes, to Japan.',
            before: 'No.',
            changedByUser: true
          }
        ]
      ]
    })
    act(() => pushQna(session.id, qna({ round: 2 })))
    expect(await screen.findByText('Changed by you')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit answers' })).toBeEnabled()
  })

  it('shows the conflicts the secretary found at their answers, to fix, save anyway or drop', async () => {
    const user = userEvent.setup()
    const change = { round: 0, question: 1, answer: 'Yes, to Japan.' }
    await openBoard(
      user,
      qna({
        round: 2,
        review: {
          changes: [change],
          reviewing: false,
          conflicts: [
            {
              round: 0,
              question: 0,
              conflictsWith: 'Round 1, question 2',
              reason: 'Buyers abroad are not counted.',
              proposedAnswer: 'Tea lovers at home and in Japan.'
            }
          ]
        }
      }),
      false
    )

    // The conflicts are raised in a dialog, wherever the user is.
    const dialog = await screen.findByRole('dialog', { name: 'The secretary found 1 conflict' })
    expect(within(dialog).getByText('Who buys the tea?')).toBeInTheDocument()
    expect(within(dialog).getByText('Buyers abroad are not counted.')).toBeInTheDocument()
    const again = within(dialog).getByRole('button', { name: 'Check again' })
    // Nothing new to check before the user takes a proposed answer.
    expect(again).toBeDisabled()

    await user.click(
      within(dialog).getByRole('button', {
        name: 'Use the proposed answer for question 1 of round 1'
      })
    )
    await user.click(again)
    expect(api.reviewAnswerChanges).toHaveBeenCalledWith(session.id, [
      change,
      { round: 0, question: 0, answer: 'Tea lovers at home and in Japan.' }
    ])
    await user.click(within(dialog).getByRole('button', { name: 'Save anyway' }))
    expect(api.saveAnswerChanges).toHaveBeenCalledWith(session.id)

    // The user can write other answers on the whiteboard instead: the conflicts stay there.
    await user.click(within(dialog).getByRole('button', { name: 'Edit on the whiteboard' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Answer of question 2 of round 1' })).toHaveValue(
      'Yes, to Japan.'
    )
    expect(screen.getByText('Buyers abroad are not counted.')).toBeInTheDocument()
    await user.click(
      screen.getByRole('button', { name: 'Use the proposed answer for question 1 of round 1' })
    )
    expect(screen.getByRole('textbox', { name: 'Answer of question 1 of round 1' })).toHaveValue(
      'Tea lovers at home and in Japan.'
    )
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(api.dropAnswerChanges).toHaveBeenCalledWith(session.id)
  })

  it('says why the secretary did not check, and why the answers cannot be edited while questions wait', async () => {
    const user = userEvent.setup()
    api.reviewAnswerChanges.mockRejectedValueOnce(new Error('The changes could not go now.'))
    await openBoard(
      user,
      qna({
        round: 2,
        review: {
          changes: [{ round: 0, question: 1, answer: 'Yes.' }],
          reviewing: false,
          problem: 'The secretary could not check the changes: No network.'
        }
      })
    )

    expect(screen.getByText('The secretary did not check your changes')).toBeInTheDocument()
    expect(screen.getByText(/No network\./)).toBeInTheDocument()
    // What could not be handed in stays on the screen, with the reason.
    await user.click(screen.getByRole('button', { name: 'Check again' }))
    expect(await screen.findByText('The changes could not go now.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Answer of question 2 of round 1' })).toHaveValue(
      'Yes.'
    )

    act(() =>
      pushQna(session.id, waiting({ questions: [{ text: 'Who pays?', askedBy: ['Planner'] }] }, 2))
    )
    expect(screen.getByRole('button', { name: 'Edit answers' })).toBeDisabled()
    expect(
      screen.getByText('Questions wait for your answers: send them first.')
    ).toBeInTheDocument()
  })

  it('keeps what the user writes for the questions, and shows it again in a session opened again', async () => {
    const user = userEvent.setup()
    api.sessionQna.mockResolvedValueOnce(
      waiting({
        questions: [
          { text: 'Who buys the tea?', askedBy: ['Planner'] },
          { text: 'Is it sold abroad?', askedBy: ['Planner'] }
        ],
        draftAnswers: ['Tea lov', '']
      })
    )
    const onClose = vi.fn()
    show(onClose)

    // What was written before comes back.
    const answer = await screen.findByRole('textbox', { name: /Who buys the tea\?/ })
    expect(answer).toHaveValue('Tea lov')

    // What is written now is kept a moment after the last key.
    await user.type(answer, 'ers.')
    await waitFor(() =>
      expect(api.keepDraftAnswers).toHaveBeenLastCalledWith(session.id, ['Tea lovers.', ''])
    )

    // And once more before the session closes.
    api.keepDraftAnswers.mockClear()
    await user.click(screen.getByRole('button', { name: 'Close session' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(api.keepDraftAnswers).toHaveBeenCalledWith(session.id, ['Tea lovers.', ''])
    expect(api.keepDraftAnswers.mock.invocationCallOrder[0]).toBeLessThan(
      api.closeSession.mock.invocationCallOrder[0]
    )
  })

  it('keeps the answers on the screen, and says why, when they could not go', async () => {
    const user = userEvent.setup()
    api.answerQuestions.mockRejectedValueOnce(
      new Error('Wait until every agent has ended its turn, then send the answers.')
    )
    api.sessionQna.mockResolvedValueOnce(
      waiting({ questions: [{ text: 'In which currency?', askedBy: ['Planner'] }] }, 2)
    )
    show()

    // What waited before the screen listened shows too.
    const answer = await screen.findByRole('textbox', { name: /In which currency\?/ })
    await user.type(answer, 'Dong.')
    await user.click(screen.getByRole('button', { name: 'Send answers' }))

    expect(await screen.findByText(/Wait until every agent has ended its turn/)).toBeInTheDocument()
    expect(answer).toHaveValue('Dong.')
  })

  it('asks the user, one request at a time, what the agents ask permission for', async () => {
    const user = userEvent.setup()
    show()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    planner('working', [{ kind: 'sent', text: 'Test it' }], {
      permissions: [
        { id: '1', tool: 'Bash', detail: 'npm test', command: 'npm test\nnpm run lint' },
        {
          id: '2',
          tool: 'Write',
          detail: '/work/my-site/plan.md',
          paths: ['/work/my-site/plan.md']
        }
      ]
    })
    const dialog = screen.getByRole('alertdialog', { name: 'Planner asks permission' })
    expect(dialog).toHaveTextContent('Bash wants to run this command:')
    expect(within(dialog).getByLabelText('The command')).toHaveTextContent('npm test npm run lint')
    expect(dialog).toHaveTextContent('1 more request waits.')
    await user.click(within(dialog).getByRole('button', { name: 'Allow' }))
    expect(api.answerPermission).toHaveBeenCalledWith(session.id, 'Planner', '1', true)

    // The main process takes the answered one away: the next one shows.
    planner('working', [{ kind: 'sent', text: 'Test it' }], {
      permissions: [
        {
          id: '2',
          tool: 'Write',
          detail: '/work/my-site/plan.md',
          paths: ['/work/my-site/plan.md']
        }
      ]
    })
    const next = screen.getByRole('alertdialog', { name: 'Planner asks permission' })
    expect(next).toHaveTextContent('Write: /work/my-site/plan.md')
    expect(next).not.toHaveTextContent('more request')
    await user.click(within(next).getByRole('button', { name: 'Deny' }))
    expect(api.answerPermission).toHaveBeenLastCalledWith(session.id, 'Planner', '2', false)

    planner('working', [{ kind: 'sent', text: 'Test it' }])
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('holds what an agent asks permission for while its tab is behind', () => {
    const page = (shown: boolean): React.JSX.Element => (
      <TooltipProvider>
        <SessionScreen
          session={session}
          catalogs={{ claude: CATALOG }}
          onClose={vi.fn()}
          shown={shown}
        />
      </TooltipProvider>
    )
    const { rerender } = render(page(false))
    planner('working', [{ kind: 'sent', text: 'Test it' }], {
      permissions: [{ id: '1', tool: 'Bash', detail: 'npm test', command: 'npm test' }]
    })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    // The user comes to the tab: the request waits for the answer there.
    rerender(page(true))
    expect(screen.getByRole('alertdialog', { name: 'Planner asks permission' })).toBeVisible()
  })

  it('shows what happened before it listened: the goal the agents got at the start', async () => {
    api.sessionSnapshot.mockResolvedValueOnce({
      session: session.id,
      version: 3,
      agents: { Planner: view('working', [{ kind: 'sent', text: session.goal }]) }
    })
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('button', { name: 'Planner' }))

    expect(await screen.findByText('Sent to the agent')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Planner' }).closest('li')).toHaveTextContent(
      'working'
    )
    expect(api.sessionSnapshot).toHaveBeenCalledWith(session.id)
  })

  it('leaves out the snapshots of another session that runs at the same time', async () => {
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('button', { name: 'Planner' }))

    act(() =>
      push({
        session: 'another',
        version: version++,
        agents: { Planner: view('working', [{ kind: 'sent', text: 'Not here' }]) }
      })
    )

    expect(screen.queryByText('Not here')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Planner' }).closest('li')).toHaveTextContent(
      'waiting'
    )
  })

  it('keeps the newer snapshot when an older one comes late', async () => {
    let answer: (snapshot: SessionSnapshot) => void = () => {}
    api.sessionSnapshot.mockReturnValueOnce(new Promise((done) => (answer = done)))
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('button', { name: 'Planner' }))

    planner('waiting', [{ kind: 'sent', text: 'Hi' }, { kind: 'turn_end' }])
    await act(async () =>
      answer({ session: session.id, version: 0, agents: { Planner: view('working', []) } })
    )

    expect(screen.getByRole('button', { name: 'Planner' }).closest('li')).toHaveTextContent(
      'waiting'
    )
    expect(screen.getByText('Sent to the agent')).toBeInTheDocument()
  })

  it('shows the setting of the agent and its plan left, and changes the setting', async () => {
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('button', { name: 'Planner' }))

    expect(screen.getByRole('combobox', { name: 'Model' })).toHaveTextContent('Opus')
    expect(screen.getByRole('combobox', { name: 'Mode' })).toHaveTextContent('Choose…')
    expect(screen.getByRole('list', { name: 'Plan limits of Planner' })).toHaveTextContent(
      '5 hours: 87%'
    )

    await user.click(screen.getByRole('combobox', { name: 'Mode' }))
    await user.click(screen.getByRole('option', { name: 'plan' }))

    expect(api.configureAgent).toHaveBeenCalledWith(session.id, 'Planner', {
      model: 'opus',
      effort: '',
      mode: 'plan'
    })
  })

  it('shows the id of the conversation once the CLI tells it, and copies the command that resumes it', async () => {
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('button', { name: 'Planner' }))
    expect(
      screen.queryByRole('button', { name: 'Copy the command to resume' })
    ).not.toBeInTheDocument()

    planner('working', [{ kind: 'sent', text: 'Hi' }], { sessionId: 'abc-123' })
    expect(screen.getByText('abc-123')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Copy the command to resume' }))

    expect(await navigator.clipboard.readText()).toBe('claude --resume abc-123')
  })

  it('asks the CLI for its plan left again after a turn ends', async () => {
    show()
    expect(api.readCatalog).not.toHaveBeenCalled()

    planner('waiting', [{ kind: 'sent', text: 'Hi' }, { kind: 'turn_end' }])

    await waitFor(() => expect(api.readCatalog).toHaveBeenCalledWith('claude'))
  })

  it('shows what went wrong with a request', async () => {
    api.sendUserMessage.mockRejectedValueOnce(
      new Error("Error invoking remote method 'api:sendUserMessage': Error: The session is closed.")
    )
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('button', { name: 'Planner' }))

    await user.type(screen.getByLabelText('Private message to Planner'), 'Hi{Enter}')

    // In a notice, without the words of the IPC around it.
    expect(await screen.findByText('The session is closed.')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: /Notifications/ })).toHaveTextContent(
      'The session is closed.'
    )
  })
})
