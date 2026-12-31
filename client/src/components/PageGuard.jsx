// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { Component } from 'react';
import FetchState from './FetchState.jsx';

// a mistake in one page must not take away the whole program: without this only an empty background stays.
// place = the address, another page is tried again
export default class PageGuard extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidUpdate({ place }) {
    if (this.state.error && place !== this.props.place) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return <FetchState status="error" what="the page" error={String(this.state.error.message ?? this.state.error)} onRetry={() => this.setState({ error: null })} />;
  }
}
