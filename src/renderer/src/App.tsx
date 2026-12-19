import { ThemeMenu } from '@/components/theme-menu'

function App(): React.JSX.Element {
  return (
    <header className="flex items-center justify-between border-b px-6 py-3">
      <h1 className="text-lg font-semibold">AIvengers</h1>
      <ThemeMenu />
    </header>
  )
}

export default App
