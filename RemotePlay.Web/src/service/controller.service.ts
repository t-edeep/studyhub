import * as signalR from '@microsoft/signalr'
import {
  ControllerLightbarEvent,
  ControllerRumbleEvent,
  ControllerRumblePayload,
  ControllerTriggerEffectsEvent,
} from '@/types/controller'
import type { DualSenseMotion, DualSenseTouchSlot } from '@/service/dualsense-hid.service'
import { getApiBaseUrl, getHubUrl } from '@/utils/backend-url'
import { resetVirtualJoystick, setVirtualTrigger } from '@/hooks/use-streaming-connection/virtual-joystick-state'

// 控制器按钮类型
export type ControllerButtonAction = 'press' | 'release' | 'tap'

// PS5 按键掩码（与后端 ControllerService.GetButtonMask 完全一致）
const BUTTON_BIT_MASKS: Record<string, number> = {
  CROSS: 0x0001,
  CIRCLE: 0x0002,
  SQUARE: 0x0004,
  TRIANGLE: 0x0008,
  LEFT: 0x0010,
  DPAD_LEFT: 0x0010,
  UP: 0x0020,
  DPAD_UP: 0x0020,
  RIGHT: 0x0040,
  DPAD_RIGHT: 0x0040,
  DOWN: 0x0080,
  DPAD_DOWN: 0x0080,
  L1: 0x0100,
  R1: 0x0200,
  OPTIONS: 0x1000,
  SHARE: 0x2000,
  L3: 0x4000,
  R3: 0x8000,
  PS: 0x10000,
  TOUCHPAD: 0x100000,
}

// 控制器连接状态
export interface ControllerConnectionState {
  isConnected: boolean
  isConnecting: boolean
  error?: string
}

// SignalR + WebRTC DataChannel 双通道低延迟控制器连接类
export class ControllerService {
  private connection: signalR.HubConnection | null = null
  private dataChannel: RTCDataChannel | null = null
  private isConnecting = false
  private isManualDisconnect = false
  private sessionId: string | null = null
  private stateSeq = 0
  private pressedButtons: Set<string> = new Set()
  private tapTimers: Map<string, ReturnType<typeof setTimeout>> = new Map()
  private analogL2 = 0
  private analogR2 = 0
  private lastStick = { lx: 0, ly: 0, rx: 0, ry: 0 }
  private connectionStateListeners: Set<(state: ControllerConnectionState) => void> = new Set()
  private rumbleListeners: Set<(event: ControllerRumbleEvent) => void> = new Set()
  private triggerEffectsListeners: Set<(event: ControllerTriggerEffectsEvent) => void> = new Set()
  private lightbarListeners: Set<(event: ControllerLightbarEvent) => void> = new Set()
  private motionResetListeners: Set<() => void> = new Set()

