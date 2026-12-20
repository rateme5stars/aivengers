import { EllipsisVertical, MessagesSquare, Square } from 'lucide-react'
import type { Project, Session } from '@shared/api'
import { AppLogo } from '@/components/app-logo'
import { Discussion } from '@/components/session/discussion'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger
} from '@/components/ui/sidebar'
import { useTheme } from '@/hooks/use-theme'
import type { Theme } from '@/lib/theme'

const PANEL = 'mt-0 flex min-h-0 min-w-0 flex-1 flex-col'

/** The foot of the sidebar: the app and the project, with a menu for how the window looks. */
function SessionFooter({ project }: { project: Project }): React.JSX.Element {
  const { theme, setTheme } = useTheme()
  return (
    <SidebarFooter className="border-t">
      <SidebarMenu>
        <SidebarMenuItem>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <SidebarMenuButton size="lg" aria-label="AIvengers: theme" title={project.path}>
                {/* In a frame of its own: the button would size a bare icon as a small one. */}
                <div className="flex aspect-square size-8 items-center justify-center">
                  <AppLogo className="size-6" />
                </div>
                <div className="grid flex-1 text-left leading-tight">
                  <span className="truncate text-sm font-semibold">AIvengers</span>
                  <span className="truncate text-xs text-muted-foreground">{project.name}</span>
                </div>
                <EllipsisVertical className="ml-auto" />
              </SidebarMenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="right" align="end" className="min-w-44">
              <DropdownMenuLabel>Theme</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={theme}
                onValueChange={(value) => setTheme(value as Theme)}
              >
                <DropdownMenuRadioItem value="system">System</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarFooter>
  )
}

/** A session: the discussion, with the goal as the user's first message. */
export function SessionScreen({
  session,
  onClose
}: {
  session: Session
  onClose: () => void
}): React.JSX.Element {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-2 text-sm">
        <div className="ml-auto flex gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>
            <Square data-icon="inline-start" />
            Close session
          </Button>
        </div>
      </div>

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
                    <SidebarMenuButton tooltip="Discussion" isActive aria-current="page">
                      <MessagesSquare />
                      <span>Discussion</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </nav>
            </SidebarGroup>
          </SidebarContent>
          <SessionFooter project={session.project} />
        </Sidebar>

        <main className={PANEL}>
          <Discussion messages={[{ seq: 1, body: session.goal, time: session.startedAt }]} />
        </main>
      </SidebarProvider>
    </div>
  )
}
