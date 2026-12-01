import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (...args: unknown[]) => void;

const mocks = vi.hoisted(() => ({
  context: null as Record<string, any> | null,
  requestViaMainApi: vi.fn(),
  requestViaPreset: vi.fn(),
  requestCompletion: vi.fn(),
  buildAutoTagMessages: vi.fn(),
  buildPresetWorldInfoScanPrompts: vi.fn(() => []),
  readBookMemory: vi.fn(),
  applyMessageText: vi.fn(),
}));

vi.mock('@/st/context', () => ({
  getContext: () => mocks.context,
  isAiStoryMessage: (message: any) =>
    Boolean(
      message &&
        typeof message.mes === 'string' &&
        message.mes.trim() &&
        !message.is_user &&
        !(message.is_system && typeof message.extra?.type === 'string'),
    ),
}));

vi.mock('@/api/client', () => ({
  requestViaMainApi: mocks.requestViaMainApi,
  requestViaPreset: mocks.requestViaPreset,
  requestCompletion: mocks.requestCompletion,
  isStPresetAvailable: vi.fn(() => null),
}));

vi.mock('@/autoTag/prompt', () => ({
  autoTagProfile: () => ({
    backend: 'comfyui',
    nl: false,
    nlOnly: false,
    naiCharPrompts: false,
    comic: false,
    lockedSize: null,
  }),
  buildAutoTagMessages: mocks.buildAutoTagMessages,
  buildPresetWorldInfoScanPrompts: mocks.buildPresetWorldInfoScanPrompts,
}));

vi.mock('@/autoTag/bookMemory', () => ({
  readBookMemory: mocks.readBookMemory,
}));

vi.mock('@/st/messageEdit', () => ({
  applyMessageText: mocks.applyMessageText,
}));

function makeTestContext(messageText: string, tokenCount: number) {
  const listeners = new Map<string, Handler[]>();
  const getTokenCountAsync = vi.fn(async () => tokenCount);
  const ctx = {
    chat: [
      { name: 'User', is_user: true, is_system: false, mes: 'hello' },
      { name: 'Char', is_user: false, is_system: false, mes: messageText },
    ],
    chatMetadata: {},
    name1: 'User',
    name2: 'Char',
    getCurrentChatId: () => 'chat-1',
    getTokenCountAsync,
    extensionSettings: {},
    saveSettingsDebounced: vi.fn(),
    eventTypes: {
      GENERATION_STARTED: 'GENERATION_STARTED',
      CHARACTER_MESSAGE_RENDERED: 'CHARACTER_MESSAGE_RENDERED',
      GENERATION_ENDED: 'GENERATION_ENDED',
      GENERATION_STOPPED: 'GENERATION_STOPPED',
      CHAT_CHANGED: 'CHAT_CHANGED',
    },
    eventSource: {
      on: (event: string, handler: Handler) => {
        const list = listeners.get(event) ?? [];
        list.push(handler);
        listeners.set(event, list);
      },
    },
  };
  const emit = (event: string, ...args: unknown[]) => {
    for (const handler of listeners.get(event) ?? []) handler(...args);
  };
  return { ctx, emit, getTokenCountAsync };
}

async function flushAsync() {
  await vi.runAllTimersAsync();
  await Promise.resolve();
  await Promise.resolve();
}

