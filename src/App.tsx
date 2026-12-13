import './App.css'

function App() {
  return (
    <div className="app">
      <header className="app-header">
        <h1>Tender App</h1>
      </header>
      <main className="app-main">
        <section className="empty-state">
          <h2>Welcome</h2>
          <p>No tenders yet. Connect a data source to start managing tenders.</p>
        </section>
      </main>
    </div>
  )
}

export default App
