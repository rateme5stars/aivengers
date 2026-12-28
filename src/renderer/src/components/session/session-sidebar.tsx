import {
  ArrowLeftRight,
  Coffee,
  Ellipsis,
  LoaderCircle,
  Plus,
  ShieldOff,
  Square,
  UserMinus,
  type LucideIcon
} from 'lucide-react'
import type { RoomAgent, SessionSnapshot } from '@shared/api'
import { AgentLogo } from '@/components/agent-logo'
import { Badge } from '@/components/ui/badge'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger
} from '@/components/ui/sidebar'
import { agentColor } from '@/lib/agents'
import { cn } from '@/lib/utils'

/** A view of the session that is no agent's own side: the room, the whiteboard… */
export interface SessionView {
  /** What the screen calls it; no agent has this name. */
  key: string
  label: string
  tooltip: string
  icon: LucideIcon
  /** How many things wait for the user there, when some do. */
  badge?: number
}

/**
 * The sidebar of a session, in two sections: its views, then the side of
 * each agent with whether it works, the agents of one CLI side by side. At
 * the foot, the button that closes the session.
 */
export function SessionSidebar({
  views,
  agents,
  snapshot,
  tab,
  unfenced = false,
  onTab,
  onClose,
  onAdd,
  onBreak,
  onSwap,
  onRemove
}: {
  views: SessionView[]
  /** The agents of the session now, in their order, each as it stands; not those that left. */
  agents: RoomAgent[]
  snapshot: SessionSnapshot
  /** The key of the view on screen, or the name of the agent whose side shows. */
  tab: string
  /** Whether the user started the session without a fence: it shows for as long as the session does. */
  unfenced?: boolean
  onTab: (tab: string) => void
  onClose: () => void
  /** Opens the form that adds an agent to the session. */
  onAdd: () => void
  /** Puts an agent on a break. */
  onBreak: (agent: string) => void
  /** Opens the form that puts a new agent in the place of one. */
  onSwap: (agent: string) => void
  /** Asks before an agent is taken out for good. */
  onRemove: (agent: string) => void
}): React.JSX.Element {
  const inSession = agents.length
  // The agents of one CLI stand together, the CLIs in the order their first agent came.
  const brands = [...new Set(agents.map((agent) => agent.brand))]
  const byBrand = brands.flatMap((brand) => agents.filter((agent) => agent.brand === brand))
  return (
    // The sidebar fills this row, under the status bar, and not the window.
    <Sidebar collapsible="icon" className="absolute h-full">
      <SidebarHeader className="flex-row items-center justify-between group-data-[collapsible=icon]:flex-col">
        <SidebarTrigger aria-label="Collapse or expand the sidebar" />
        {unfenced && (
          <Badge
            variant="outline"
            className="tone tone-warn"
            title="This session runs without a fence: nothing holds the agents to the paths closed in the project."
          >
            <ShieldOff data-icon="inline-start" aria-hidden />
            <span className="group-data-[collapsible=icon]:sr-only">No fence</span>
          </Badge>
        )}
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Session</SidebarGroupLabel>
          <SidebarGroupContent>
            <nav aria-label="Session views">
              <SidebarMenu>
                {views.map((view) => (
                  <SidebarMenuItem key={view.key}>
                    <SidebarMenuButton
                      tooltip={view.tooltip}
                      isActive={tab === view.key}
                      aria-current={tab === view.key ? 'page' : undefined}
                      onClick={() => onTab(view.key)}
                    >
                      <view.icon />
                      <span>{view.label}</span>
                    </SidebarMenuButton>
                    {view.badge !== undefined && <SidebarMenuBadge>{view.badge}</SidebarMenuBadge>}
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </nav>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Agents</SidebarGroupLabel>
          <SidebarGroupContent>
            <nav aria-label="Agents">
              <SidebarMenu>
                {byBrand.map((agent) => {
                  const status = snapshot.agents[agent.name]?.status ?? 'waiting'
                  const working = status === 'working'
                  // Where it stands, when that says more than what its CLI does.
                  const standing =
                    agent.presence === 'break'
                      ? 'on a break'
                      : agent.presence === 'joining' && !working
                        ? 'joining'
                        : status
                  const menu = agent.presence === 'present' || agent.presence === 'away'
                  return (
                    <SidebarMenuItem key={agent.name}>
                      <SidebarMenuButton
                        tooltip={agent.name}
                        isActive={tab === agent.name}
                        aria-current={tab === agent.name ? 'page' : undefined}
                        onClick={() => onTab(agent.name)}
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
                      <SidebarMenuBadge
                        className={cn(
                          'font-normal',
                          standing === 'failed' ? 'text-destructive' : 'text-muted-foreground',
                          // Beside the button of its menu, when it has one.
                          (menu || agent.presence === 'break') && 'right-7'
                        )}
                      >
                        {standing}
                      </SidebarMenuBadge>
                      {(menu || agent.presence === 'break') && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <SidebarMenuAction aria-label={`Manage ${agent.name}`}>
                              <Ellipsis />
                            </SidebarMenuAction>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent side="right" align="start" className="w-56">
                            {working && (
                              <>
                                <DropdownMenuLabel className="font-normal text-muted-foreground">
                                  {agent.name} is in a turn: stop it, or wait for its end.
                                </DropdownMenuLabel>
                                <DropdownMenuSeparator />
                              </>
                            )}
                            {agent.presence === 'break' ? (
                              <DropdownMenuLabel className="font-normal text-muted-foreground">
                                It comes back with the next message you send it by name.
                              </DropdownMenuLabel>
                            ) : (
                              <DropdownMenuItem
                                disabled={working}
                                onSelect={() => onBreak(agent.name)}
                              >
                                <Coffee />
                                Take a break
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem
                              disabled={working}
                              onSelect={() => onSwap(agent.name)}
                            >
                              <ArrowLeftRight />
                              Swap…
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              variant="destructive"
                              // A session keeps one agent at least.
                              disabled={working || inSession <= 1}
                              onSelect={() => onRemove(agent.name)}
                            >
                              <UserMinus />
                              Remove…
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </SidebarMenuItem>
                  )
                })}
                <SidebarMenuItem>
                  <SidebarMenuButton tooltip="Add agent" onClick={onAdd}>
                    <Plus />
                    <span>Add agent</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </nav>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      {/* As tall as the message field beside it, so that the two lines above them meet. */}
      <SidebarFooter className="h-[65px] justify-center border-t">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip="Close session" onClick={onClose}>
              <Square />
              <span>Close session</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
