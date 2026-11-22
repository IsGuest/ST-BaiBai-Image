import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  context: null as Record<string, any> | null,
}));

vi.mock('@/st/context', () => ({
  getContext: () => mocks.context,
}));

async function hydrateWithAutoTag(autoTag: Record<string, unknown> | undefined) {
  mocks.context = {
    extensionSettings: { baibai_image: autoTag === undefined ? {} : { autoTag } },
    saveSettingsDebounced: vi.fn(),
  };
  const { hydrateSettings, settings } = await import('@/state/settings');
  await hydrateSettings();
  return settings.autoTag;
}

describe('自动 tag 正文最少 token 门槛设置迁移与归一化', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('toastr', { info: vi.fn(), success: vi.fn(), error: vi.fn() });
    vi.stubGlobal('window', { addEventListener: vi.fn(), dispatchEvent: vi.fn() });
  });

  it('旧配置缺省字段时默认关闭开关且阈值为 200', async () => {
    const autoTag = await hydrateWithAutoTag({ enabled: true });
    expect(autoTag.minTokensEnabled).toBe(false);
    expect(autoTag.minTokens).toBe(200);
  });

  it('保留合法配置并归一非整数、零值、负值和 NaN', async () => {
    const valid = await hydrateWithAutoTag({ minTokensEnabled: true, minTokens: 350 });
    expect(valid.minTokensEnabled).toBe(true);
    expect(valid.minTokens).toBe(350);

    vi.resetModules();
    const fractional = await hydrateWithAutoTag({ minTokensEnabled: true, minTokens: 150.9 });
    expect(fractional.minTokens).toBe(150);

    vi.resetModules();
    const zero = await hydrateWithAutoTag({ minTokensEnabled: true, minTokens: 0 });
    expect(zero.minTokens).toBe(1);

    vi.resetModules();
    const negative = await hydrateWithAutoTag({ minTokensEnabled: true, minTokens: -12 });
    expect(negative.minTokens).toBe(1);

    vi.resetModules();
    const invalid = await hydrateWithAutoTag({ minTokensEnabled: 'yes', minTokens: Number.NaN });
    expect(invalid.minTokensEnabled).toBe(false);
    expect(invalid.minTokens).toBe(200);
  });
});
