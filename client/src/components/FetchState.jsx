// "loading" or the error with a Try again button, the same on every page
export default function FetchState({ status, error, onRetry, what = 'books' }) {
  if (status === 'loading') {
    return (
      <div className="empty" role="status">
        <span className="spinner" />
        <p>Loading {what}…</p>
      </div>
    );
  }
  if (status === 'error') {
    return (
      <div className="empty" role="alert">
        <h2>Could not load {what}</h2>
        <p>{error}</p>
        {onRetry && (
          <button type="button" className="btn" onClick={onRetry}>
            Try again
          </button>
        )}
      </div>
    );
  }
  return null;
}
