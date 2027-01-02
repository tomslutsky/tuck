import { SafeAreaProvider } from 'react-native-safe-area-context'
import { Connection } from './Connection'
import { HomeNative } from './HomeNative'
import { Workspace } from './Workspace'

export default function App() {
  return (
    <SafeAreaProvider>
      <Connection
        render={(snapshot, settings) => {
          const data =
            snapshot ?? (require('./demo') as typeof import('./demo')).snapshot
          return (
            <Workspace
              data={data}
              demo={snapshot == null}
              settings={settings}
              nativeHome={HomeNative}
            />
          )
        }}
      />
    </SafeAreaProvider>
  )
}
