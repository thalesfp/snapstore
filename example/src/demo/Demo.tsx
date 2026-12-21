import { connect } from "@snapstore/react";
import { demo } from "../stores";

interface DemoHeaderProps {
  memoryOnly: boolean;
  resetFailed: boolean;
  onReset: () => boolean;
  onRetry?: () => void;
}

function DemoHeaderInner({ memoryOnly, resetFailed, onReset, onRetry }: DemoHeaderProps) {
  function reset() {
    if (!onReset()) {
      return;
    }

    window.history.replaceState(null, "", window.location.pathname);
    window.location.reload();
  }

  return (
    <>
      <header className="demo-header">
        <strong>
          <img src={import.meta.env.BASE_URL + "snapstore.svg"} width="30" height="30" alt="" />
          Snapstore
        </strong>

        <nav>
          <button onClick={reset}>Reset demo</button>
          <a
            href="https://github.com/thalesfp/snapstore/tree/main/example"
            target="_blank"
            rel="noreferrer"
          >
            View source <span aria-hidden="true">↗</span>
          </a>
        </nav>
      </header>

      {memoryOnly && (
        <p className="demo-warning" role="alert">
          Changes are in memory only. Reloading will lose unsaved changes.
          {onRetry && <button onClick={onRetry}>Retry save</button>}
        </p>
      )}

      {resetFailed && (
        <p className="demo-warning" role="alert">
          Could not reset the demo. Please try again.
        </p>
      )}
    </>
  );
}

function connectHeader({ status, reset, retrySave }: NonNullable<typeof demo>) {
  return connect(DemoHeaderInner, {
    stores: { status },
    select: ({ status }) => status.getSnapshot(),
    actions: () => ({ onReset: reset, onRetry: retrySave }),
  });
}

const Header = demo && connectHeader(demo);

export function DemoHeader() {
  return Header ? <Header /> : null;
}

export function DemoWelcome({ onStart }: { onStart: () => void }) {
  return (
    <main className="demo-welcome">
      <p className="demo-label">Interactive example</p>
      <h1>Try Snapstore</h1>
      <p>Check off a task to update the count. Switch filters to see the URL change.</p>

      <button onClick={onStart}>
        Open demo <span aria-hidden="true">→</span>
      </button>

      <small>No account needed. Changes stay in this tab.</small>
    </main>
  );
}