  constructor() {
    if (typeof window !== 'undefined') {
      const releaseOnBackground = () => {
        if (this.pressedButtons.size > 0 || this.analogL2 > 0 || this.analogR2 > 0) {
          this.releaseAllInputs()
        }
      }
      window.addEventListener('blur', releaseOnBackground)
      window.addEventListener('pagehide', releaseOnBackground)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') {
          releaseOnBackground()
        }
      })
    }
  }

  /**
   * 绑定 WebRTC DataChannel（局域网 UDP 直连，~1-3ms 超低延迟，绕过公网隧道排队）
   */
  attachDataChannel(channel: RTCDataChannel | null): void {
    this.dataChannel = channel
    if (!channel) {
      return
    }

    const syncWhenOpen = () => {
      if (this.sessionId) {
        this.pushAuthoritativeState(true)
        this.notifyStateChange({ isConnected: true, isConnecting: false })
      }
    }

    if (channel.readyState === 'open') {
      syncWhenOpen()
    } else {
      channel.addEventListener('open', syncWhenOpen, { once: true })
    }
  }

  private trySendViaDataChannel(payload: Record<string, unknown>): boolean {
    if (
      this.dataChannel &&
      this.dataChannel.readyState === 'open' &&
      this.sessionId &&
      this.dataChannel.bufferedAmount < 65536
    ) {
      try {
        this.dataChannel.send(JSON.stringify({ ...payload, sid: this.sessionId }))
        return true
      } catch {
        return false
      }
    }
    return false
  }

  private computeButtonsMask(): { low: number; high: number; digitalL2: boolean; digitalR2: boolean } {
    let mask = 0
    let digitalL2 = false
    let digitalR2 = false
    this.pressedButtons.forEach((btn) => {
      if (btn === 'L2') {
        digitalL2 = true
      } else if (btn === 'R2') {
        digitalR2 = true
      } else {
        const bit = BUTTON_BIT_MASKS[btn]
        if (bit) {
          mask |= bit
        }
      }
    })
    return {
      low: mask >>> 0,
      high: 0,
      digitalL2,
      digitalR2,
    }
  }

  /**
   * 发送带单调序号的完整按键/扳机/摇杆快照（幂等同步，彻底杜绝丢包或乱序导致 R2/按键卡死）
   */
  pushAuthoritativeState(includeSticks = false): boolean {
    if (!this.sessionId) {
      return false
    }

    const seq = ++this.stateSeq
    const { low, high, digitalL2, digitalR2 } = this.computeButtonsMask()
    const l2Val = digitalL2 ? 1 : this.analogL2
    const r2Val = digitalR2 ? 1 : this.analogR2

    const dcPayload: Record<string, unknown> = {
      t: 'state',
      seq,
      bl: low,
      bh: high,
      dl2: digitalL2,
      dr2: digitalR2,
      l2: l2Val,
      r2: r2Val,
    }
    if (includeSticks) {
      dcPayload.lx = this.lastStick.lx
      dcPayload.ly = this.lastStick.ly
      dcPayload.rx = this.lastStick.rx
      dcPayload.ry = this.lastStick.ry
    }

    if (this.trySendViaDataChannel(dcPayload)) {
      return true
    }

    if (this.connection && this.connection.state === signalR.HubConnectionState.Connected) {
      this.connection
        .send(
          'SyncState',
          this.sessionId,
          seq,
          low,
          high,
          digitalL2,
          digitalR2,
          includeSticks ? this.lastStick.lx : null,
          includeSticks ? this.lastStick.ly : null,
          includeSticks ? this.lastStick.rx : null,
          includeSticks ? this.lastStick.ry : null,
          l2Val,
          r2Val
        )
        .catch(() => undefined)
      return true
    }

    return false
  }

  /**
   * 设置虚拟或实体线性扳机值（0 ~ 1），立即以 0ms 延迟同步到主机
   */
  setAnalogTrigger(trigger: 'L2' | 'R2', value: number): void {
    const clamped = Math.max(0, Math.min(1, value))
    if (trigger === 'L2') {
      this.analogL2 = clamped
      if (clamped <= 0) {
        this.pressedButtons.delete('L2')
      }
      setVirtualTrigger('l2', clamped, clamped > 0)
    } else {
      this.analogR2 = clamped
      if (clamped <= 0) {
        this.pressedButtons.delete('R2')
      }
      setVirtualTrigger('r2', clamped, clamped > 0)
    }
    this.pushAuthoritativeState(false)
  }

  /**
   * 立即释放所有按键、扳机与摇杆（失焦、切后台、手柄卸载或断连恢复时兜底）
   */
  releaseAllInputs(): void {
    this.tapTimers.forEach((timer) => clearTimeout(timer))
    this.tapTimers.clear()
    this.pressedButtons.clear()
    this.analogL2 = 0
    this.analogR2 = 0
    this.lastStick = { lx: 0, ly: 0, rx: 0, ry: 0 }
    resetVirtualJoystick()

    if (!this.sessionId) {
      return
    }

    this.stateSeq++
    if (!this.trySendViaDataChannel({ t: 'reset' })) {
      if (this.connection && this.connection.state === signalR.HubConnectionState.Connected) {
        this.connection.send('ReleaseAll', this.sessionId).catch(() => undefined)
      }
    }
    this.pushAuthoritativeState(true)
  }

  /**
   * 连接到控制器 Hub
   */
  async connect(sessionId: string): Promise<void> {
    // 防止并发连接
    if (this.isConnecting) {
      console.warn('SignalR 连接正在进行中，跳过重复连接')
      return
    }

    // 如果已经连接且状态正常，直接返回
    if (
      this.connection &&
      this.connection.state === signalR.HubConnectionState.Connected &&
      this.sessionId === sessionId
    ) {
      console.log('SignalR 已连接，跳过重复连接')
      this.notifyStateChange({ isConnected: true, isConnecting: false })
      return
    }

    this.isConnecting = true
    this.sessionId = sessionId
    this.notifyStateChange({ isConnected: false, isConnecting: true })

    try {
      // 如果已有连接但在非正常状态，先清理
      if (this.connection) {
        const currentState = this.connection.state
        if (currentState === signalR.HubConnectionState.Connecting) {
          console.warn('检测到连接正在进行中，等待完成...')
          // 等待最多3秒让连接完成
          for (let i = 0; i < 30; i++) {
            await new Promise((resolve) => setTimeout(resolve, 100))
            if (this.connection.state === signalR.HubConnectionState.Connected) {
              this.isConnecting = false
              this.notifyStateChange({ isConnected: true, isConnecting: false })
              return
            }
            if (this.connection.state === signalR.HubConnectionState.Disconnected) {
              break
            }
          }
        }

        // 只有在非 Connecting 状态时才断开
        if (this.connection.state !== signalR.HubConnectionState.Connecting) {
          await this.disconnect()
        } else {
          try {
            await this.connection.stop()
          } catch (e) {
            // 忽略错误
          }
          this.connection = null
        }
      }

      console.log('🔌 正在连接 SignalR 控制器...')

      const hubUrl = getHubUrl('controller')

      this.connection = new signalR.HubConnectionBuilder()
        .withUrl(hubUrl, {
          accessTokenFactory: () => {
            const token = localStorage.getItem('auth_token')
            return token || ''
          },
          transport: signalR.HttpTransportType.WebSockets | signalR.HttpTransportType.LongPolling,
        })
        .withAutomaticReconnect({
          nextRetryDelayInMilliseconds: (retryContext) => {
            // 重试策略：前3次快速重试，之后逐渐增加间隔
            if (retryContext.previousRetryCount < 3) {
              return 1000 // 1秒
            } else {
              return Math.min(30000, 1000 * Math.pow(2, retryContext.previousRetryCount - 2)) // 最多30秒
            }
          },
        })
        .build()

      // 注册事件（在 start 之前）
      this.connection.on('ControllerConnected', (success: boolean) => {
        if (success) {
          console.log('✅ 控制器已通过 SignalR 连接')
          this.notifyStateChange({ isConnected: true, isConnecting: false })
        } else {
          console.warn('⚠️ 控制器连接返回失败')
        }
      })

      this.connection.on('ControllerStarted', (success: boolean) => {
        if (success) {
          console.log('✅ 控制器已启动:', success)
          this.notifyStateChange({ isConnected: true, isConnecting: false })
        } else {
          console.warn('⚠️ 控制器启动失败:', success)
        }
      })

      this.connection.on('Error', (message: string) => {
        if (message && message.includes('已连接')) {
          console.log('ℹ️ SignalR 提示:', message)
          this.notifyStateChange({ isConnected: true, isConnecting: false })
        } else {
          console.error('❌ SignalR 错误:', message)
          this.notifyStateChange({ isConnected: false, isConnecting: false, error: message })
        }
      })

      this.connection.on('ControllerRumble', (payload: ControllerRumblePayload) => {
        const event = this.normalizeRumblePayload(payload)
        if (event) {
          this.notifyRumble(event)
        }
      })

      this.connection.on('ControllerTriggerEffects', (payload: Partial<ControllerTriggerEffectsEvent>) => {
        if (!payload || !Array.isArray(payload.left) || !Array.isArray(payload.right)) {
          return
        }
        const event: ControllerTriggerEffectsEvent = {
          typeLeft: Number(payload.typeLeft) || 0,
          left: payload.left.map(Number),
          typeRight: Number(payload.typeRight) || 0,
          right: payload.right.map(Number),
          intensity: Number(payload.intensity) || 0,
        }
        this.notifyListeners(this.triggerEffectsListeners, event)
      })

      this.connection.on('ControllerLightbar', (payload: Partial<ControllerLightbarEvent>) => {
        if (!payload) {
          return
        }
        const event: ControllerLightbarEvent = {
          red: Number(payload.red) || 0,
          green: Number(payload.green) || 0,
          blue: Number(payload.blue) || 0,
          playerIndex: Number(payload.playerIndex) || 0,
        }
        this.notifyListeners(this.lightbarListeners, event)
      })

      this.connection.on('ControllerMotionReset', () => {
        this.motionResetListeners.forEach((listener) => {
          try {
            listener()
          } catch (error) {
            console.warn('⚠️ 体感重置处理失败:', error)
          }
        })
      })

      this.connection.onreconnected(async () => {
        if (this.sessionId && this.connection) {
          try {
            await this.connection.invoke('ConnectController', this.sessionId)
            await this.connection.invoke('StartController', this.sessionId)
            this.pushAuthoritativeState(true)
            this.notifyStateChange({ isConnected: true, isConnecting: false })
          } catch {
            // ignore transient errors during auto-reconnect
          }
        }
      })

      this.connection.onclose((error) => {
        if (error) {
          console.warn('⚠️ SignalR 连接已关闭（错误:', error.message, '）')
        } else {
          console.log('⚠️ SignalR 连接已关闭')
        }
        this.notifyStateChange({ isConnected: false, isConnecting: false })

        // 只有在非手动断开且不是连接失败时才尝试自动重连
        if (!this.isManualDisconnect && this.sessionId) {
          setTimeout(async () => {
            if (
              !this.isManualDisconnect &&
              this.sessionId &&
              (!this.connection ||
                this.connection.state === signalR.HubConnectionState.Disconnected)
            ) {
              console.log('🔄 SignalR 连接意外断开，尝试自动重连...')
              try {
                await this.connect(this.sessionId)
              } catch (reconnectError) {
                console.error('❌ 自动重连失败:', reconnectError)
              }
            }
          }, 2000) // 延迟2秒重连
        }
      })

      // 启动连接
      await this.connection.start()

      // 等待连接状态变为 Connected（最多等待2秒）
      let waitCount = 0
      while (
        this.connection.state !== signalR.HubConnectionState.Connected &&
        waitCount < 20
      ) {
        await new Promise((resolve) => setTimeout(resolve, 100))
        waitCount++
      }

      // 验证连接状态
      const state = this.connection.state
      if (state !== signalR.HubConnectionState.Connected) {
        throw new Error(`SignalR 连接未成功建立，当前状态: ${state}`)
      }

      console.log('✅ SignalR 连接已建立')

      // 连接控制器到会话
      try {
        await this.connection.invoke('ConnectController', sessionId)
        // 等待一下让 ControllerConnected 事件处理（最多等待500ms）
        for (let i = 0; i < 5; i++) {
          await new Promise((resolve) => setTimeout(resolve, 100))
          if (this.connection.state === signalR.HubConnectionState.Connected) {
            break
          }
        }
      } catch (connectError: any) {
        console.warn('⚠️ ConnectController 调用异常:', connectError.message, '，继续尝试启动')
      }

      // 启动控制器
      try {
        await this.connection.invoke('StartController', sessionId)
        // 等待一下让 ControllerStarted 事件处理（最多等待500ms）
        for (let i = 0; i < 5; i++) {
          await new Promise((resolve) => setTimeout(resolve, 100))
          if (this.connection.state === signalR.HubConnectionState.Connected) {
            break
          }
        }
      } catch (startError: any) {
        console.warn('⚠️ StartController 调用失败:', startError.message)
      }

      // 最终验证：如果连接状态正常，认为连接成功
      if (this.connection.state === signalR.HubConnectionState.Connected) {
        this.notifyStateChange({ isConnected: true, isConnecting: false })
        console.log('✅ 控制器连接验证成功')
      }
    } catch (error: any) {
      console.error('❌ SignalR 连接失败:', error.message)
      if (this.connection) {
        try {
          const currentState = this.connection.state
          if (
            currentState !== signalR.HubConnectionState.Disconnected &&
            currentState !== signalR.HubConnectionState.Disconnecting
          ) {
            if (currentState === signalR.HubConnectionState.Connecting) {
              await new Promise((resolve) => setTimeout(resolve, 500))
            }
            if (this.connection.state !== signalR.HubConnectionState.Disconnected) {
              await this.connection.stop()
            }
          }
        } catch (stopError) {
          console.warn('⚠️ 停止 SignalR 连接时出错（可忽略）:', stopError)
        }
      }
      this.connection = null
      this.notifyStateChange({ isConnected: false, isConnecting: false, error: error.message })
      throw error
    } finally {
      this.isConnecting = false
    }
  }

  /**
   * 断开控制器连接
   */
  async disconnect(): Promise<void> {
    this.releaseAllInputs()
    this.dataChannel = null
    if (this.connection) {
      try {
        this.isManualDisconnect = true

        // 检查连接状态，只有在连接状态正常时才尝试调用 DisconnectController
        if (this.connection.state === signalR.HubConnectionState.Connected) {
          if (this.sessionId) {
            try {
              // 在调用前再次检查连接状态，避免竞态条件
              if (this.connection.state === signalR.HubConnectionState.Connected) {
                await this.connection.invoke('DisconnectController', this.sessionId)
              }
            } catch (invokeError: any) {
              // 如果是连接已关闭的错误，静默处理（不显示警告）
              const errorMessage = invokeError?.message || String(invokeError)
              if (
                errorMessage.includes('connection being closed') ||
                errorMessage.includes('连接已关闭') ||
                errorMessage.includes('Invocation canceled')
              ) {
                // 连接已关闭，这是正常情况，不需要警告
              } else {
                // 其他错误才显示警告
                console.warn('⚠️ DisconnectController 调用失败（可忽略）:', invokeError)
              }
            }
          }
          // 再次检查状态后再停止连接
          try {
            await this.connection.stop()
          } catch (stopError) {
            // 停止连接时的错误可以忽略
          }
        }
        console.log('✅ SignalR 连接已断开')
      } catch (error: any) {
        console.warn('⚠️ 断开 SignalR 连接时出错:', error.message)
      } finally {
        this.connection = null
        this.notifyStateChange({ isConnected: false, isConnecting: false })
        // 重置手动断开标记（延迟一点，确保 onclose 事件已经处理）
        setTimeout(() => {
          this.isManualDisconnect = false
        }, 1000)
      }
    }
    this.sessionId = null
  }

  /**
   * 发送控制器按钮命令（优先走局域网 WebRTC DataChannel 幂等快照，其次走 SignalR 无阻塞帧，最后 HTTP 兜底）
   */
  async sendButton(
    buttonName: string,
    action: ControllerButtonAction = 'tap',
    delayMs: number = 0
  ): Promise<void> {
    const normalizedBtn = buttonName.trim().toUpperCase()

    // Cancel any pending synthetic tap release on this button
    const existingTap = this.tapTimers.get(normalizedBtn)
    if (existingTap) {
      clearTimeout(existingTap)
      this.tapTimers.delete(normalizedBtn)
    }

    if (action === 'press') {
      this.pressedButtons.add(normalizedBtn)
      if (normalizedBtn === 'L2') this.analogL2 = 1
      if (normalizedBtn === 'R2') this.analogR2 = 1
      if (this.pushAuthoritativeState(false)) {
        return
      }
    } else if (action === 'release') {
      this.pressedButtons.delete(normalizedBtn)
      if (normalizedBtn === 'L2') {
        this.analogL2 = 0
        setVirtualTrigger('l2', 0, false)
      }
      if (normalizedBtn === 'R2') {
        this.analogR2 = 0
        setVirtualTrigger('r2', 0, false)
      }
      if (this.pushAuthoritativeState(false)) {
        return
      }
    } else {
      // 'tap': press immediately at 0ms, then release cleanly after tap duration
      const tapHoldMs = Math.max(35, delayMs || 50)
      this.pressedButtons.add(normalizedBtn)
      if (normalizedBtn === 'L2') this.analogL2 = 1
      if (normalizedBtn === 'R2') this.analogR2 = 1
      const sentInstant = this.pushAuthoritativeState(false)
      const timer = setTimeout(() => {
        this.tapTimers.delete(normalizedBtn)
        this.pressedButtons.delete(normalizedBtn)
        if (normalizedBtn === 'L2') this.analogL2 = 0
        if (normalizedBtn === 'R2') this.analogR2 = 0
        if (!this.pushAuthoritativeState(false) && this.sessionId) {
          sendControllerButtonHTTP(this.sessionId, normalizedBtn, 'release', 0).catch(() => undefined)
        }
      }, tapHoldMs)
      this.tapTimers.set(normalizedBtn, timer)
      if (sentInstant) {
        return
      }
    }

    if (!this.sessionId) {
      return
    }

    // Fallback when neither DataChannel nor SignalR is open yet
    if (!this.isConnecting && (!this.connection || this.connection.state === signalR.HubConnectionState.Disconnected)) {
      this.connect(this.sessionId).catch(() => undefined)
    }
    await sendControllerButtonHTTP(this.sessionId, normalizedBtn, action, action === 'tap' ? delayMs || 50 : 0)
  }

  /**
   * 发送摇杆输入（优先走局域网 WebRTC DataChannel，其次 SignalR 无阻塞 send）
   */
  async sendStick(
    stickType: 'left' | 'right',
    x: number,
    y: number
  ): Promise<void> {
    if (!this.sessionId) {
      return
    }

    const clampedX = Math.max(-1, Math.min(1, x))
    const clampedY = Math.max(-1, Math.min(1, y))
    if (stickType === 'left') {
      this.lastStick.lx = clampedX
      this.lastStick.ly = clampedY
    } else {
      this.lastStick.rx = clampedX
      this.lastStick.ry = clampedY
    }

    if (
      this.trySendViaDataChannel({
        t: 'sticks',
        lx: this.lastStick.lx,
        ly: this.lastStick.ly,
        rx: this.lastStick.rx,
        ry: this.lastStick.ry,
      })
    ) {
      return
    }

    if (this.connection && this.connection.state === signalR.HubConnectionState.Connected) {
      const hubMethod = stickType === 'left' ? 'SetLeftStick' : 'SetRightStick'
      this.connection.send(hubMethod, this.sessionId, clampedX, clampedY).catch(() => undefined)
    }
  }

  /**
   * 同时发送左右摇杆数据（优先局域网 WebRTC DataChannel，其次 SignalR 无阻塞 send）
   */
  async sendSticks(
    leftX: number,
    leftY: number,
    rightX: number,
    rightY: number
  ): Promise<void> {
    if (!this.sessionId) {
      return
    }

    const clampedLeftX = Math.max(-1, Math.min(1, leftX))
    const clampedLeftY = Math.max(-1, Math.min(1, leftY))
    const clampedRightX = Math.max(-1, Math.min(1, rightX))
    const clampedRightY = Math.max(-1, Math.min(1, rightY))

    this.lastStick = {
      lx: clampedLeftX,
      ly: clampedLeftY,
      rx: clampedRightX,
      ry: clampedRightY,
    }

    if (
      this.trySendViaDataChannel({
        t: 'sticks',
        lx: clampedLeftX,
        ly: clampedLeftY,
        rx: clampedRightX,
        ry: clampedRightY,
      })
    ) {
      return
    }

    if (this.connection && this.connection.state === signalR.HubConnectionState.Connected) {
      this.connection
        .send('SetSticks', this.sessionId, clampedLeftX, clampedLeftY, clampedRightX, clampedRightY)
        .catch(() => undefined)
    }
  }

  /**
   * 发送扳机压力（L2/R2，优先局域网 WebRTC DataChannel，其次 SignalR 无阻塞 send）
   */
  async sendTriggers(l2: number, r2: number): Promise<void> {
    if (!this.sessionId) {
      return
    }

    const clampedL2 = Math.max(0, Math.min(1, l2))
    const clampedR2 = Math.max(0, Math.min(1, r2))
    this.analogL2 = clampedL2
    this.analogR2 = clampedR2

    const effectiveL2 = this.pressedButtons.has('L2') ? 1 : clampedL2
    const effectiveR2 = this.pressedButtons.has('R2') ? 1 : clampedR2

    if (this.trySendViaDataChannel({ t: 'trig', l2: effectiveL2, r2: effectiveR2 })) {
      return
    }

    if (this.connection && this.connection.state === signalR.HubConnectionState.Connected) {
      this.connection.send('SetTriggers', this.sessionId, effectiveL2, effectiveR2).catch(() => undefined)
    }
  }

  /**
   * 检查连接状态（WebRTC DataChannel 或 SignalR 任一已就绪即视为可用）
   */
  isConnected(): boolean {
    const dcReady = !!this.dataChannel && this.dataChannel.readyState === 'open'
    const srReady = !!this.connection && this.connection.state === signalR.HubConnectionState.Connected
    return !!this.sessionId && (dcReady || srReady)
  }

  /**
   * 注册震动事件监听
   */
  onRumble(listener: (event: ControllerRumbleEvent) => void): () => void {
    this.rumbleListeners.add(listener)
    return () => {
      this.rumbleListeners.delete(listener)
    }
  }

  /**
   * 注册主机下发的 DualSense 自适应扳机效果监听
   */
  onTriggerEffects(listener: (event: ControllerTriggerEffectsEvent) => void): () => void {
    this.triggerEffectsListeners.add(listener)
    return () => {
      this.triggerEffectsListeners.delete(listener)
    }
  }

  /**
   * 注册主机下发的光条颜色/玩家灯监听
   */
  onLightbar(listener: (event: ControllerLightbarEvent) => void): () => void {
    this.lightbarListeners.add(listener)
    return () => {
      this.lightbarListeners.delete(listener)
    }
  }

  /**
   * 注册主机的体感原点重置请求
   */
  onMotionReset(listener: () => void): () => void {
    this.motionResetListeners.add(listener)
    return () => {
      this.motionResetListeners.delete(listener)
    }
  }

  /**
   * 发送体感数据（高频，用 send 不等待回复）
   */
  sendMotion(motion: DualSenseMotion): void {
    if (!this.connection || this.connection.state !== signalR.HubConnectionState.Connected || !this.sessionId) {
      return
    }
    this.connection
      .send(
        'Motion',
        this.sessionId,
        motion.gyroX,
        motion.gyroY,
        motion.gyroZ,
        motion.accelX,
        motion.accelY,
        motion.accelZ,
        motion.orientX,
        motion.orientY,
        motion.orientZ,
        motion.orientW
      )
      .catch(() => undefined)
  }

  /**
   * 发送触摸板手指状态（最多 2 个槽位，坐标 x: 0~1919，y: 0~1079）
   */
  sendTouchpad(slots: DualSenseTouchSlot[]): void {
    if (!this.connection || this.connection.state !== signalR.HubConnectionState.Connected || !this.sessionId) {
      return
    }
    this.connection.send('Touchpad', this.sessionId, slots).catch(() => undefined)
  }

  /**
   * 请求服务端重新推送最近的扳机效果和光条状态
   */
  async requestDualSenseState(): Promise<void> {
    if (!this.isConnected() || !this.connection) {
      return
    }
    try {
      await this.connection.invoke('GetDualSenseState', this.sessionId)
    } catch (error) {
      console.warn('⚠️ 获取 DualSense 状态失败:', error)
    }
  }

  private notifyListeners<T>(set: Set<(event: T) => void>, event: T): void {
    set.forEach((listener) => {
      try {
        listener(event)
      } catch (error) {
        console.warn('⚠️ DualSense 事件处理失败:', error)
      }
    })
  }

  /**
   * 添加连接状态监听器
   */
  onStateChange(listener: (state: ControllerConnectionState) => void): () => void {
    this.connectionStateListeners.add(listener)
    return () => {
      this.connectionStateListeners.delete(listener)
    }
  }

  /**
   * 通知状态变化
   */
  private notifyStateChange(state: ControllerConnectionState): void {
    this.connectionStateListeners.forEach((listener) => listener(state))
  }

  private normalizeRumblePayload(payload: ControllerRumblePayload | null | undefined): ControllerRumbleEvent | null {
    if (!payload || typeof payload !== 'object') {
      return null
    }

    const ensureNumber = (value: unknown, fallback: number): number =>
      typeof value === 'number' && Number.isFinite(value) ? value : fallback

    const clampToByte = (value: number): number => {
      if (!Number.isFinite(value)) {
        return 0
      }
      if (value <= 0) return 0
      if (value >= 255) return 255
      return Math.round(value)
    }

    const rawLeft = clampToByte(ensureNumber(payload.rawLeft ?? payload.left, 0))
    const rawRight = clampToByte(ensureNumber(payload.rawRight ?? payload.right, 0))
    const adjustedLeft = clampToByte(ensureNumber(payload.left ?? payload.rawLeft, rawLeft))
    const adjustedRight = clampToByte(ensureNumber(payload.right ?? payload.rawRight, rawRight))

    return {
      unknown: clampToByte(ensureNumber(payload.unknown, 0)),
      rawLeft,
      rawRight,
      left: adjustedLeft,
      right: adjustedRight,
      multiplier: ensureNumber(payload.multiplier, 1),
      ps5RumbleIntensity: ensureNumber(payload.ps5RumbleIntensity, 0),
      ps5TriggerIntensity: ensureNumber(payload.ps5TriggerIntensity, 0),
      timestamp: typeof payload.timestamp === 'string' ? payload.timestamp : null,
    }
  }

  private notifyRumble(event: ControllerRumbleEvent): void {
    this.rumbleListeners.forEach((listener) => {
      try {
        listener(event)
      } catch (error) {
        console.warn('⚠️ 震动事件处理失败:', error)
      }
    })
  }
}

