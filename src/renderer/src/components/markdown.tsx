import ReactMarkdown from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import { cn } from '@/lib/utils'

/** Shows Markdown that an agent wrote. Raw HTML in it is shown as text, never run. */
export function Markdown({
  text,
  className
}: {
  text: string
  className?: string
}): React.JSX.Element {
  return (
    <div className={cn('markdown text-sm', className)}>
      <ReactMarkdown
        // Tables and task lists; and a line break where the agent wrote one.
        remarkPlugins={[remarkGfm, remarkBreaks]}
        components={{
          // Links leave the app: the main process opens them in the browser.
          a: ({ href, title, children }) => (
            <a href={href} title={title} target="_blank" rel="noreferrer">
              {children}
            </a>
          )
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
}
