import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <section className="empty">
      <h1>404</h1>
      <p>There is no such page.</p>
      <Link to="/library">Back to the library</Link>
    </section>
  );
}
