import React, { Component, ErrorInfo, ReactNode, useState, useEffect } from 'react';
import LiveAgent from './components/LiveAgent';
import MembershipProposalStandalonePage from './components/MembershipProposalStandalonePage';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class VoyagerErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || String(error || 'Unexpected rendering error'),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.warn('Voyager UI recovered from render error:', error, info?.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full bg-[#0D224A] text-white flex items-center justify-center p-6 font-sans">
          <div className="max-w-md w-full bg-white text-[#1A1816] rounded-2xl p-6 shadow-2xl space-y-4">
            <h1 className="text-base font-bold uppercase tracking-wide">USA Voyager</h1>
            <p className="text-sm text-[#4B443C]">
              Something interrupted rendering this view. Reloading usually resolves it.
            </p>
            {this.state.errorMessage && (
              <p className="text-xs font-mono bg-neutral-100 text-neutral-700 p-3 rounded-lg break-words">
                {this.state.errorMessage}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-full bg-[#0D224A] text-white text-xs font-semibold cursor-pointer hover:opacity-90"
              >
                Reload
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    window.location.hash = '';
                  } catch {
                    // ignore
                  }
                  window.location.reload();
                }}
                className="px-4 py-2 rounded-full border border-neutral-300 text-[#1A1816] text-xs font-medium cursor-pointer hover:bg-neutral-50"
              >
                Return Home
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function isStandaloneProposalHash(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hash.replace(/^#\/?/, '').split('?')[0].toLowerCase();
  return h === 'membership-proposal';
}

const App: React.FC = () => {
  const [isWidgetMode, setIsWidgetMode] = useState(false);
  const [isWidgetOpen, setIsWidgetOpen] = useState(false);
  const [isStandaloneProposal, setIsStandaloneProposal] = useState<boolean>(() =>
    isStandaloneProposalHash()
  );

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get('mode') === 'widget') {
      setIsWidgetMode(true);
    }
    const handleHashChange = () => {
      setIsStandaloneProposal(isStandaloneProposalHash());
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  if (isStandaloneProposal) {
    return (
      <VoyagerErrorBoundary>
        <MembershipProposalStandalonePage />
      </VoyagerErrorBoundary>
    );
  }

  if (!isWidgetMode) {
    return (
      <VoyagerErrorBoundary>
        <LiveAgent isWidgetMode={false} />
      </VoyagerErrorBoundary>
    );
  }

  return (
    <div className="fixed bottom-0 right-0 p-4 z-50 flex flex-col items-end">
        {isWidgetOpen && (
            <div className="mb-4 w-[350px] h-[500px] shadow-2xl origin-bottom-right transition-all">
                <LiveAgent isWidgetMode={true} onClose={() => setIsWidgetOpen(false)} />
            </div>
        )}

        <button 
            onClick={() => setIsWidgetOpen(!isWidgetOpen)}
            className="w-16 h-16 rounded-full bg-neutral-800 border border-white/20 flex items-center justify-center shadow-[0_0_15px_rgba(255,255,255,0.2)] hover:scale-110 hover:bg-neutral-750 transition-all duration-300 group"
        >
            {isWidgetOpen ? (
                <svg className="w-8 h-8 text-white group-hover:text-yellow-400 transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
            ) : (
                <div className="relative">
                    <div className="absolute inset-0 bg-yellow-500 rounded-full opacity-0 group-hover:opacity-20 animate-ping"></div>
                    <svg className="w-8 h-8 text-white group-hover:text-yellow-400 transition-colors" fill="currentColor" viewBox="0 0 24 24">
                        <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z"/>
                        <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z"/>
                    </svg>
                </div>
            )}
        </button>
    </div>
  );
};

export default App;
