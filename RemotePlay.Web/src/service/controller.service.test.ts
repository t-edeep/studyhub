import { describe, expect, it } from 'vitest'
import { ControllerService } from './controller.service'
import { virtualTriggerState } from '@/hooks/use-streaming-connection/virtual-joystick-state'

function createMockDataChannel() {
  const sent: Array<Record<string, unknown>> = []
  const channel = {
    label: 'controller',
    readyState: 'open' as RTCDataChannelState,
    bufferedAmount: 0,
    send(payload: string) {
      sent.push(JSON.parse(payload))
    },
    addEventListener() {},
  } as unknown as RTCDataChannel
  return { channel, sent }
}

describe('ControllerService low-latency DataChannel state synchronization', () => {
  it('sends immediate 0ms R2 press and release snapshots without sticking', async () => {
    const svc = new ControllerService()
    ;(svc as unknown as { sessionId: string }).sessionId = '03f499af-5115-465f-a61d-03b8bd54e78a'
    const { channel, sent } = createMockDataChannel()
    svc.attachDataChannel(channel)
    sent.length = 0

    await svc.sendButton('R2', 'press')
    expect(sent).toHaveLength(1)
    expect(sent[0].t).toBe('state')
    expect(sent[0].dr2).toBe(true)
    expect(sent[0].r2).toBe(1)

    await svc.sendButton('R2', 'release')
    expect(sent).toHaveLength(2)
    expect(sent[1].dr2).toBe(false)
    expect(sent[1].r2).toBe(0)
    expect((sent[1].seq as number) > (sent[0].seq as number)).toBe(true)
  })

  it('modulates analog L2/R2 pressure and resets cleanly to zero', () => {
    const svc = new ControllerService()
    ;(svc as unknown as { sessionId: string }).sessionId = '03f499af-5115-465f-a61d-03b8bd54e78a'
    const { channel, sent } = createMockDataChannel()
    svc.attachDataChannel(channel)
    sent.length = 0

    svc.setAnalogTrigger('R2', 0.45)
    expect(virtualTriggerState.activeR2).toBe(true)
    expect(virtualTriggerState.r2).toBe(0.45)
    expect(sent[sent.length - 1]?.r2).toBe(0.45)

    svc.setAnalogTrigger('R2', 0)
    expect(virtualTriggerState.activeR2).toBe(false)
    expect(virtualTriggerState.r2).toBe(0)
    expect(sent[sent.length - 1]?.r2).toBe(0)
    expect(sent[sent.length - 1]?.dr2).toBe(false)
  })

  it('cancels pending tap release if user holds button immediately after tap', async () => {
    const svc = new ControllerService()
    ;(svc as unknown as { sessionId: string }).sessionId = '03f499af-5115-465f-a61d-03b8bd54e78a'
    const { channel, sent } = createMockDataChannel()
    svc.attachDataChannel(channel)
    sent.length = 0

    await svc.sendButton('R2', 'tap', 40)
    await svc.sendButton('R2', 'press')

    await new Promise((resolve) => setTimeout(resolve, 75))
    expect(sent[sent.length - 1]?.dr2).toBe(true)
    expect(sent[sent.length - 1]?.r2).toBe(1)

    await svc.sendButton('R2', 'release')
    expect(sent[sent.length - 1]?.dr2).toBe(false)
    expect(sent[sent.length - 1]?.r2).toBe(0)

    svc.releaseAllInputs()
  })
})