describe('自动生成 tag 正文最少 token 门槛', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.stubGlobal('window', { addEventListener: vi.fn(), dispatchEvent: vi.fn() });
    vi.stubGlobal('toastr', {
      info: vi.fn(),
      success: vi.fn(),
      warning: vi.fn(),
      error: vi.fn(),
    });
    mocks.requestViaMainApi.mockReset().mockImplementation(async (_msgs, opts) => {
      opts?.validate?.('{"changes":[],"images":[]}');
      return '{"changes":[],"images":[]}';
    });
    mocks.requestViaPreset.mockReset();
    mocks.requestCompletion.mockReset();
    mocks.buildAutoTagMessages.mockReset().mockResolvedValue([{ role: 'user', content: 'test' }]);
    mocks.buildPresetWorldInfoScanPrompts.mockReset().mockReturnValue([]);
    mocks.readBookMemory.mockReset().mockReturnValue(null);
    mocks.applyMessageText.mockReset().mockResolvedValue('saved');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('开启门槛且清洗后正文 token 不大于阈值时跳过 API 请求，且过滤思维链', async () => {
    const { ctx, emit, getTokenCountAsync } = makeTestContext(
      `<think>${'很长的思维链'.repeat(200)}</think>\n抱歉，我无法生成该内容。`,
      200,
    );
    mocks.context = ctx;

    const { settings } = await import('@/state/settings');
    settings.enabled = true;
    settings.autoTag.enabled = true;
    settings.autoTag.minTokensEnabled = true;
    settings.autoTag.minTokens = 200;

    const { bindAutoTagging } = await import('@/autoTag/runner');
    bindAutoTagging();

    emit('GENERATION_STARTED', 'normal', {}, false);
    emit('CHARACTER_MESSAGE_RENDERED', 1, 'normal');
    await flushAsync();

    expect(getTokenCountAsync).toHaveBeenCalledWith('抱歉，我无法生成该内容。');
    expect(mocks.buildAutoTagMessages).not.toHaveBeenCalled();
    expect(mocks.requestViaMainApi).not.toHaveBeenCalled();
    expect(mocks.requestViaPreset).not.toHaveBeenCalled();
  });

  it('开启门槛且清洗后正文 token 严格大于阈值时正常发送 API 请求', async () => {
    const { ctx, emit } = makeTestContext('足够长的正文内容。', 201);
    mocks.context = ctx;

    const { settings } = await import('@/state/settings');
    settings.enabled = true;
    settings.autoTag.enabled = true;
    settings.autoTag.minTokensEnabled = true;
    settings.autoTag.minTokens = 200;

    const { bindAutoTagging } = await import('@/autoTag/runner');
    bindAutoTagging();

    emit('GENERATION_STARTED', 'normal', {}, false);
    emit('CHARACTER_MESSAGE_RENDERED', 1, 'normal');
    await flushAsync();

    expect(mocks.buildAutoTagMessages).toHaveBeenCalledTimes(1);
    expect(mocks.requestViaMainApi).toHaveBeenCalledTimes(1);
  });

  it('关闭门槛时即使正文很短也正常发送 API 请求', async () => {
    const { ctx, emit, getTokenCountAsync } = makeTestContext('短句。', 10);
    mocks.context = ctx;

    const { settings } = await import('@/state/settings');
    settings.enabled = true;
    settings.autoTag.enabled = true;
    settings.autoTag.minTokensEnabled = false;
    settings.autoTag.minTokens = 200;

    const { bindAutoTagging } = await import('@/autoTag/runner');
    bindAutoTagging();

    emit('GENERATION_STARTED', 'normal', {}, false);
    emit('CHARACTER_MESSAGE_RENDERED', 1, 'normal');
    await flushAsync();

    expect(getTokenCountAsync).not.toHaveBeenCalled();
    expect(mocks.requestViaMainApi).toHaveBeenCalledTimes(1);
  });

  it('手动触发楼层生成不受 token 门槛限制', async () => {
    const { ctx, getTokenCountAsync } = makeTestContext('很短的正文。', 15);
    mocks.context = ctx;

    const { settings } = await import('@/state/settings');
    settings.enabled = true;
    settings.autoTag.enabled = true;
    settings.autoTag.minTokensEnabled = true;
    settings.autoTag.minTokens = 200;

    const { requestFloorTags } = await import('@/autoTag/runner');
    await requestFloorTags(1);

    expect(getTokenCountAsync).not.toHaveBeenCalled();
    expect(mocks.requestViaMainApi).toHaveBeenCalledTimes(1);
  });
});
