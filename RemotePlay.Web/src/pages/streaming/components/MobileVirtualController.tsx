import { useRef, useState, useCallback, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { controllerService } from '@/service/controller.service'
import { getStreamingButtonName } from '@/types/controller-mapping'
import { ArrowLeft, Activity, ChevronUp, ChevronDown, Smartphone } from 'lucide-react'
import { useStickInputState } from '@/hooks/use-streaming-connection/stick-input-state'
import { setVirtualStick, setVirtualStickActive } from '@/hooks/use-streaming-connection/virtual-joystick-state'
import { createKeyboardHandler } from '@/utils/keyboard-mapping'
import plainL2Png from '@/assets/plain-L2.png'
import plainL1Png from '@/assets/plain-L1.png'
import plainR2Png from '@/assets/plain-R2.png'
import plainR1Png from '@/assets/plain-R1.png'
import trianglePng from '@/assets/triangle.png'
import squarePng from '@/assets/square.png'
import circlePng from '@/assets/circle.png'
import crossPng from '@/assets/cross.png'
import directionUpPng from '@/assets/direction-up.png'
import directionLeftPng from '@/assets/direction-left.png'
import directionRightPng from '@/assets/direction-right.png'
import directionDownPng from '@/assets/direction-down.png'
import sharePng from '@/assets/plain-small-share.png'
import optionsPng from '@/assets/plain-small-option.png'
import psPng from '@/assets/outline-PS.png'
import {
  CONTROLLER_OVERLAY_STORAGE_KEY,
  CONTROLLER_OVERLAY_UPDATED_EVENT,
  loadControllerOverlay,
} from '@/utils/controller-overlay'

interface MobileVirtualControllerProps {
  sessionId: string | null
  isVisible: boolean
  forceShowTouchControls?: boolean
  onBack?: () => void
  isStatsEnabled?: boolean
  onStatsToggle?: (enabled: boolean) => void
  onToggleOrientation?: () => void
}

interface ButtonConfig {
  name: string
  icon: string | React.ComponentType<React.SVGProps<SVGSVGElement>>
  alt: string
  style: React.CSSProperties
}

const STICK_CONFIG = {
  radius: 60,
  // 减小 maxDistance，使摇杆更灵敏，减少死区感
  // 较小的 maxDistance 意味着更小的移动距离就能达到最大值
  maxDistance: 50, // 减小到50，使摇杆更灵敏，减少死区感
  // 视觉反馈范围
  displayMaxDistance: 60, // 保持60，提供良好的视觉反馈
  responseCurve: 0.95,
} as const

const BUTTON_FEEDBACK = {
  duration: 200,
  filter: 'brightness(1.3) saturate(3) hue-rotate(200deg) drop-shadow(0 0 15px rgba(50, 150, 255, 1))',
} as const

// 震动反馈配置
const VIBRATION_PATTERNS: Record<'tap' | 'press' | 'release', number[]> = {
  tap: [10], // 短按：10ms 震动
  press: [15], // 长按开始：15ms 震动
  release: [8], // 释放：8ms 震动
}

/**
 * 触发手机震动反馈
 * @param pattern 震动模式数组，例如 [10, 50, 10] 表示震动10ms，暂停50ms，再震动10ms
 */
function vibrate(pattern: number | number[]): void {
  if (typeof window === 'undefined' || !navigator.vibrate) {
    return
  }
  
  try {
    navigator.vibrate(pattern)
  } catch (error) {
    // 忽略震动错误（某些浏览器可能不支持）
  }
}

const JOYSTICK_AREA = {
  left: { minX: 0.05, maxX: 0.4 },
  right: { minX: 0.35, maxX: 0.7 },
  vertical: { minY: 0.5, maxY: 0.85 },
  buttonExclude: { width: 250, height: 400 },
} as const

const LEFT_BUTTONS: ButtonConfig[] = [
  {
    name: 'L2',
    icon: plainL2Png,
    alt: 'L2',
    style: {
      top: '23%',
      left: '30%',
      width: '100px',
      height: '100px',
    },
  },
  {
    name: 'L1',
    icon: plainL1Png,
    alt: 'L1',
    style: {
      top: '45%',
      left: '110%',
      width: '100px',
      height: '100px',
    },
  },
]

const DPAD_BUTTONS: ButtonConfig[] = [
  {
    name: 'DPAD_UP',
    icon: directionUpPng,
    alt: 'Up',
    style: {
      top: '130%',
      left: '120%',
      transform: 'translateX(-50%)',
      width: `${(55 * 17) / 23}px`,
      height: '55px',
    },
  },
  {
    name: 'DPAD_LEFT',
    icon: directionLeftPng,
    alt: 'Left',
    style: {
      left: '40%',
      top: '200%',
      transform: 'translateY(-50%)',
      width: '55px',
      height: `${(55 * 17) / 23}px`,
    },
  },
  {
    name: 'DPAD_RIGHT',
    icon: directionRightPng,
    alt: 'Right',
    style: {
      left: '140%',
      top: '200%',
      transform: 'translateY(-50%)',
      width: '55px',
      height: `${(55 * 17) / 23}px`,
    },
  },
  {
    name: 'DPAD_DOWN',
    icon: directionDownPng,
    alt: 'Down',
    style: {
      top: '210%',
      left: '120%',
      transform: 'translateX(-50%)',
      width: `${(55 * 17) / 23}px`,
      height: '55px',
    },
  },
]

const RIGHT_BUTTONS: ButtonConfig[] = [
  {
    name: 'R2',
    icon: plainR2Png,
    alt: 'R2',
    style: {
      top: '23%',
      right: '20%',
      width: '100px',
      height: '100px',
    },
  },
  {
    name: 'R1',
    icon: plainR1Png,
    alt: 'R1',
    style: {
      top: '45%',
      right: '100%',
      width: '100px',
      height: '100px',
    },
  },
]

const ACTION_BUTTONS: ButtonConfig[] = [
  {
    name: 'TRIANGLE',
    icon: trianglePng,
    alt: 'Triangle',
    style: {
      top: '120%',
      right: '70%',
      transform: 'translateX(-50%)',
      width: '45px',
      height: '45px',
    },
  },
  {
    name: 'SQUARE',
    icon: squarePng,
    alt: 'Square',
    style: {
      right: '150%',
      top: '200%',
      transform: 'translateY(-50%)',
      width: '45px',
      height: '45px',
    },
  },
  {
    name: 'CIRCLE',
    icon: circlePng,
    alt: 'Circle',
    style: {
      right: '40%',
      top: '200%',
      transform: 'translateY(-50%)',
      width: '45px',
      height: '45px',
    },
  },
  {
    name: 'CROSS',
    icon: crossPng,
    alt: 'Cross',
    style: {
      top: '230%',
      right: '70%',
      transform: 'translateX(-50%)',
      width: '46px',
      height: '46px',
    },
  },
]

const BOTTOM_BUTTONS: ButtonConfig[] = [
  {
    name: 'SHARE',
    icon: sharePng,
    alt: 'Share',
    style: {
      width: '20px',
      height: '20px',
    },
  },
  {
    name: 'PS',
    icon: psPng,
    alt: 'PS',
    style: {
      width: '20px',
      height: '20px',
    },
  },
  {
    name: 'OPTIONS',
    icon: optionsPng,
    alt: 'Options',
    style: {
      width: '20px',
      height: '20px',
    },
  },
]

interface VirtualButtonProps {
  config: ButtonConfig
  isActive: boolean
  onClick: (buttonName: string, action: 'press' | 'release' | 'tap') => void
  onAnalogTrigger?: (trigger: 'L2' | 'R2', value: number) => void
}

function VirtualButton({ config, isActive, onClick, onAnalogTrigger }: VirtualButtonProps) {
  const isBottomButton = config.name === 'PS' || config.name === 'SHARE' || config.name === 'OPTIONS'
  const isAnalogTrigger = config.name === 'L2' || config.name === 'R2'
  const IconComponent = typeof config.icon === 'string' ? null : config.icon
  const activeTouchesRef = useRef<Map<number, number>>(new Map())
  const activePointerIdRef = useRef<number | null>(null)
  const isPressedRef = useRef(false)
  const [localPressed, setLocalPressed] = useState(false)
  const [analogLevel, setAnalogLevel] = useState(0)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const onClickRef = useRef(onClick)
  const onAnalogTriggerRef = useRef(onAnalogTrigger)
  onClickRef.current = onClick
  onAnalogTriggerRef.current = onAnalogTrigger

  useEffect(() => {
    const button = buttonRef.current
    if (!button) return

    const engagePress = () => {
      if (isPressedRef.current) return
      isPressedRef.current = true
      setLocalPressed(true)
      if (isAnalogTrigger && onAnalogTriggerRef.current) {
        setAnalogLevel(1)
        onAnalogTriggerRef.current(config.name as 'L2' | 'R2', 1)
      } else {
        onClickRef.current(config.name, 'press')
      }
    }

    const releasePress = () => {
      if (!isPressedRef.current) return
      isPressedRef.current = false
      activeTouchesRef.current.clear()
      activePointerIdRef.current = null
      setLocalPressed(false)
      setAnalogLevel(0)
      if (isAnalogTrigger && onAnalogTriggerRef.current) {
        onAnalogTriggerRef.current(config.name as 'L2' | 'R2', 0)
      } else {
        onClickRef.current(config.name, 'release')
      }
    }

    const handleTouchStart = (e: TouchEvent) => {
      e.preventDefault()
      e.stopPropagation()

      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i]
        activeTouchesRef.current.set(t.identifier, t.clientY)
      }
      engagePress()
    }

    const handleTouchMove = (e: TouchEvent) => {
      if (!isPressedRef.current || !isAnalogTrigger || !onAnalogTriggerRef.current) return
      e.preventDefault()
      e.stopPropagation()

      for (let i = 0; i < e.touches.length; i++) {
        const t = e.touches[i]
        const startY = activeTouchesRef.current.get(t.identifier)
        if (startY !== undefined) {
          const dy = t.clientY - startY
          // Holding steady applies 100%; sliding finger upward feathers analog throttle/brake down to 10%
          const nextValue = Math.abs(dy) <= 8 ? 1 : Math.max(0.1, Math.min(1, 1 + (dy + 8) / 70))
          setAnalogLevel(nextValue)
          onAnalogTriggerRef.current(config.name as 'L2' | 'R2', Number(nextValue.toFixed(3)))
          break
        }
      }
    }

    const reconcileTouches = (e: TouchEvent) => {
      if (activeTouchesRef.current.size === 0 && !isPressedRef.current) return

      for (let i = 0; i < e.changedTouches.length; i++) {
        activeTouchesRef.current.delete(e.changedTouches[i].identifier)
      }
      // Reconcile against live e.touches so Safari gesture cancellation can never orphan a touch ID
      const remainingIds = new Set<number>()
      for (let i = 0; i < e.touches.length; i++) {
        remainingIds.add(e.touches[i].identifier)
      }
      Array.from(activeTouchesRef.current.keys()).forEach((id) => {
        if (!remainingIds.has(id)) {
          activeTouchesRef.current.delete(id)
        }
      })

      if (activeTouchesRef.current.size === 0 && activePointerIdRef.current === null) {
        releasePress()
      }
    }

    const handleTouchEnd = (e: TouchEvent) => {
      e.preventDefault()
      e.stopPropagation()
      reconcileTouches(e)
    }

    const handlePointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      e.preventDefault()
      e.stopPropagation()
      activePointerIdRef.current = e.pointerId
      try {
        button.setPointerCapture(e.pointerId)
      } catch {}
      engagePress()
    }

    const handlePointerUpOrCancel = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      if (activePointerIdRef.current === e.pointerId || isPressedRef.current) {
        activePointerIdRef.current = null
        if (activeTouchesRef.current.size === 0) {
          releasePress()
        }
      }
    }

    button.addEventListener('touchstart', handleTouchStart, { passive: false })
    button.addEventListener('touchmove', handleTouchMove, { passive: false })
    button.addEventListener('touchend', handleTouchEnd, { passive: false })
    button.addEventListener('touchcancel', handleTouchEnd, { passive: false })
    button.addEventListener('pointerdown', handlePointerDown)
    button.addEventListener('pointerup', handlePointerUpOrCancel)
    button.addEventListener('pointercancel', handlePointerUpOrCancel)
    button.addEventListener('lostpointercapture', handlePointerUpOrCancel)
    window.addEventListener('touchend', reconcileTouches, { passive: true })
    window.addEventListener('touchcancel', reconcileTouches, { passive: true })

    return () => {
      button.removeEventListener('touchstart', handleTouchStart)
      button.removeEventListener('touchmove', handleTouchMove)
      button.removeEventListener('touchend', handleTouchEnd)
      button.removeEventListener('touchcancel', handleTouchEnd)
      button.removeEventListener('pointerdown', handlePointerDown)
      button.removeEventListener('pointerup', handlePointerUpOrCancel)
      button.removeEventListener('pointercancel', handlePointerUpOrCancel)
      button.removeEventListener('lostpointercapture', handlePointerUpOrCancel)
      window.removeEventListener('touchend', reconcileTouches)
      window.removeEventListener('touchcancel', reconcileTouches)
      releasePress()
    }
  }, [config.name, isAnalogTrigger])

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
  }, [])

  const highlighted = localPressed || isActive

  return (
    <button
      ref={buttonRef}
      className={`flex items-center justify-center transition-transform duration-75 ${
        localPressed ? 'scale-90' : ''
      } ${isBottomButton ? 'relative' : 'absolute'}`}
      style={{
        touchAction: 'none',
        WebkitUserSelect: 'none',
        userSelect: 'none',
        ...config.style,
      }}
      onContextMenu={handleContextMenu}
    >
      {IconComponent ? (
        <IconComponent
          className="w-full h-full transition-all duration-75"
          style={{
            filter: highlighted ? BUTTON_FEEDBACK.filter : 'none',
            WebkitFontSmoothing: 'antialiased',
            MozOsxFontSmoothing: 'grayscale',
            textRendering: 'optimizeLegibility',
            imageRendering: 'auto',
            shapeRendering: 'geometricPrecision',
            transform: 'scale(1)',
            WebkitTransform: 'scale(1)',
          }}
        />
      ) : (
        <img
          src={config.icon as string}
          alt={config.alt}
          className="w-full h-full transition-all duration-75"
          style={{
            filter: highlighted ? BUTTON_FEEDBACK.filter : 'none',
            imageRendering: 'auto',
            WebkitFontSmoothing: 'antialiased',
            MozOsxFontSmoothing: 'grayscale',
          }}
          draggable={false}
        />
      )}
      {isAnalogTrigger && localPressed && (
        <span
          className="pointer-events-none absolute -bottom-1 left-2 right-2 h-1.5 overflow-hidden rounded-full bg-white/25"
          aria-hidden="true"
        >
          <span
            className="block h-full bg-sky-400 transition-none"
            style={{ width: `${Math.round(analogLevel * 100)}%` }}
          />
        </span>
      )}
    </button>
  )
}

