import React, { Component, type ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'
import { getT } from '@/store/useLocale'
import { captureError } from '@/lib/sentry'

interface Props {
  children: ReactNode
  fallback?: ReactNode
}

interface State {
  hasError: boolean
  error: Error | null
  errorInfo: React.ErrorInfo | null
}

/**
 * React Error Boundary
 * 렌더링 중 발생하는 에러를 포착하여 앱 전체가 크래시되는 것을 방지합니다.
 */
export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
    }
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo)
    captureError(error, errorInfo.componentStack)

    this.setState({
      error,
      errorInfo,
    })
  }

  handleReset = () => {
    this.setState({
      hasError: false,
      error: null,
      errorInfo: null,
    })
  }

  render() {
    if (this.state.hasError) {
      // 커스텀 Fallback UI가 제공되었다면 사용
      if (this.props.fallback) {
        return this.props.fallback
      }

      // 기본 에러 화면 (클래스 컴포넌트라 훅 대신 그릴 때의 언어)
      const t = getT()
      return (
        <div className="min-h-screen bg-gradient-to-br from-slate-900 to-black flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-slate-800/50 backdrop-blur-sm border border-red-500/20 rounded-2xl p-8 shadow-2xl">
            <div className="flex items-center gap-3 mb-6">
              <div className="w-12 h-12 bg-red-500/10 rounded-full flex items-center justify-center">
                <AlertTriangle className="w-6 h-6 text-red-500" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-white">{t.dashboard.errorTitle}</h1>
                <p className="text-sm text-white/50">{t.dashboard.errorDetail}</p>
              </div>
            </div>

            {import.meta.env.DEV && this.state.error && (
              <div className="mb-6 p-4 bg-black/30 rounded-lg border border-white/5">
                <p className="text-xs text-red-400 font-mono mb-2">
                  {this.state.error.toString()}
                </p>
                {this.state.errorInfo && (
                  <details className="mt-2">
                    <summary className="text-xs text-white/60 cursor-pointer hover:text-white/80">
                      {t.dashboard.stackTrace}
                    </summary>
                    <pre className="text-[11px] text-white/50 mt-2 overflow-auto max-h-48">
                      {this.state.errorInfo.componentStack}
                    </pre>
                  </details>
                )}
              </div>
            )}

            <div className="flex gap-3">
              <button
                onClick={this.handleReset}
                className="flex-1 py-3 bg-cyan-600 hover:bg-cyan-500 text-white font-semibold rounded-xl transition-all"
              >
                {t.common.retry}
              </button>
              <button
                onClick={() => window.location.reload()}
                className="flex-1 py-3 bg-white/10 hover:bg-white/20 text-white font-semibold rounded-xl transition-all"
              >
                {t.dashboard.reload}
              </button>
            </div>

            <p className="text-xs text-white/50 text-center mt-6">
              {t.dashboard.errorHint}
            </p>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}
