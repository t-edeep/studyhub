// 全局虚拟摇杆状态（非 React Hook，确保所有组件共享同一份状态）

interface StickVector {
  x: number
  y: number
}

interface StickState {
  leftStick: StickVector
  rightStick: StickVector
}

// 全局虚拟摇杆状态
export const virtualStickState: StickState = {
  leftStick: { x: 0, y: 0 },
  rightStick: { x: 0, y: 0 },
}

// 虚拟摇杆是否激活
export const virtualJoystickActiveState: { left: boolean; right: boolean } = {
  left: false,
  right: false,
}

// 全局虚拟线性扳机状态（0 ~ 1）
export const virtualTriggerState: {
  l2: number
  r2: number
  activeL2: boolean
  activeR2: boolean
} = {
  l2: 0,
  r2: 0,
  activeL2: false,
  activeR2: false,
}

// 设置虚拟摇杆值
export function setVirtualStick(stick: 'left' | 'right', x: number, y: number) {
  const target = stick === 'left' ? virtualStickState.leftStick : virtualStickState.rightStick
  target.x = Math.max(-1, Math.min(1, x))
  target.y = Math.max(-1, Math.min(1, y))
}

// 设置虚拟摇杆激活状态
export function setVirtualStickActive(stick: 'left' | 'right', active: boolean) {
  if (stick === 'left') {
    virtualJoystickActiveState.left = active
  } else {
    virtualJoystickActiveState.right = active
  }
}

// 设置虚拟扳机模拟值（0 ~ 1）
export function setVirtualTrigger(trigger: 'l2' | 'r2', value: number, active?: boolean) {
  const clamped = Math.max(0, Math.min(1, value))
  if (trigger === 'l2') {
    virtualTriggerState.l2 = clamped
    virtualTriggerState.activeL2 = active ?? clamped > 0
  } else {
    virtualTriggerState.r2 = clamped
    virtualTriggerState.activeR2 = active ?? clamped > 0
  }
}

// 重置虚拟摇杆与虚拟扳机状态
export function resetVirtualJoystick() {
  virtualStickState.leftStick.x = 0
  virtualStickState.leftStick.y = 0
  virtualStickState.rightStick.x = 0
  virtualStickState.rightStick.y = 0
  virtualJoystickActiveState.left = false
  virtualJoystickActiveState.right = false
  virtualTriggerState.l2 = 0
  virtualTriggerState.r2 = 0
  virtualTriggerState.activeL2 = false
  virtualTriggerState.activeR2 = false
}

