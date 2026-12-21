import { demo } from "../stores";

export function DemoHeader() {
  function reset() {
    demo?.reset();
    window.history.replaceState(null, "", window.location.pathname);
    window.location.reload();
  }
  return (
    <header className="demo-header">
      <strong><img src={import.meta.env.BASE_URL + "snapstore.svg"} width="30" height="30" alt="" />Snapstore</strong>
      <nav>
        <button onClick={reset}>Reset demo</button>
        <a href="https://github.com/thalesfp/snapstore/tree/main/example" target="_blank" rel="noreferrer">
          View source <span aria-hidden="true">↗</span>
        </a>
      </nav>
    </header>
  );
}

export function DemoWelcome({ onStart }: { onStart: () => void }) {
  return (
    <main className="demo-welcome">
      <p className="demo-label">Interactive example</p>
      <h1>Try Snapstore</h1>
      <p>Check off a task to update the count. Switch filters to see the URL change.</p>
      <button onClick={onStart}>Open demo <span aria-hidden="true">→</span></button>
      <small>No account needed. Changes stay in this tab.</small>
    </main>
  );
}
