import { Component, type ErrorInfo, type ReactNode } from 'react'
import { controllerService } from '@/service/controller.service'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
  errorMessage: string
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props)
    this.state = {
      hasError: false,
      errorMessage: '',
    }
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected application error',
    }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('ErrorBoundary caught application error:', error, errorInfo)
    try {
      controllerService.releaseAllInputs()
    } catch {
      // ignore cleanup failures
    }
  }

  private handleRecover = () => {
    this.setState({ hasError: false, errorMessage: '' })
  }

  private handleReturnToDevices = () => {
    this.setState({ hasError: false, errorMessage: '' })
    window.location.hash = '#/devices'
  }

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children
    }

    return (
      <div className="fixed inset-0 flex flex-col items-center justify-center bg-slate-950 px-6 text-center text-white">
        <div className="max-w-md rounded-2xl border border-white/15 bg-slate-900/90 p-6 shadow-2xl">
          <h2 className="mb-2 text-lg font-semibold text-white">Interface Recovered from an Error</h2>
          <p className="mb-5 break-words text-xs text-slate-300">{this.state.errorMessage}</p>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={this.handleRecover}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 active:scale-95"
            >
              Resume View
            </button>
            <button
              type="button"
              onClick={this.handleReturnToDevices}
              className="rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-medium text-white hover:bg-white/20 active:scale-95"
            >
              Back to Devices
            </button>
          </div>
        </div>
      </div>
    )
  }
}
