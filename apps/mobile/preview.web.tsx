import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { Home } from './Home.web'
import { Workspace } from './Workspace'
import { snapshot } from './demo'

function Preview() {
  const [width, setWidth] = useState(390)
  return (
    <>
      <header>
        <strong>Tuck · תצוגת מובייל</strong>
        <select
          aria-label="רוחב מסך"
          dir="ltr"
          value={width}
          onChange={(e) => setWidth(Number(e.target.value))}
        >
          {[320, 360, 390, 412, 440].map((n) => (
            <option key={n} value={n}>
              {n} px
            </option>
          ))}
        </select>
      </header>
      <main style={{ width }}>
        <SafeAreaProvider>
          <Workspace
            data={snapshot}
            previewHome={(props) => <Home {...props} />}
          />
        </SafeAreaProvider>
      </main>
    </>
  )
}
createRoot(document.getElementById('root')!).render(<Preview />)
