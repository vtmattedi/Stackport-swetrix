import { Outlet } from 'react-router'

import { ShellProvider } from './ShellContext'
import Sidebar from './Sidebar'
import Topbar from './Topbar'

/** Sidebar and topbar around every signed-in page. */
const AppShell = ({ children }: { children?: React.ReactNode }) => (
  <ShellProvider>
    <div className='flex min-h-svh bg-gray-50 dark:bg-slate-950'>
      <Sidebar />
      <div className='flex min-w-0 flex-1 flex-col'>
        <Topbar />
        <main className='min-w-0 flex-1'>{children ?? <Outlet />}</main>
      </div>
    </div>
  </ShellProvider>
)

export default AppShell