// 单例实例
export const controllerService = new ControllerService()

/**
 * HTTP API 备用方案：发送控制器按钮命令
 */
export async function sendControllerButtonHTTP(
  sessionId: string,
  buttonName: string,
  action: ControllerButtonAction = 'tap',
  delayMs: number = 0
): Promise<void> {
  const actualDelay = action === 'tap' ? delayMs || 200 : delayMs || 0

  const token = localStorage.getItem('auth_token')
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  const response = await fetch(`${getApiBaseUrl()}/playstation/controller/button`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      sessionId,
      button: buttonName,
      action,
      delayMs: actualDelay,
    }),
  })

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }

  const result = await response.json()
  if (!result.success) {
    throw new Error(result.errorMessage || result.message || '未知错误')
  }
}

/**
 * HTTP API 备用方案：发送摇杆输入
 */
export async function sendControllerStickHTTP(
  sessionId: string,
  stickType: 'left' | 'right',
  x: number,
  y: number
): Promise<void> {
  const token = localStorage.getItem('auth_token')
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  // 确保值在 -1 到 1 之间
  const clampedX = Math.max(-1, Math.min(1, x))
  const clampedY = Math.max(-1, Math.min(1, y))

  const response = await fetch(`${getApiBaseUrl()}/playstation/controller/stick`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      sessionId,
      stickName: stickType,
      point: {
        x: clampedX,
        y: clampedY,
      },
    }),
  })

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }

  const result = await response.json()
  if (!result.success) {
    throw new Error(result.errorMessage || result.message || '未知错误')
  }
}

/**
 * HTTP API 备用方案：发送扳机压力
 */
export async function sendControllerTriggersHTTP(
  sessionId: string,
  l2?: number,
  r2?: number
): Promise<void> {
  if (typeof l2 !== 'number' && typeof r2 !== 'number') {
    return
  }

  const token = localStorage.getItem('auth_token')
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  const payload: Record<string, unknown> = {
    sessionId,
  }
  if (typeof l2 === 'number') {
    payload.l2 = Math.max(0, Math.min(1, l2))
  }
  if (typeof r2 === 'number') {
    payload.r2 = Math.max(0, Math.min(1, r2))
  }

  const response = await fetch(`${getApiBaseUrl()}/playstation/controller/trigger`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }

  const result = await response.json()
  if (!result.success) {
    throw new Error(result.errorMessage || result.message || '未知错误')
  }
}