interface VirtualJoystickProps {
  isActive: boolean
  position: { x: number; y: number }
  radius: number
  maxDistance: number
  containerRef?: React.RefObject<HTMLDivElement>
  innerCircleRef?: React.RefObject<HTMLDivElement>
}

function VirtualJoystick({ isActive, position, radius, maxDistance: _maxDistance, containerRef, innerCircleRef }: VirtualJoystickProps) {
  const defaultContainerRef = useRef<HTMLDivElement>(null)
  const defaultInnerRef = useRef<HTMLDivElement>(null)
  const actualContainerRef = containerRef || defaultContainerRef
  const actualInnerRef = innerCircleRef || defaultInnerRef

  // 使用 useEffect 来同步容器位置（只在触摸开始/结束时更新）
  useEffect(() => {
    if (!isActive || !actualContainerRef.current) {
      return
    }

    // 只在触摸开始或位置变化时更新容器位置
    actualContainerRef.current.style.left = `${position.x - radius}px`
    actualContainerRef.current.style.top = `${position.y - radius}px`
  }, [isActive, position.x, position.y, radius, actualContainerRef])

  if (!isActive) return null

  return (
    <div
      ref={actualContainerRef}
      className="absolute pointer-events-none"
      style={{
        width: `${radius * 2}px`,
        height: `${radius * 2}px`,
      }}
    >
      <div className="w-full h-full rounded-full bg-white/20 border-2 border-white/40 flex items-center justify-center">
        <div
          ref={actualInnerRef}
          className="w-12 h-12 rounded-full bg-white/60 border-2 border-white"
          style={{
            willChange: 'transform',
            transform: `translate(0px, 0px)`, // 初始位置，实际位置由直接 DOM 操作控制
          }}
        />
      </div>
    </div>
  )
}

