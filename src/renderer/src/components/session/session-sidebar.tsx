import { LoaderCircle, Square, type LucideIcon } from 'lucide-react'
import type { Session, SessionSnapshot } from '@shared/api'
import { AgentLogo } from '@/components/agent-logo'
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
 * The sidebar of a session: its views, then the side of each agent with
 * whether it works, and at the foot the button that closes the session.
 */
export function SessionSidebar({
  views,
  agents,
  snapshot,
  tab,
  onTab,
  onClose
}: {
  views: SessionView[]
  /** The agents that have a side, in their order. */
  agents: Session['agents']
  snapshot: SessionSnapshot
  /** The key of the view on screen, or the name of the agent whose side shows. */
  tab: string
  onTab: (tab: string) => void
  onClose: () => void
}): React.JSX.Element {
  return (
    // The sidebar fills this row, under the status bar, and not the window.
    <Sidebar collapsible="icon" className="absolute h-full">
      <SidebarHeader>
        <SidebarTrigger aria-label="Collapse or expand the sidebar" />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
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
              {agents.map((agent) => {
                const status = snapshot.agents[agent.name]?.status ?? 'waiting'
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
                        <AgentLogo agent={agent.brand} style={{ color: agentColor(agent.brand) }} />
                      )}
                      <span>{agent.name}</span>
                    </SidebarMenuButton>
                    <SidebarMenuBadge
                      className={cn(
                        'font-normal',
                        status === 'failed' ? 'text-destructive' : 'text-muted-foreground'
                      )}
                    >
                      {status}
                    </SidebarMenuBadge>
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </nav>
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
