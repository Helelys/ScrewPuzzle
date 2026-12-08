import './style.css'
import { startApp } from './app/shell'

// The app boots on the menu: no game is created (or downloaded) until the player opens one.
const app = startApp()

// Vite HMR: tear the previous instance down so edits don't stack up screens, listeners or games.
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    app.destroy()
  })
}