export function MobileVirtualController({
  sessionId,
  isVisible,
  forceShowTouchControls = false,
  onBack,
  isStatsEnabled = false,
  onStatsToggle,
  onToggleOrientation,
}: MobileVirtualControllerProps) {
  const { t } = useTranslation()
  const [overlaySettings, setOverlaySettings] = useState(loadControllerOverlay)
  const effectiveStickRadius = Math.round((overlaySettings.stickSize / 2) * overlaySettings.scale)
  const clusterScale = Number((overlaySettings.scale * (overlaySettings.buttonSize / 52)).toFixed(3))

  useEffect(() => {
    const refresh = () => setOverlaySettings(loadControllerOverlay())
    const onStorage = (event: StorageEvent) => {
      if (event.key === CONTROLLER_OVERLAY_STORAGE_KEY) refresh()
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener(CONTROLLER_OVERLAY_UPDATED_EVENT, refresh)
    refresh()
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener(CONTROLLER_OVERLAY_UPDATED_EVENT, refresh)
    }
  }, [])
  
  // 使用与PC端相同的摇杆输入状态管理
  const {
    setKeyboardLeftStick,
    reset: resetStickInput,
  } = useStickInputState()
  
  const keyboardCleanupRef = useRef<(() => void) | null>(null)
  
  const [leftStickActive, setLeftStickActive] = useState(false)
  const [rightStickActive, setRightStickActive] = useState(false)
  const [leftStickPosition, setLeftStickPosition] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const [rightStickPosition, setRightStickPosition] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  
  const [activeButton, setActiveButton] = useState<string | null>(null)
  const [isBottomBarVisible, setIsBottomBarVisible] = useState(false)
  const [hasPhysicalGamepad, setHasPhysicalGamepad] = useState(false)
  const [showVirtualController, setShowVirtualController] = useState(true)

  // 使用 ref 存储摇杆数据，touchmove 时只更新 ref，不触发 React 重渲染
  const leftStickDataRef = useRef<{ x: number; y: number; displayX: number; displayY: number }>({
    x: 0,
    y: 0,
    displayX: 0,
    displayY: 0,
  })
  const rightStickDataRef = useRef<{ x: number; y: number; displayX: number; displayY: number }>({
    x: 0,
    y: 0,
    displayX: 0,
    displayY: 0,
  })

  const activeTouchIdRef = useRef<{ left: number | null; right: number | null }>({
    left: null,
    right: null,
  })
  const latestTouchPosRef = useRef<{ left: { x: number; y: number } | null; right: { x: number; y: number } | null }>({
    left: null,
    right: null,
  })
  const bottomBarToggleTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const leftStickInnerRef = useRef<HTMLDivElement>(null)
  const rightStickInnerRef = useRef<HTMLDivElement>(null)
  const leftStickContainerRef = useRef<HTMLDivElement>(null)
  const rightStickContainerRef = useRef<HTMLDivElement>(null)
  const stickInitialPosRef = useRef<{ left: { x: number; y: number } | null; right: { x: number; y: number } | null }>({
    left: null,
    right: null,
  })
  // 计算原始摇杆值（用于显示和输入）
  const calculateStickValue = useCallback(
    (touchX: number, touchY: number, initialX: number, initialY: number) => {
      const dx = touchX - initialX
      const dy = touchY - initialY
      const distance = Math.sqrt(dx * dx + dy * dy)

      // 视觉反馈：限制显示范围，但允许更大的实际输入范围
      const clampedDisplayDistance = Math.min(distance, STICK_CONFIG.displayMaxDistance)
      const displayX = distance > 0 ? (dx / distance) * clampedDisplayDistance : 0
      const displayY = distance > 0 ? (dy / distance) * clampedDisplayDistance : 0

      // 计算原始摇杆值（-1 到 1），这个值会被传递给 handleGamepadAxis 进行归一化处理
      // 真实摇杆是线性的：移动距离与输出值成正比
      // 距离0% → 值0，距离50% → 值0.5，距离100% → 值1.0
      let x = 0
      let y = 0
      if (distance > 0) {
        // 归一化距离（0 到 1），基于最大移动范围
        // 完全线性：distance / maxDistance 直接作为输出值
        const normalizedDistance = Math.min(distance / STICK_CONFIG.maxDistance, 1)
        
        // 完全线性响应：移动距离直接映射到输出值
        x = (dx / distance) * normalizedDistance
        y = (dy / distance) * normalizedDistance
      }

      return {
        x: Math.max(-1, Math.min(1, x)),
        y: Math.max(-1, Math.min(1, y)),
        displayX,
        displayY,
      }
    },
    []
  )

  // 设置键盘左摇杆输入（与PC端对齐）
  useEffect(() => {
    if (!sessionId) {
      if (keyboardCleanupRef.current) {
        keyboardCleanupRef.current()
        keyboardCleanupRef.current = null
      }
      return
    }

    // 设置键盘控制（支持外接键盘）
    const cleanup = createKeyboardHandler(
      async (buttonName: string, action: 'press' | 'release') => {
        if (!sessionId) return
        try {
          const streamingButtonName = getStreamingButtonName(buttonName as any)
          await controllerService.sendButton(streamingButtonName, action, action === 'press' ? 50 : 0)
        } catch (error) {
          console.error('❌ 键盘控制失败:', error, '按钮:', buttonName, '动作:', action)
        }
      },
      {
        onLeftStickChange: (x: number, y: number) => {
          // 使用与PC端相同的键盘左摇杆设置方法
          setKeyboardLeftStick(x, y)
        },
      }
    )

    keyboardCleanupRef.current = cleanup

    return () => {
      if (keyboardCleanupRef.current) {
        keyboardCleanupRef.current()
        keyboardCleanupRef.current = null
      }
    }
  }, [sessionId, setKeyboardLeftStick])

  useEffect(() => {
    if (!sessionId) {
      resetStickInput()
      return
    }
  }, [sessionId, resetStickInput])

  // 检测真实手柄连接状态和按键输入
  useEffect(() => {
    if (!isVisible) {
      return
    }

    const checkGamepads = () => {
      try {
        const gamepads = navigator.getGamepads?.()
        if (!gamepads) {
          setHasPhysicalGamepad(false)
          return
        }

        // 检查是否有已连接的手柄
        let hasGamepad = false
        let hasButtonInput = false
        
        for (let i = 0; i < gamepads.length; i++) {
          const gamepad = gamepads[i]
          // Only treat real standard gamepads (>= 12 buttons) as physical controllers, ignoring phantom HID entries
          if (gamepad && gamepad.connected && gamepad.buttons && gamepad.buttons.length >= 12) {
            hasGamepad = true
            
            for (let j = 0; j < gamepad.buttons.length; j++) {
              const button = gamepad.buttons[j]
              if (button && button.pressed) {
                hasButtonInput = true
                break
              }
            }
            
            if (gamepad.axes) {
              for (let j = 0; j < gamepad.axes.length; j++) {
                const axis = gamepad.axes[j]
                if (axis && Math.abs(axis) > 0.2) {
                  hasButtonInput = true
                  break
                }
              }
            }
            
            if (hasButtonInput) {
              break
            }
          }
        }
        
        setHasPhysicalGamepad(hasGamepad)
        
        // Only auto-hide if user actually pressed a real physical gamepad AND hasn't pinned Touch Pad ON
        if (hasButtonInput && hasGamepad && !forceShowTouchControls) {
          controllerService.releaseAllInputs()
          setShowVirtualController(false)
        }
      } catch (error) {
        setHasPhysicalGamepad(false)
      }
    }

    // 初始检查
    checkGamepads()

    const handleGamepadConnected = () => {
      checkGamepads()
    }

    const handleGamepadDisconnected = () => {
      checkGamepads()
      setShowVirtualController(true)
    }

    window.addEventListener('gamepadconnected', handleGamepadConnected)
    window.addEventListener('gamepaddisconnected', handleGamepadDisconnected)

    const checkInterval = setInterval(checkGamepads, 200)

    return () => {
      window.removeEventListener('gamepadconnected', handleGamepadConnected)
      window.removeEventListener('gamepaddisconnected', handleGamepadDisconnected)
      clearInterval(checkInterval)
    }
  }, [isVisible, forceShowTouchControls])

  useEffect(() => {
    if (forceShowTouchControls) {
      setShowVirtualController(true)
    }
  }, [forceShowTouchControls])

  const performStickUpdate = useCallback(
    (stickType: 'left' | 'right', touch: Touch, initialX: number, initialY: number) => {
      const { x, y, displayX, displayY } = calculateStickValue(
        touch.clientX,
        touch.clientY,
        initialX,
        initialY
      )
      
      const stickDataRef = stickType === 'left' ? leftStickDataRef : rightStickDataRef
      stickDataRef.current = { x, y, displayX, displayY }
      
      // 更新虚拟摇杆状态（统一由实体手柄的发送循环处理发送）
      setVirtualStick(stickType, x, y)
      
      const innerRef = stickType === 'left' ? leftStickInnerRef : rightStickInnerRef
      if (innerRef.current) {
        const clampedDisplayX = Math.max(-STICK_CONFIG.displayMaxDistance, Math.min(STICK_CONFIG.displayMaxDistance, displayX))
        const clampedDisplayY = Math.max(-STICK_CONFIG.displayMaxDistance, Math.min(STICK_CONFIG.displayMaxDistance, displayY))
        innerRef.current.style.transform = `translate(${clampedDisplayX}px, ${clampedDisplayY}px)`
      }
    },
    [calculateStickValue, setVirtualStick]
  )

  const updateStick = useCallback(
    (
      stickType: 'left' | 'right',
      touch: Touch,
      initialX: number,
      initialY: number
    ) => {
      performStickUpdate(stickType, touch, initialX, initialY)
    },
    [performStickUpdate]
  )

  const handleGlobalTouchStart = useCallback(
    (e: TouchEvent) => {
      if (!isVisible || !sessionId) return

      // 如果虚拟控制器被隐藏（因为有真实手柄），点击屏幕时显示虚拟控制器
      if (!showVirtualController && hasPhysicalGamepad) {
        setShowVirtualController(true)
        return // 显示虚拟控制器后，不处理摇杆逻辑
      }

      for (const touch of Array.from(e.touches)) {
        const touchX = touch.clientX
        const touchY = touch.clientY
        const viewportWidth = window.innerWidth
        const viewportHeight = window.innerHeight

        const target = e.target as HTMLElement
        if (
          target &&
          (target.tagName === 'BUTTON' ||
            target.closest('button') !== null ||
            target.closest('[role="button"]') !== null)
        ) {
          continue
        }

        const isLeftButtonArea =
          touchX < JOYSTICK_AREA.buttonExclude.width && touchY < JOYSTICK_AREA.buttonExclude.height
        const isRightButtonArea =
          touchX > viewportWidth - JOYSTICK_AREA.buttonExclude.width &&
          touchY < JOYSTICK_AREA.buttonExclude.height

        if (isLeftButtonArea || isRightButtonArea) {
          continue
        }

        const isLeftArea =
          touchX < viewportWidth * JOYSTICK_AREA.left.maxX &&
          touchX > viewportWidth * JOYSTICK_AREA.left.minX
        const isRightArea =
          touchX > viewportWidth * JOYSTICK_AREA.right.minX &&
          touchX < viewportWidth * JOYSTICK_AREA.right.maxX
        const isBottomMiddleVertical =
          touchY > viewportHeight * JOYSTICK_AREA.vertical.minY &&
          touchY < viewportHeight * JOYSTICK_AREA.vertical.maxY

        if (isLeftArea && isBottomMiddleVertical && activeTouchIdRef.current.left === null) {
          activeTouchIdRef.current.left = touch.identifier
          const initialPos = { x: touchX, y: touchY }
          stickInitialPosRef.current.left = initialPos
          latestTouchPosRef.current.left = { x: touchX, y: touchY }
          // 激活虚拟左摇杆
          setVirtualStickActive('left', true)
          setVirtualStick('left', 0, 0)
          // 只在 touchstart 时更新 state（控制显示）
          leftStickDataRef.current = { x: 0, y: 0, displayX: 0, displayY: 0 }
          setLeftStickActive(true)
          setLeftStickPosition({ x: touchX, y: touchY })
          // 设置容器位置
          if (leftStickContainerRef.current) {
            leftStickContainerRef.current.style.left = `${touchX - effectiveStickRadius}px`
            leftStickContainerRef.current.style.top = `${touchY - effectiveStickRadius}px`
          }
        } else if (isRightArea && isBottomMiddleVertical && activeTouchIdRef.current.right === null) {
          activeTouchIdRef.current.right = touch.identifier
          const initialPos = { x: touchX, y: touchY }
          stickInitialPosRef.current.right = initialPos
          latestTouchPosRef.current.right = { x: touchX, y: touchY }
          // 激活虚拟右摇杆
          setVirtualStickActive('right', true)
          setVirtualStick('right', 0, 0)
          // 只在 touchstart 时更新 state（控制显示）
          rightStickDataRef.current = { x: 0, y: 0, displayX: 0, displayY: 0 }
          setRightStickActive(true)
          setRightStickPosition({ x: touchX, y: touchY })
          // 设置容器位置
          if (rightStickContainerRef.current) {
            rightStickContainerRef.current.style.left = `${touchX - effectiveStickRadius}px`
            rightStickContainerRef.current.style.top = `${touchY - effectiveStickRadius}px`
          }
        }
      }
    },
    [isVisible, sessionId, effectiveStickRadius, setVirtualStick, setVirtualStickActive, showVirtualController, hasPhysicalGamepad]
  )

  const handleGlobalTouchMove = useCallback(
    (e: TouchEvent) => {
      if (!isVisible || !sessionId) return
      e.preventDefault() // 防止滚动

      if (activeTouchIdRef.current.left !== null && stickInitialPosRef.current.left) {
        const touch = Array.from(e.touches).find((t) => t.identifier === activeTouchIdRef.current.left)
        if (touch) {
          latestTouchPosRef.current.left = { x: touch.clientX, y: touch.clientY }
          const initialPos = stickInitialPosRef.current.left
          updateStick('left', touch, initialPos.x, initialPos.y)
        } else {
          latestTouchPosRef.current.left = null
          // 触摸丢失时，保持最后的值，不要立即归零
          // 真实摇杆在物理上不会突然跳到0，应该平滑过渡
          // 这里不处理，让循环继续发送最后的值，直到touchend
        }
      }

      if (activeTouchIdRef.current.right !== null && stickInitialPosRef.current.right) {
        const touch = Array.from(e.touches).find((t) => t.identifier === activeTouchIdRef.current.right)
        if (touch) {
          latestTouchPosRef.current.right = { x: touch.clientX, y: touch.clientY }
          const initialPos = stickInitialPosRef.current.right
          updateStick('right', touch, initialPos.x, initialPos.y)
        } else {
          latestTouchPosRef.current.right = null
          // 触摸丢失时，保持最后的值，不要立即归零
        }
      }
    },
    [isVisible, sessionId, updateStick]
  )

  const handleGlobalTouchEnd = useCallback(
    (e: TouchEvent) => {
      if (!isVisible) return

      if (activeTouchIdRef.current.left !== null) {
        const touchStillActive = Array.from(e.touches).some(
          (t) => t.identifier === activeTouchIdRef.current.left
        )
        if (!touchStillActive) {
          activeTouchIdRef.current.left = null
          latestTouchPosRef.current.left = null
          stickInitialPosRef.current.left = null
          // 停用虚拟左摇杆并重置到中心位置
          setVirtualStickActive('left', false)
          setVirtualStick('left', 0, 0)
          leftStickDataRef.current = { x: 0, y: 0, displayX: 0, displayY: 0 }
          // 只在 touchend 时更新 state（控制隐藏）
          setLeftStickActive(false)
          // 重置视觉位置
          if (leftStickInnerRef.current) {
            leftStickInnerRef.current.style.transform = `translate(0px, 0px)`
          }
        }
      }

      if (activeTouchIdRef.current.right !== null) {
        const touchStillActive = Array.from(e.touches).some(
          (t) => t.identifier === activeTouchIdRef.current.right
        )
        if (!touchStillActive) {
          activeTouchIdRef.current.right = null
          latestTouchPosRef.current.right = null
          stickInitialPosRef.current.right = null
          // 停用虚拟右摇杆并重置到中心位置
          setVirtualStickActive('right', false)
          setVirtualStick('right', 0, 0)
          rightStickDataRef.current = { x: 0, y: 0, displayX: 0, displayY: 0 }
          // 只在 touchend 时更新 state（控制隐藏）
          setRightStickActive(false)
          // 重置视觉位置
          if (rightStickInnerRef.current) {
            rightStickInnerRef.current.style.transform = `translate(0px, 0px)`
          }
        }
      }
    },
    [isVisible, setVirtualStick, setVirtualStickActive]
  )

  useEffect(() => {
    if (typeof window === 'undefined' || !isVisible) return

    window.addEventListener('touchstart', handleGlobalTouchStart, { passive: false })
    window.addEventListener('touchmove', handleGlobalTouchMove, { passive: false })
    window.addEventListener('touchend', handleGlobalTouchEnd, { passive: false })
    window.addEventListener('touchcancel', handleGlobalTouchEnd, { passive: false })

    return () => {
      window.removeEventListener('touchstart', handleGlobalTouchStart)
      window.removeEventListener('touchmove', handleGlobalTouchMove)
      window.removeEventListener('touchend', handleGlobalTouchEnd)
      window.removeEventListener('touchcancel', handleGlobalTouchEnd)
    }
  }, [isVisible, handleGlobalTouchStart, handleGlobalTouchMove, handleGlobalTouchEnd])

  const activeButtonTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  
  const handleAnalogTrigger = useCallback(
    (trigger: 'L2' | 'R2', value: number) => {
      if (!sessionId) return
      if (value >= 0.99 || value === 0) {
        vibrate(value > 0 ? VIBRATION_PATTERNS.press : VIBRATION_PATTERNS.release)
      }
      controllerService.setAnalogTrigger(trigger, value)
    },
    [sessionId]
  )

  const handleButtonClick = useCallback(
    (buttonName: string, action: 'press' | 'release' | 'tap' = 'tap') => {
      if (!sessionId) return

      if (activeButtonTimeoutRef.current) {
        clearTimeout(activeButtonTimeoutRef.current)
        activeButtonTimeoutRef.current = null
      }

      vibrate(VIBRATION_PATTERNS[action])

      if (action === 'press') {
        setActiveButton(buttonName)
      } else if (action === 'tap') {
        setActiveButton(buttonName)
        activeButtonTimeoutRef.current = setTimeout(() => {
          setActiveButton(null)
        }, BUTTON_FEEDBACK.duration)
      } else if (action === 'release') {
        setActiveButton((prev) => (prev === buttonName ? null : prev))
      }

      const streamingButtonName = getStreamingButtonName(buttonName as any)
      void controllerService.sendButton(streamingButtonName, action, action === 'tap' ? 50 : 0).catch(() => undefined)
    },
    [sessionId]
  )
  
  // 清理定时器
  useEffect(() => {
    return () => {
      if (activeButtonTimeoutRef.current) {
        clearTimeout(activeButtonTimeoutRef.current)
      }
    }
  }, [])

  const handleBottomBarToggle = useCallback(() => {
    setIsBottomBarVisible((prev) => !prev)
  }, [])

  useEffect(() => {
    if (isBottomBarVisible) {
      if (bottomBarToggleTimeoutRef.current) {
        clearTimeout(bottomBarToggleTimeoutRef.current)
      }
      bottomBarToggleTimeoutRef.current = setTimeout(() => {
        setIsBottomBarVisible(false)
      }, 3000)
    }
    return () => {
      if (bottomBarToggleTimeoutRef.current) {
        clearTimeout(bottomBarToggleTimeoutRef.current)
      }
    }
  }, [isBottomBarVisible])

  const handleBottomBarInteraction = useCallback(() => {
    if (isBottomBarVisible && bottomBarToggleTimeoutRef.current) {
      clearTimeout(bottomBarToggleTimeoutRef.current)
      bottomBarToggleTimeoutRef.current = setTimeout(() => {
        setIsBottomBarVisible(false)
      }, 3000)
    }
  }, [isBottomBarVisible])

  if (!isVisible) {
    return null
  }

  // 如果虚拟控制器被隐藏，不渲染虚拟控制器UI
  if (!showVirtualController && hasPhysicalGamepad) {
    return (
      <div
        className="fixed inset-0 pointer-events-none z-[100]"
        style={{
          touchAction: 'none',
          opacity: overlaySettings.opacity,
        }}
      >
        {/* 只显示底部栏，不显示虚拟按键 */}
        <button
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            handleBottomBarToggle()
          }}
          className="fixed z-[100] w-8 h-8 rounded-full bg-black/80 backdrop-blur-md border border-white/40 flex items-center justify-center text-white shadow-lg active:scale-90 transition-all pointer-events-auto"
          style={{
            touchAction: 'manipulation',
            right: '12px',
            bottom: isBottomBarVisible ? '48px' : '12px',
            WebkitTapHighlightColor: 'transparent',
          }}
          aria-label={isBottomBarVisible ? t('streaming.menu.hide', '隐藏菜单') : t('streaming.menu.show', '显示菜单')}
        >
          {isBottomBarVisible ? (
            <ChevronDown className="h-4 w-4" strokeWidth={2} />
          ) : (
            <ChevronUp className="h-4 w-4" strokeWidth={2} />
          )}
        </button>

        <div
          className={`fixed bottom-0 left-0 right-0 z-[100] pointer-events-auto transition-transform duration-300 ease-out ${
            isBottomBarVisible ? 'translate-y-0' : 'translate-y-full'
          }`}
          onTouchStart={handleBottomBarInteraction}
          onClick={handleBottomBarInteraction}
        >
          <div className="bg-black/30 backdrop-blur-sm border-t border-white/20 px-4 py-1.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                {onBack && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      onBack()
                    }}
                    className="flex items-center justify-center text-white/80 active:text-white active:scale-95 transition-all"
                    style={{
                      touchAction: 'manipulation',
                      width: '32px',
                      height: '32px',
                    }}
                    aria-label={t('streaming.menu.back', '返回')}
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                )}

                {onStatsToggle && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      onStatsToggle(!isStatsEnabled)
                    }}
                    className={`flex items-center justify-center active:scale-95 transition-all ${
                      isStatsEnabled ? 'text-white' : 'text-white/80 active:text-white'
                    }`}
                    style={{
                      touchAction: 'manipulation',
                      width: '32px',
                      height: '32px',
                    }}
                    aria-label={
                      isStatsEnabled
                        ? t('streaming.monitor.disable', '关闭统计')
                        : t('streaming.monitor.enable', '显示统计')
                    }
                  >
                    <Activity className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="absolute left-1/2 transform -translate-x-1/2 flex items-center gap-6">
                {BOTTOM_BUTTONS.map((config) => (
                  <VirtualButton
                    key={config.name}
                    config={config}
                    isActive={activeButton === config.name}
                    onClick={handleButtonClick}
                  />
                ))}
              </div>

              <div className="flex items-center gap-3" style={{ width: '120px' }}></div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      className="fixed inset-0 pointer-events-none z-[100]"
      style={{
        touchAction: 'none',
        opacity: overlaySettings.opacity,
      }}
    >
      <VirtualJoystick
        isActive={leftStickActive}
        position={leftStickPosition}
        radius={effectiveStickRadius}
        maxDistance={STICK_CONFIG.displayMaxDistance}
        containerRef={leftStickContainerRef}
        innerCircleRef={leftStickInnerRef}
      />
      <VirtualJoystick
        isActive={rightStickActive}
        position={rightStickPosition}
        radius={effectiveStickRadius}
        maxDistance={STICK_CONFIG.displayMaxDistance}
        containerRef={rightStickContainerRef}
        innerCircleRef={rightStickInnerRef}
      />

      <div
        className="absolute pointer-events-auto"
        style={{
          top: '0',
          left: '16px',
          transform: `scale(${clusterScale})`,
          transformOrigin: 'top left',
        }}
      >
        {LEFT_BUTTONS.map((config) => (
          <VirtualButton
            key={config.name}
            config={config}
            isActive={activeButton === config.name}
            onClick={handleButtonClick}
            onAnalogTrigger={handleAnalogTrigger}
          />
        ))}

        <div
          className="relative pointer-events-auto"
          style={{
            width: '88px',
            height: '88px',
            marginTop: '100px',
          }}
        >
          {DPAD_BUTTONS.map((config) => (
            <VirtualButton
              key={config.name}
              config={config}
              isActive={activeButton === config.name}
              onClick={handleButtonClick}
            />
          ))}
        </div>
      </div>

      <div
        className="absolute pointer-events-auto"
        style={{
          top: '0',
          right: '16px',
          transform: `scale(${clusterScale})`,
          transformOrigin: 'top right',
        }}
      >
        {RIGHT_BUTTONS.map((config) => (
          <VirtualButton
            key={config.name}
            config={config}
            isActive={activeButton === config.name}
            onClick={handleButtonClick}
            onAnalogTrigger={handleAnalogTrigger}
          />
        ))}

        <div
          className="relative pointer-events-auto"
          style={{
            width: '88px',
            height: '88px',
            marginTop: '100px',
          }}
        >
          {ACTION_BUTTONS.map((config) => (
            <VirtualButton
              key={config.name}
              config={config}
              isActive={activeButton === config.name}
              onClick={handleButtonClick}
            />
          ))}
        </div>
      </div>

      <button
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          handleBottomBarToggle()
        }}
        className="fixed z-[100] w-8 h-8 rounded-full bg-black/80 backdrop-blur-md border border-white/40 flex items-center justify-center text-white shadow-lg active:scale-90 transition-all pointer-events-auto"
        style={{
          touchAction: 'manipulation',
          right: '12px',
          bottom: isBottomBarVisible ? '48px' : '12px',
          WebkitTapHighlightColor: 'transparent',
        }}
        aria-label={isBottomBarVisible ? t('streaming.menu.hide', '隐藏菜单') : t('streaming.menu.show', '显示菜单')}
      >
        {isBottomBarVisible ? (
          <ChevronDown className="h-4 w-4" strokeWidth={2} />
        ) : (
          <ChevronUp className="h-4 w-4" strokeWidth={2} />
        )}
      </button>

      <div
        className={`fixed bottom-0 left-0 right-0 z-[100] pointer-events-auto transition-transform duration-300 ease-out ${
          isBottomBarVisible ? 'translate-y-0' : 'translate-y-full'
        }`}
        onTouchStart={handleBottomBarInteraction}
        onClick={handleBottomBarInteraction}
      >
        <div className="bg-black/30 backdrop-blur-sm border-t border-white/20 px-4 py-1.5">
          <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  onBack()
                }}
                className="flex items-center justify-center text-white/80 active:text-white active:scale-95 transition-all"
                style={{
                  touchAction: 'manipulation',
                  width: '32px',
                  height: '32px',
                }}
                aria-label={t('streaming.menu.back', '返回')}
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}

            {onToggleOrientation && (
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  onToggleOrientation()
                }}
                className="flex items-center justify-center text-white/80 active:text-white active:scale-95 transition-all"
                style={{
                  touchAction: 'manipulation',
                  width: '32px',
                  height: '32px',
                }}
                aria-label={t('streaming.toggle.orientation', '切换横竖屏')}
              >
                <Smartphone className="h-4 w-4" />
              </button>
            )}

            {onStatsToggle && (
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  onStatsToggle(!isStatsEnabled)
                }}
                className={`flex items-center justify-center active:scale-95 transition-all ${
                  isStatsEnabled ? 'text-white' : 'text-white/80 active:text-white'
                }`}
                style={{
                  touchAction: 'manipulation',
                  width: '32px',
                  height: '32px',
                }}
                aria-label={
                  isStatsEnabled
                    ? t('streaming.monitor.disable', '关闭统计')
                    : t('streaming.monitor.enable', '显示统计')
                }
              >
                <Activity className="h-4 w-4" />
              </button>
            )}
          </div>

            <div className="absolute left-1/2 transform -translate-x-1/2 flex items-center gap-6">
              {BOTTOM_BUTTONS.map((config) => (
                <VirtualButton
                  key={config.name}
                  config={config}
                  isActive={activeButton === config.name}
                  onClick={handleButtonClick}
                />
              ))}
            </div>

            <div className="flex items-center gap-3" style={{ width: '120px' }}></div>
          </div>
        </div>
      </div>
    </div>
  )
}
